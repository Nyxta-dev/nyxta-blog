import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { collabHub, colorForHandle } from './collab';
import type { Post } from './db';

const SAMPLE_POST: Post = {
	id: 42,
	issue_number: null,
	slug: 'wireguard-setup',
	title: 'WireGuard Setup',
	excerpt: 'Kurzfassung',
	body_md: 'Hallo Welt',
	topic: 'Netzwerk',
	tags: ['WireGuard'],
	folder_id: null,
	cover_image: null,
	cover_caption: null,
	author_name: 'Cedric',
	author_handle: 'cedric',
	status: 'draft',
	published_at: null,
	created_at: '2026-12-06T12:00:00.000Z',
	updated_at: '2026-12-06T12:00:00.000Z'
};

function encode(u: Uint8Array): string {
	return Buffer.from(u).toString('base64');
}

describe('server collabHub', () => {
	afterEach(() => {
		collabHub.clearAll();
	});

	it('elects a single seeder, syncs waiting peers, and merges concurrent Yjs edits', () => {
		const cedricEvents: Array<{ event: string; data: unknown }> = [];
		const tomEvents: Array<{ event: string; data: unknown }> = [];

		const docCedric = new Y.Doc();
		const docTom = new Y.Doc();

		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: docCedric.clientID,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: (event, data) => cedricEvents.push({ event, data })
		});
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: docTom.clientID,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		expect(cedricEvents.some((e) => e.event === 'init' && (e.data as { role: string }).role === 'seed')).toBe(
			true
		);
		expect(tomEvents.some((e) => e.event === 'init' && (e.data as { role: string }).role === 'wait')).toBe(
			true
		);

		// Cedric seeds initial content
		docCedric.getText('body').insert(0, 'Hallo Welt');
		const seedRes = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'seed',
			clientId: docCedric.clientID,
			update: encode(Y.encodeStateAsUpdate(docCedric))
		});
		expect(seedRes.ok).toBe(true);

		// Tom immediately receives sync event
		const tomSync = tomEvents.find((e) => e.event === 'sync');
		expect(tomSync).toBeDefined();
		const syncBytes = Buffer.from((tomSync!.data as { update: string }).update, 'base64');
		Y.applyUpdate(docTom, new Uint8Array(syncBytes));
		expect(docTom.getText('body').toString()).toBe('Hallo Welt');

		// Tom edits concurrently and broadcasts update to Cedric
		const beforeCount = cedricEvents.length;
		const updates: Uint8Array[] = [];
		docTom.on('update', (u) => updates.push(u));
		docTom.getText('body').insert(10, ' & Tom');
		const updRes = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-tom', {
			kind: 'update',
			clientId: docTom.clientID,
			update: encode(updates[0])
		});
		expect(updRes.ok).toBe(true);

		const cedricUpdate = cedricEvents.slice(beforeCount).find((e) => e.event === 'update');
		expect(cedricUpdate).toBeDefined();
		Y.applyUpdate(
			docCedric,
			new Uint8Array(Buffer.from((cedricUpdate!.data as { update: string }).update, 'base64'))
		);
		expect(docCedric.getText('body').toString()).toBe('Hallo Welt & Tom');

		leaveTom();
		expect(cedricEvents.some((e) => e.event === 'peer-left')).toBe(true);
		leaveCedric();
	});

	it('prevents session spoofing and rejects malformed Yjs updates', () => {
		const docCedric = new Y.Doc();
		const leave = collabHub.join(SAMPLE_POST, {
			clientId: docCedric.clientID,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});

		// Different session trying to use Cedric's clientId is rejected with 403
		const spoofed = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-attacker', {
			kind: 'seed',
			clientId: docCedric.clientID,
			update: encode(Y.encodeStateAsUpdate(docCedric))
		});
		expect(spoofed.ok).toBe(false);
		if (!spoofed.ok) expect(spoofed.status).toBe(403);

		// Garbage base64 / invalid Yjs bytes rejected with 400
		const malformed = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'seed',
			clientId: docCedric.clientID,
			update: 'not valid base64 !!!'
		});
		expect(malformed.ok).toBe(false);
		if (!malformed.ok) expect(malformed.status).toBe(400);

		leave();
	});

	it('hands off seeder role if initial seeder disconnects before seeding', () => {
		const tomEvents: Array<{ event: string; data: unknown }> = [];
		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: 1001,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 1002,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		expect(tomEvents.find((e) => e.event === 'init')?.data).toEqual({ role: 'wait' });
		leaveCedric();

		const promoted = tomEvents.filter((e) => e.event === 'init');
		expect(promoted).toHaveLength(2);
		expect((promoted[1].data as { role: string }).role).toBe('seed');
		leaveTom();
	});

	it('assigns deterministic 6-digit hex colors per handle', () => {
		expect(colorForHandle('cedric')).toMatch(/^#[0-9A-Fa-f]{6}$/);
		expect(colorForHandle('cedric')).toBe(colorForHandle('Cedric'));
	});

	it('broadcasts live comment updates to all connected editors in the post room', () => {
		const cedricEvents: Array<{ event: string; data: unknown }> = [];
		const tomEvents: Array<{ event: string; data: unknown }> = [];

		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: 2001,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: (event, data) => cedricEvents.push({ event, data })
		});
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 2002,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		const comments = [
			{
				id: 'abcdef123456',
				post_id: SAMPLE_POST.id,
				quote: 'Hallo Welt',
				body: 'Bitte konkretisieren',
				kind: 'comment' as const,
				category: null,
				suggestion: null,
				author_name: 'Cedric',
				author_handle: 'cedric',
				resolved: false,
				resolved_by: null,
				resolved_at: null,
				replies: [],
				created_at: '2026-12-06T12:05:00.000Z',
				updated_at: '2026-12-06T12:05:00.000Z'
			}
		];

		collabHub.notifyCommentsChanged(SAMPLE_POST.id, comments);

		const cedricCommentEv = cedricEvents.find((e) => e.event === 'comments');
		const tomCommentEv = tomEvents.find((e) => e.event === 'comments');
		expect(cedricCommentEv?.data).toEqual({ comments });
		expect(tomCommentEv?.data).toEqual({ comments });

		leaveTom();
		leaveCedric();
	});
});
