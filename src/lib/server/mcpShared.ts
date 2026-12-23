import { z } from 'zod';
import { getPostById, type Post } from './db';

export async function requirePost(postId: number): Promise<Post> {
	const post = await getPostById(postId);
	if (!post) throw new Error(`Beitrag ${postId} nicht gefunden.`);
	return post;
}

export function result(data: unknown) {
	return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

export const postId = z.number().int().positive().describe('Beitrags-ID aus find_posts');
export const readOnly = { readOnlyHint: true, openWorldHint: false };
export const additive = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
