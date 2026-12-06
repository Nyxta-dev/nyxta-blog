import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { verifyGitHubWebhookSignature } from '#lib/server/gitMarkdown';
import {
	getGitSyncStatus,
	getGitWebhookSecret,
	syncGitHubPushWebhook
} from '#lib/server/gitSync';

const MAX_WEBHOOK_BYTES = 2 * 1024 * 1024;

export const POST: RequestHandler = async ({ request }) => {
	const secret = getGitWebhookSecret();
	if (!secret) {
		return json({ error: 'Git-Webhook ist nicht konfiguriert' }, { status: 503 });
	}

	const declaredLen = Number(request.headers.get('content-length') || '0');
	if (Number.isFinite(declaredLen) && declaredLen > MAX_WEBHOOK_BYTES) {
		return json({ error: 'Webhook-Payload zu groß' }, { status: 413 });
	}

	const rawBody = await request.text();
	if (Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BYTES) {
		return json({ error: 'Webhook-Payload zu groß' }, { status: 413 });
	}

	const signature = request.headers.get('x-hub-signature-256');
	if (!verifyGitHubWebhookSignature(secret, rawBody, signature)) {
		return json({ error: 'Ungültige Webhook-Signatur' }, { status: 401 });
	}

	const event = (request.headers.get('x-github-event') || '').trim().toLowerCase();
	if (event === 'ping') {
		return json({ ok: true, event: 'ping', status: getGitSyncStatus() });
	}
	if (event !== 'push') {
		return json({ ok: true, ignored: true, event });
	}

	let payload: unknown;
	try {
		payload = JSON.parse(rawBody);
	} catch {
		return json({ error: 'Ungültiges JSON im Webhook-Body' }, { status: 400 });
	}

	const result = await syncGitHubPushWebhook(payload);
	if (!result.configured) {
		return json({ ok: false, ...result }, { status: 503 });
	}
	if (result.errors.length > 0) {
		return json({ ok: false, ...result }, { status: 502 });
	}

	return json({ ok: true, ...result });
};
