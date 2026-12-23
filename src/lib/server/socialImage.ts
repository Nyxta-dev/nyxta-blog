import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import decompress from 'woff2-encoder/decompress';
import { getUpload } from './db';
import { normalizeBaseMime, validateImageBuffer } from './security';

const resolve = createRequire(import.meta.url).resolve;
let ready: Promise<Uint8Array> | undefined;
const previews = new Map<string, Promise<Uint8Array | null>>();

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

// Upload IDs identify immutable snapshots. Share in-flight renders, keeping
// only a few recent PNGs. The route checks publication before each lookup.
export async function socialImage(id: string): Promise<Uint8Array | null> {
	const existing = previews.get(id);
	if (existing) return existing;
	if (previews.size >= 4) previews.delete(previews.keys().next().value!);
	const pending = renderPreview(id).catch(() => null);
	previews.set(id, pending);
	const png = await pending;
	if (!png && previews.get(id) === pending) previews.delete(id);
	return png;
}
