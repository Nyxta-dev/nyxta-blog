import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	addPostCommentReply,
	clearContentForRebuild,
	createPost,
	createPostComment,
	listPostComments,
	replaceOpenSpellcheckComments,
	resetDbInitForTests,
	setPostCommentResolved
} from './db';

const tom = { author_name: 'Tom Test', author_handle: 'tom' };
const NVD = 'https://nvd.nist.gov/vuln/detail/CVE-2021-44228';
const BSI = 'https://www.bsi.bund.de/log4j';

describe.each(['local', ...(process.env.TEST_DATABASE_URL ? ['postgres'] : [])])(
	'links of suggestions (%s)',
	(backend) => {
		let tmpDir = '';

		beforeAll(async () => {
			tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-blog-links-'));
			vi.stubEnv('LOCAL_DATA_PATH', path.join(tmpDir, 'store.json'));
			vi.stubEnv('DATABASE_URL', backend === 'postgres' ? process.env.TEST_DATABASE_URL : '');
			resetDbInitForTests();
			await clearContentForRebuild();
		});
		afterAll(() => {
			vi.unstubAllEnvs();
			resetDbInitForTests();
			fs.rmSync(tmpDir, { recursive: true, force: true });
		});

		async function setup(suggestion_url?: string | null, suggestion: string | null = 'Log4Shell') {
			const { id: post_id } = await createPost({
				title: 'Log4Shell',
				excerpt: '',
				body_md: 'Log4Shell war kritisch.',
				topic: 'SOC',
				status: 'draft',
				...tom
			});
			const input = { post_id, quote: 'Log4Shell', body: 'Quelle?', suggestion, suggestion_url };
			const comment = await createPostComment({ ...input, ...tom });
			return {
				comment,
				reply: (body: string, suggestion?: string, suggestion_url?: string) =>
					addPostCommentReply(post_id, comment.id, { body, suggestion, suggestion_url, ...tom }),
				stored: async () => (await listPostComments(post_id))[0]
			};
		}

		it('stores the address of a comment, but never one without a suggestion or an unsafe one', async () => {
			const { comment, stored } = await setup(NVD);
			expect(comment).toMatchObject({ suggestion: 'Log4Shell', suggestion_url: NVD });
			expect(await stored()).toEqual(comment);
			for (const args of [[], [null], ['http://example.com/'], [NVD, null]] as const) {
				expect((await (await setup(...args)).stored()).suggestion_url).toBeNull();
			}
		});

		it('replaces the link together with the suggestion and keeps the history readable', async () => {
			const { comment, reply, stored } = await setup(NVD);
			expect(await reply('Gute Idee')).toMatchObject({ suggestion_url: NVD });
			await reply('Lieber das BSI', 'Log4Shell', BSI);
			expect(await stored()).toMatchObject({ suggestion: 'Log4Shell', suggestion_url: BSI });

			const updated = await reply('Ohne Link', 'Die Lücke');
			expect(updated).toMatchObject({ suggestion: 'Die Lücke', suggestion_url: null });
			const after = await stored();
			expect(after).toEqual(updated);
			expect(after.suggestion_url).toBeNull();
			expect(after.replies.map(({ id: _id, created_at: _at, ...rest }) => rest)).toEqual([
				{ ...tom, body: 'Gute Idee' },
				{
					...tom,
					body: 'Lieber das BSI',
					suggestion: 'Log4Shell',
					suggestion_url: BSI,
					replaced_suggestion: 'Log4Shell',
					replaced_suggestion_url: NVD
				},
				{
					...tom,
					body: 'Ohne Link',
					suggestion: 'Die Lücke',
					replaced_suggestion: 'Log4Shell',
					replaced_suggestion_url: BSI
				}
			]);

			await reply('Doch wieder', 'Log4Shell', NVD);
			const last = (await stored()).replies.at(-1);
			expect(last).toMatchObject({ suggestion_url: NVD, replaced_suggestion: 'Die Lücke' });
			expect(last).not.toHaveProperty('replaced_suggestion_url');
			expect(await setPostCommentResolved(comment.post_id, comment.id, true, 'Tom')).toMatchObject({
				resolved: true,
				suggestion_url: NVD
			});
		});

		it('gives a comment without a suggestion its first link through a reply', async () => {
			const { reply, stored } = await setup(undefined, null);
			await reply('', 'Log4Shell', NVD);
			expect(await stored()).toMatchObject({ suggestion: 'Log4Shell', suggestion_url: NVD });
			expect((await stored()).replies[0]).not.toHaveProperty('replaced_suggestion');
		});

		it('leaves findings of the spell check without a link', async () => {
			const { comment } = await setup(NVD);
			const { created, comments } = await replaceOpenSpellcheckComments(comment.post_id, [
				{
					quote: 'war kritisch',
					body: 'Grammatik',
					category: 'grammatik',
					suggestion: 'ist kritisch',
					...tom
				}
			]);
			expect(created[0].suggestion_url).toBeNull();
			expect(comments.find((c) => c.id === comment.id)?.suggestion_url).toBe(NVD);
		});
	}
);
