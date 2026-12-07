import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createTopic, listAllPosts, listConfiguredTopics } from '#lib/server/db';
import { getGitSyncStatus, syncTopicsToGit } from '#lib/server/gitSync';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const [topics, posts] = await Promise.all([listConfiguredTopics(), listAllPosts()]);
	const usage = new Map<string, number>();
	for (const p of posts) {
		const key = p.topic.toLowerCase();
		usage.set(key, (usage.get(key) || 0) + 1);
	}
	return json({
		topics: topics.map((t) => ({
			...t,
			postCount: usage.get(t.name.toLowerCase()) || 0
		}))
	});
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}
	const name = String(body.name ?? '').trim();
	if (!name) error(400, 'Themenname darf nicht leer sein');

	try {
		const topic = await createTopic(name);
		const topics = await listConfiguredTopics();
		const gitSync = await syncTopicsToGit(topics, { actor: locals.session.author_handle });
		return json({ topic, topics, gitSync, gitSyncStatus: getGitSyncStatus() }, { status: 201 });
	} catch (err) {
		error(400, err instanceof Error ? err.message : 'Thema konnte nicht erstellt werden');
	}
};
