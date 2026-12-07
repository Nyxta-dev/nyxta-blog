import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPostById } from '#lib/server/db';
import { collabHub, isValidClientId } from '#lib/server/collab';

const encoder = new TextEncoder();

function formatSse(event: string, data: unknown): Uint8Array {
	return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export const GET: RequestHandler = async ({ locals, params, url, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const postId = Number.parseInt(params.id, 10);
	if (!Number.isInteger(postId) || postId < 1) error(400, 'Ungültige Beitrags-ID');

	const clientId = Number(url.searchParams.get('clientId'));
	if (!isValidClientId(clientId)) {
		error(400, 'Ungültige Client-ID');
	}

	const post = await getPostById(postId);
	if (!post) error(404, 'Beitrag nicht gefunden');

	const session = locals.session;
	let cleanup: (() => void) | null = null;
	let heartbeat: ReturnType<typeof setInterval> | null = null;

	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			let closed = false;
			const closeSafely = () => {
				if (closed) return;
				closed = true;
				if (heartbeat) {
					clearInterval(heartbeat);
					heartbeat = null;
				}
				cleanup?.();
				cleanup = null;
			};

			const send = (event: string, data: unknown) => {
				if (closed) return;
				try {
					controller.enqueue(formatSse(event, data));
				} catch {
					closeSafely();
				}
			};

			try {
				cleanup = collabHub.join(post, {
					clientId,
					sessionId: session.id,
					name: session.author_name,
					handle: session.author_handle,
					send
				});
			} catch {
				closeSafely();
				try {
					controller.close();
				} catch {}
				return;
			}

			// Keep SSE alive through Traefik & intermediate proxies
			heartbeat = setInterval(() => {
				if (closed) return;
				try {
					controller.enqueue(encoder.encode(': ping\n\n'));
				} catch {
					closeSafely();
				}
			}, 20_000);

			request.signal.addEventListener(
				'abort',
				() => {
					closeSafely();
					try {
						controller.close();
					} catch {}
				},
				{ once: true }
			);
		},
		cancel() {
			if (heartbeat) {
				clearInterval(heartbeat);
				heartbeat = null;
			}
			cleanup?.();
			cleanup = null;
		}
	});

	return new Response(stream, {
		status: 200,
		headers: {
			'Content-Type': 'text/event-stream; charset=utf-8',
			'Cache-Control': 'private, no-cache, no-transform',
			Connection: 'keep-alive',
			'X-Accel-Buffering': 'no'
		}
	});
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const postId = Number.parseInt(params.id, 10);
	if (!Number.isInteger(postId) || postId < 1) error(400, 'Ungültige Beitrags-ID');

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Ungültiges JSON.' }, { status: 400 });
	}
	if (!body || typeof body !== 'object') {
		return json({ message: 'Ungültige Anfrage.' }, { status: 400 });
	}

	const rec = body as Record<string, unknown>;
	const kind = rec.kind;
	const clientId = rec.clientId;
	const update = rec.update;
	if (
		(kind !== 'seed' && kind !== 'update' && kind !== 'awareness') ||
		!isValidClientId(clientId) ||
		typeof update !== 'string'
	) {
		return json({ message: 'Ungültige Kollaborations-Nachricht.' }, { status: 400 });
	}

	const res = collabHub.applyClientMessage(postId, locals.session.id, {
		kind,
		clientId,
		update
	});
	if (!res.ok) {
		return json({ message: res.message }, { status: res.status });
	}
	return json({ ok: true });
};
