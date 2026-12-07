import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	addPostCommentReply,
	createPost,
	createPostComment,
	deletePost,
	deletePostComment,
	listPostComments,
	replaceOpenSpellcheckComments,
	setPostCommentResolved
} from './db';

describe('post comments persistence (local store)', () => {
	let tmpDir = '';
	let prevLocalPath: string | undefined;
	let prevDatabaseUrl: string | undefined;

	beforeAll(() => {
		tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-comments-'));
		prevLocalPath = process.env.LOCAL_DATA_PATH;
		prevDatabaseUrl = process.env.DATABASE_URL;
		delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = path.join(tmpDir, 'store.json');
	});

	afterAll(() => {
		if (prevLocalPath === undefined) delete process.env.LOCAL_DATA_PATH;
		else process.env.LOCAL_DATA_PATH = prevLocalPath;
		if (prevDatabaseUrl !== undefined) process.env.DATABASE_URL = prevDatabaseUrl;
		fs.rmSync(tmpDir, { recursive: true, force: true });
	});

	it('creates, replies, resolves, reopens, deletes, and cascades editorial comments', async () => {
		const post = await createPost({
			title: 'ISMS Leitfaden',
			excerpt: 'Kurzfassung',
			body_md: 'Das ISMS wird jährlich auditiert.',
			topic: 'Sicherheit',
			tags: ['ISMS'],
			author_name: 'Cedric',
			author_handle: 'cedric',
			status: 'draft'
		});

		const created = await createPostComment({
			post_id: post.id,
			quote: '  Das   ISMS\nwird jährlich auditiert. ',
			body: 'Tom, sollen wir hier ISO 27001 direkt verlinken?',
			author_name: 'Cedric',
			author_handle: 'cedric'
		});

		expect(created.quote).toBe('Das ISMS wird jährlich auditiert.');
		expect(created.resolved).toBe(false);
		expect(created.replies).toEqual([]);

		const withReply = await addPostCommentReply(post.id, created.id, {
			body: 'Ja, passt super!',
			author_name: 'Tom',
			author_handle: 'tom'
		});
		expect(withReply?.replies).toHaveLength(1);
		expect(withReply?.replies[0].author_name).toBe('Tom');

		const resolved = await setPostCommentResolved(post.id, created.id, true, 'Tom');
		expect(resolved?.resolved).toBe(true);
		expect(resolved?.resolved_by).toBe('Tom');
		expect(resolved?.resolved_at).toBeTruthy();

		const reopened = await setPostCommentResolved(post.id, created.id, false, 'Cedric');
		expect(reopened?.resolved).toBe(false);
		expect(reopened?.resolved_by).toBeNull();
		expect(reopened?.resolved_at).toBeNull();

		// Cross-post isolation: wrong postId must return null/false
		expect(await deletePostComment(post.id + 999, created.id)).toBe(false);
		expect(await listPostComments(post.id)).toHaveLength(1);

		// Create second comment, delete first, then delete post to verify cascade cleanup
		const second = await createPostComment({
			post_id: post.id,
			quote: '',
			body: 'Allgemeine Notiz',
			author_name: 'Tom',
			author_handle: 'tom'
		});
		expect(await deletePostComment(post.id, created.id)).toBe(true);
		const remaining = await listPostComments(post.id);
		expect(remaining.map((c) => c.id)).toEqual([second.id]);

		expect(await deletePost(post.id)).toBe(true);
		expect(await listPostComments(post.id)).toEqual([]);
	});

	it('replaces only open unreplied AI spellcheck comments while keeping human, replied, and resolved comments', async () => {
		const post = await createPost({
			title: 'Firewall Regeln',
			excerpt: 'Kurzfassung',
			body_md: 'Die Konfiguartion ist wichtg damit alles lauft.',
			topic: 'Netzwerk',
			tags: ['Firewall'],
			author_name: 'Cedric',
			author_handle: 'cedric',
			status: 'draft'
		});

		const human = await createPostComment({
			post_id: post.id,
			quote: 'Die Konfiguartion',
			body: 'Bitte Beispiel ergänzen.',
			author_name: 'Cedric',
			author_handle: 'cedric'
		});
		expect(human.kind).toBe('comment');
		expect(human.suggestion).toBeNull();

		const firstRun = await replaceOpenSpellcheckComments(post.id, [
			{
				quote: 'Die Konfiguartion',
				body: 'Tippfehler: „Konfiguration“.',
				category: 'rechtschreibung',
				suggestion: 'Die Konfiguration',
				author_name: 'KI-Lektorat',
				author_handle: 'ai-spellcheck'
			},
			{
				quote: 'ist wichtg',
				body: 'Tippfehler: „wichtig“.',
				category: 'rechtschreibung',
				suggestion: 'ist wichtig',
				author_name: 'KI-Lektorat',
				author_handle: 'ai-spellcheck'
			},
			{
				quote: 'alles lauft.',
				body: 'Tippfehler: „läuft“.',
				category: 'rechtschreibung',
				suggestion: 'alles läuft.',
				author_name: 'KI-Lektorat',
				author_handle: 'ai-spellcheck'
			}
		]);
		expect(firstRun.created).toHaveLength(3);
		expect(firstRun.removedCount).toBe(0);
		expect(firstRun.created[0].kind).toBe('spellcheck');
		expect(firstRun.created[0].category).toBe('rechtschreibung');
		expect(firstRun.created[0].suggestion).toBe('Die Konfiguration');

		// Resolve the first AI comment and reply to the second AI comment
		await setPostCommentResolved(post.id, firstRun.created[0].id, true, 'Cedric');
		await addPostCommentReply(post.id, firstRun.created[1].id, {
			body: 'Sehen wir uns gleich an.',
			author_name: 'Tom',
			author_handle: 'tom'
		});

		// Second scan should remove ONLY the 3rd (open, unreplied) AI comment
		const secondRun = await replaceOpenSpellcheckComments(post.id, [
			{
				quote: 'wichtig damit',
				body: 'Komma vor „damit“ fehlt.',
				category: 'zeichensetzung',
				suggestion: 'wichtig, damit',
				author_name: 'KI-Lektorat',
				author_handle: 'ai-spellcheck'
			}
		]);

		expect(secondRun.removedCount).toBe(1);
		expect(secondRun.created).toHaveLength(1);
		const ids = secondRun.comments.map((c) => c.id);
		expect(ids).toContain(human.id);
		expect(ids).toContain(firstRun.created[0].id);
		expect(ids).toContain(firstRun.created[1].id);
		expect(ids).not.toContain(firstRun.created[2].id);
		expect(ids).toContain(secondRun.created[0].id);

		await deletePost(post.id);
	});
});
