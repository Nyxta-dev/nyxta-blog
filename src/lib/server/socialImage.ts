import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import decompress from 'woff2-encoder/decompress';
import { getUpload } from './db';
import { normalizeBaseMime, validateImageBuffer } from './security';

const resolve = createRequire(import.meta.url).resolve;
let ready: Promise<Uint8Array> | undefined;
const MAX_CACHE_BYTES = 12 * 1024 * 1024;
const MAX_ENTRIES = 32;
const MAX_RENDERS = 2;
const inFlight = new Map<string, Promise<Uint8Array | null>>();
const previews = new Map<string, { png: Uint8Array | null; retryAt: number }>();
let cachedBytes = 0;

async function initRenderer() {
	const [, font] = await Promise.all([
		initWasm(readFile(resolve('@resvg/resvg-wasm/index_bg.wasm'))),
		readFile(resolve('@fontsource/montserrat/files/montserrat-latin-400-normal.woff2'))
	]);
	return decompress(font);
}

// Draw snapshots embed the glyphs they actually use. The WASM renderer needs
// the decoded font buffers and never loads network or system fonts.
async function fontsFor(svg: string) {
	const fonts = [await (ready ??= initRenderer())];
	for (const match of svg.matchAll(/data:font\/woff2;base64,([a-z0-9+/=]+)/gi)) {
		if (fonts.length >= 5) break;
		const font = Buffer.from(match[1], 'base64');
		if (font.length < 48 || font.toString('ascii', 0, 4) !== 'wOF2' ||
			font.readUInt32BE(16) > 1024 * 1024) continue;
		try {
			fonts.push(await decompress(font));
		} catch {
			// A damaged embedded font can still fall back to Montserrat.
		}
	}
	return fonts;
}

async function renderPreview(id: string): Promise<Uint8Array | null> {
	const file = await getUpload(id);
	if (!file || normalizeBaseMime(file.mime_type) !== 'image/svg+xml' ||
		file.data.length > 2 * 1024 * 1024 || !validateImageBuffer(file.mime_type, file.data).ok) return null;

	const source = file.data.toString('utf8');
	const renderer = new Resvg(source, {
		background: '#fff',
		fitTo: { mode: 'width', value: 1200 },
		font: {
			fontBuffers: await fontsFor(source),
			defaultFontFamily: 'Montserrat',
			sansSerifFamily: 'Montserrat'
		}
	});
	try {
		const ratio = renderer.height / renderer.width;
		if (!Number.isFinite(ratio) || ratio < 0.1 || ratio > 1.5) return null;
		const bitmap = renderer.render();
		try {
			return bitmap.asPng();
		} finally {
			bitmap.free();
		}
	} finally {
		renderer.free();
	}
}

// IDs identify immutable snapshots. Keep a bounded LRU by byte size and entry
// count. Recheck publication in the route even for previously rendered covers.
export async function socialImage(id: string): Promise<Uint8Array | null> {
	const cached = previews.get(id);
	if (cached) {
		previews.delete(id);
		if (cached.png || Date.now() < cached.retryAt) {
			previews.set(id, cached);
			return cached.png;
		}
	}

	const pending = inFlight.get(id);
	if (pending) return pending;
	// Fall back to the default card during a burst instead of queuing unbounded work.
	if (inFlight.size >= MAX_RENDERS) return null;
	const task = renderPreview(id).catch(() => null);
	inFlight.set(id, task);
	try {
		const png = await task;
		previews.set(id, { png, retryAt: Date.now() + 60_000 });
		cachedBytes += png?.byteLength ?? 0;
		while (previews.size > MAX_ENTRIES || cachedBytes > MAX_CACHE_BYTES) {
			const oldest = previews.keys().next().value!;
			cachedBytes -= previews.get(oldest)?.png?.byteLength ?? 0;
			previews.delete(oldest);
		}
		return png;
	} finally {
		inFlight.delete(id);
	}
}
