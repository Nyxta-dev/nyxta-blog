import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { collabHub, colorForHandle } from './collab';
import type { Post } from './db';

const SAMPLE_POST: Post = {
	id: 42,
	issue_number: null,
	slug: 'wireguard-setup',
	title: 'WireGuard Setup',
	type: 'beitrag',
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
	reviewed_at: null,
	review_interval: '12m',
	license: 'CC-BY-SA-4.0',
	related: [],
	sources: [],
	ai_assist: null,
	meta: {},
	published_at: null,
	created_at: '2026-12-06T12:00:00.000Z',
	updated_at: '2026-12-06T12:00:00.000Z'
};

function encode(u: Uint8Array): string {
	return Buffer.from(u).toString('base64');
}

describe('server collabHub', () => {
	afterEach(() => {
		vi.useRealTimers();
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
				suggestion_url: null,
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

	it('elects waiting peer if initial seeder stalls without sending seed', () => {
		vi.useFakeTimers();
		const tomEvents: Array<{ event: string; data: unknown }> = [];

		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: 3001,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 3002,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		expect(tomEvents.find((e) => e.event === 'init')?.data).toEqual({ role: 'wait' });

		// Cedric never sends seed (e.g. stalled connection / failed POST)
		vi.advanceTimersByTime(6_000);

		const tomInits = tomEvents.filter((e) => e.event === 'init');
		expect(tomInits).toHaveLength(2);
		expect((tomInits[1].data as { role: string }).role).toBe('seed');

		leaveTom();
		leaveCedric();
	});

	it('clears stalled seeder so a later joining peer can seed immediately', () => {
		vi.useFakeTimers();
		const tomEvents: Array<{ event: string; data: unknown }> = [];

		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: 3101,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});

		// Cedric stalls and times out while alone in the room
		vi.advanceTimersByTime(6_000);

		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 3102,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		const tomInit = tomEvents.find((e) => e.event === 'init');
		expect((tomInit?.data as { role: string } | undefined)?.role).toBe('seed');

		leaveTom();
		leaveCedric();
	});

	it('rejects empty seed update when post body_md is non-empty and promotes waiting peer', () => {
		const tomEvents: Array<{ event: string; data: unknown }> = [];
		const docCedric = new Y.Doc();

		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: docCedric.clientID,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 3202,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		// Cedric mistakenly sends a seed containing only meta and an empty ProseMirror paragraph
		docCedric.getMap('meta').set('title', SAMPLE_POST.title);
		const emptyPara = new Y.XmlElement('paragraph');
		docCedric.getXmlFragment('default').insert(0, [emptyPara]);

		const res = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'seed',
			clientId: docCedric.clientID,
			update: encode(Y.encodeStateAsUpdate(docCedric))
		});

		expect(res.ok).toBe(false);
		if (!res.ok) expect(res.status).toBe(422);
		expect(tomEvents.some((e) => e.event === 'sync')).toBe(false);
		const promoted = tomEvents.filter((e) => e.event === 'init');
		expect(promoted).toHaveLength(2);
		expect((promoted[1].data as { role: string }).role).toBe('seed');

		leaveTom();
		leaveCedric();
	});

	it('auto-heals an idle room whose cached Y.Doc is empty while DB post has body_md', () => {
		const docCedric = new Y.Doc();
		const leaveCedric = collabHub.join(SAMPLE_POST, {
			clientId: docCedric.clientID,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: () => {}
		});

		// Cedric seeds non-empty ProseMirror content
		const para = new Y.XmlElement('paragraph');
		const text = new Y.XmlText('Hallo Welt');
		para.insert(0, [text]);
		docCedric.getXmlFragment('default').insert(0, [para]);

		const seedRes = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'seed',
			clientId: docCedric.clientID,
			update: encode(Y.encodeStateAsUpdate(docCedric))
		});
		expect(seedRes.ok).toBe(true);

		// Cedric clears the content and leaves without saving to DB
		const updates: Uint8Array[] = [];
		docCedric.on('update', (u) => updates.push(u));
		text.delete(0, text.length);
		const clearRes = collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'update',
			clientId: docCedric.clientID,
			update: encode(updates[0])
		});
		expect(clearRes.ok).toBe(true);
		leaveCedric();

		// Tom opens the post later; DB still has SAMPLE_POST.body_md ("Hallo Welt"),
		// so the hub must discard the empty cached Y.Doc and ask Tom to seed fresh.
		const tomEvents: Array<{ event: string; data: unknown }> = [];
		const leaveTom = collabHub.join(SAMPLE_POST, {
			clientId: 3302,
			sessionId: 'sess-tom',
			name: 'Tom',
			handle: 'tom',
			send: (event, data) => tomEvents.push({ event, data })
		});

		expect(tomEvents.some((e) => e.event === 'sync')).toBe(false);
		const tomInit = tomEvents.find((e) => e.event === 'init');
		expect((tomInit?.data as { role: string } | undefined)?.role).toBe('seed');

		leaveTom();
	});

	it('writes connector changes to topic and tags into the open document', () => {
		const events: Array<{ event: string; data: unknown }> = [];
		const doc = new Y.Doc();
		doc.getText('body').insert(0, 'Hallo Welt');
		doc.getMap('meta').set('topic', 'Netzwerk');
		doc.getMap('meta').set('title', 'Noch nicht gespeicherter Titel');
		collabHub.join(SAMPLE_POST, {
			clientId: doc.clientID,
			sessionId: 'sess-cedric',
			name: 'Cedric',
			handle: 'cedric',
			send: (event, data) => events.push({ event, data })
		});
		collabHub.applyClientMessage(SAMPLE_POST.id, 'sess-cedric', {
			kind: 'seed',
			clientId: doc.clientID,
			update: encode(Y.encodeStateAsUpdate(doc))
		});

		collabHub.notifySaved({ ...SAMPLE_POST, topic: 'SOC', tags: ['SIEM'] }, 'Tom', ['topic']);

		const [update, saved] = events.slice(-2);
		expect([update.event, saved.event]).toEqual(['update', 'saved']);
		Y.applyUpdate(doc, Buffer.from((update.data as { update: string }).update, 'base64'));
		expect(doc.getMap('meta').toJSON()).toEqual({
			topic: 'SOC',
			title: 'Noch nicht gespeicherter Titel'
		});
	});
});
