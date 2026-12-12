import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	listAllPosts,
	listCmsTemplates,
	listConfiguredTopics,
	listFolders,
	listSectionSettings
} from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import {
	getGitSyncStatus,
	pullAllPostsFromGit,
	rebuildAllFromGit,
	syncAllPostsToGit
} from '#lib/server/gitSync';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	return json({ status: getGitSyncStatus() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');

	let body: { direction?: unknown; pruneOrphans?: unknown } = {};
	try {
		const raw = await request.text();
		if (raw.trim()) {
			const parsed = JSON.parse(raw);
			if (parsed && typeof parsed === 'object') {
				body = parsed as { direction?: unknown; pruneOrphans?: unknown };
			}
		}
	} catch {
		error(400, 'Ungültige Anfrage');
	}

	if (body.direction === 'rebuild') {
		const result = await rebuildAllFromGit({
			defaultAuthorName: locals.session.author_name,
			defaultAuthorHandle: locals.session.author_handle
		});
		const [posts, folders, topics, sectionSettings, templates] = await Promise.all([
			listAllPosts(),
			listFolders(),
			listConfiguredTopics(),
			listSectionSettings(),
			listCmsTemplates()
		]);
		for (const p of posts) {
			collabHub.resetRoom(p.id, 'external_update');
		}
		return json({ direction: 'rebuild', ...result, posts, folders, topics, sectionSettings, templates });
	}

	if (body.direction === 'pull') {
		const result = await pullAllPostsFromGit({
			defaultAuthorName: locals.session.author_name,
			defaultAuthorHandle: locals.session.author_handle
		});
		const [posts, folders, topics, sectionSettings, templates] = await Promise.all([
			listAllPosts(),
			listFolders(),
			listConfiguredTopics(),
			listSectionSettings(),
			listCmsTemplates()
		]);
		if (result.updatedCount > 0 || result.deletedCount > 0) {
			for (const p of posts) {
				collabHub.resetRoom(p.id, 'external_update');
			}
		}
		return json({ direction: 'pull', ...result, posts, folders, topics, sectionSettings, templates });
	}

	const [posts, folders, topics, sectionSettings, templates] = await Promise.all([
		listAllPosts(),
		listFolders(),
		listConfiguredTopics(),
		listSectionSettings(),
		listCmsTemplates()
	]);
	const result = await syncAllPostsToGit(posts, folders, {
		topics,
		sectionSettings,
		templates,
		actor: locals.session.author_handle,
		pruneOrphans: body.pruneOrphans === true
	});
	return json({ direction: 'push', ...result });
};
