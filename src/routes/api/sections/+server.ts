import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	listAllPosts,
	listSectionSettings,
	replaceSectionSettingsFromGit,
	setSectionVisibility
} from '#lib/server/db';
import { getGitSyncStatus, syncSectionSettingsToGit } from '#lib/server/gitSync';
import { CONTENT_TYPES, isContentType, type ContentType } from '#lib/contentModel';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const [settings, posts] = await Promise.all([listSectionSettings(), listAllPosts()]);
	const totalByType = new Map<ContentType, number>();
	const publishedByType = new Map<ContentType, number>();
	for (const p of posts) {
		totalByType.set(p.type, (totalByType.get(p.type) || 0) + 1);
		if (p.status === 'published') {
			publishedByType.set(p.type, (publishedByType.get(p.type) || 0) + 1);
		}
	}
	return json({
		sections: settings.map((s) => ({
			...s,
			totalCount: totalByType.get(s.type) || 0,
			publishedCount: publishedByType.get(s.type) || 0
		}))
	});
};

export const PUT: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	let sections;
	if (typeof body.type === 'string' && typeof body.visible === 'boolean') {
		const rawType = body.type.trim().toLowerCase();
		if (!isContentType(rawType)) {
			error(400, `Unbekannter Bereich „${body.type}“`);
		}
		sections = await setSectionVisibility(rawType, body.visible);
	} else if (body.sections && typeof body.sections === 'object') {
		const rawMap = body.sections as Record<string, unknown>;
		const updates: Partial<Record<ContentType, boolean>> = {};
		for (const t of CONTENT_TYPES) {
			if (typeof rawMap[t] === 'boolean') {
				updates[t] = rawMap[t] as boolean;
			}
		}
		sections = await replaceSectionSettingsFromGit(updates, true);
	} else {
		error(400, 'Erwartet { type, visible } oder { sections }');
	}

	const gitSync = await syncSectionSettingsToGit(sections, {
		actor: locals.session.author_handle
	});
	return json({ sections, gitSync, gitSyncStatus: getGitSyncStatus() });
};
