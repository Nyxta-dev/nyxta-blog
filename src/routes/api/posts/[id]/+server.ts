import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	deletePost,
	discardPostDraftRevision,
	getPostById,
	listFolders,
	publishPostDraftRevision,
	savePostDraftRevision,
	updatePost,
	type PostInput
} from '#lib/server/db';
import { collabHub } from '#lib/server/collab';
import { sanitizeCoverImageUrl, sanitizeDownloadUrl } from '#lib/server/security';
import { normalizeTags } from '#lib/tags';
import {
	isContentStatus,
	isValidLicense,
	normalizeAiAssist,
	normalizeContentMeta,
	normalizeContentType,
	normalizeReviewedAt,
	normalizeSlugList,
	normalizeStringList,
	parseReviewInterval
} from '#lib/contentModel';
import {
	buildGitDraftRevisionPath,
	buildGitPostPath,
	deletePostFromGit,
	getGitSyncStatus,
	syncPostToGit
} from '#lib/server/gitSync';

function parseId(raw: string): number {
	const id = Number.parseInt(raw, 10);
	if (!Number.isFinite(id) || id < 1) error(400, 'Ungültige Beitrags-ID');
	return id;
}

function parseOptionalFolderId(body: Record<string, unknown>): number | null | undefined {
	if (!('folder_id' in body)) return undefined;
	const raw = body.folder_id;
	if (raw === null || raw === undefined || raw === '') return null;
	const n = Number.parseInt(String(raw), 10);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export const GET: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const post = await getPostById(parseId(params.id));
	if (!post) error(404, 'Beitrag nicht gefunden');
	return json({ post });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const [before, folders] = await Promise.all([getPostById(id), listFolders()]);
	if (!before) error(404, 'Beitrag nicht gefunden');
	const previousPath = buildGitPostPath(before, folders);
	const previousDraftPath = buildGitDraftRevisionPath(before, folders);

	const draftAction =
		body.draft_action === 'save' ||
		body.draft_action === 'publish' ||
		body.draft_action === 'discard'
			? body.draft_action
			: undefined;

	if (draftAction === 'discard') {
		const updated = await discardPostDraftRevision(id);
		if (!updated) error(404, 'Beitrag nicht gefunden');

		const gitSync = previousDraftPath
			? await syncPostToGit(updated, folders, {
					draftRevisionOnly: true,
					previousDraftPath,
					actor: locals.session.author_handle
				})
			: { skipped: true, reason: 'no-draft' };

		collabHub.resetRoom(id, 'external_update');
		return json({ post: updated, gitSync, gitSyncStatus: getGitSyncStatus() });
	}

	let nextMeta = undefined;
	if ('meta' in body) {
		const m = normalizeContentMeta(body.meta);
		if (m.download) {
			m.download = sanitizeDownloadUrl(m.download) ?? undefined;
		}
		nextMeta = m;
	}

	const rawLicense = typeof body.license === 'string' ? body.license.trim() : undefined;
	if (rawLicense && !isValidLicense(rawLicense)) {
		error(
			400,
			`Ungültige Lizenzkennung „${rawLicense}“. Erwartet wird eine SPDX-Kennung wie CC-BY-SA-4.0 oder Apache-2.0.`
		);
	}

	const requestedStatus = isContentStatus(body.status) ? body.status : undefined;
	const patchInput: Partial<PostInput> = {
		slug: typeof body.slug === 'string' ? body.slug : undefined,
		title: typeof body.title === 'string' ? body.title : undefined,
		type: 'type' in body ? normalizeContentType(body.type) : undefined,
		excerpt: typeof body.excerpt === 'string' ? body.excerpt : undefined,
		body_md: typeof body.body_md === 'string' ? body.body_md : undefined,
		topic: typeof body.topic === 'string' ? body.topic : undefined,
		tags: 'tags' in body ? normalizeTags(body.tags) : undefined,
		folder_id: parseOptionalFolderId(body),
		cover_image: 'cover_image' in body ? sanitizeCoverImageUrl(body.cover_image) : undefined,
		cover_caption:
			body.cover_caption === null || typeof body.cover_caption === 'string'
				? body.cover_caption
				: undefined,
		status: requestedStatus,
		reviewed_at: 'reviewed_at' in body ? normalizeReviewedAt(body.reviewed_at) : undefined,
		review_interval:
			'review_interval' in body
				? parseReviewInterval(body.review_interval)?.normalized ?? null
				: undefined,
		license: rawLicense,
		related: 'related' in body ? normalizeSlugList(body.related) : undefined,
		sources: 'sources' in body ? normalizeStringList(body.sources, 40) : undefined,
		ai_assist: 'ai_assist' in body ? normalizeAiAssist(body.ai_assist) : undefined,
		meta: nextMeta
	};

	const isAutosave = body.autosave === true;
	const isDirectUpdate = body.direct === true;
	const unpublishing =
		before.status === 'published' &&
		requestedStatus !== undefined &&
		requestedStatus !== 'published' &&
		draftAction !== 'save' &&
		draftAction !== 'publish';

	// Fail-safe: edits to a published post go into `draft_revision` unless explicitly published,
	// unpublished to draft/review, or marked as a direct structural update (e.g. sidebar folder drag).
	const shouldSaveAsDraftRevision =
		before.status === 'published' &&
		draftAction !== 'publish' &&
		!unpublishing &&
		!isDirectUpdate &&
		(draftAction === 'save' || requestedStatus === undefined || requestedStatus === 'published');

	if (shouldSaveAsDraftRevision) {
		const updated = await savePostDraftRevision(id, patchInput, locals.session.author_handle);
		if (!updated) error(404, 'Beitrag nicht gefunden');

		const gitSync = isAutosave
			? { skipped: true, reason: 'autosave' }
			: await syncPostToGit(updated, folders, {
					draftRevisionOnly: true,
					previousDraftPath,
					actor: locals.session.author_handle
				});
		collabHub.notifySaved(updated, locals.session.author_name);

		return json({ post: updated, gitSync, gitSyncStatus: getGitSyncStatus() });
	}

	if (draftAction === 'publish' && before.status === 'published') {
		const updated = await publishPostDraftRevision(id, patchInput);
		if (!updated) error(404, 'Beitrag nicht gefunden');

		const gitSync = await syncPostToGit(updated, folders, {
			previousPath,
			previousDraftPath,
			actor: locals.session.author_handle
		});
		collabHub.notifySaved(updated, locals.session.author_name);

		return json({ post: updated, gitSync, gitSyncStatus: getGitSyncStatus() });
	}

	const updated = await updatePost(id, patchInput);
	if (!updated) error(404, 'Beitrag nicht gefunden');

	const gitSync = isAutosave
		? { skipped: true, reason: 'autosave' }
		: await syncPostToGit(updated, folders, {
				previousPath,
				previousDraftPath,
				actor: locals.session.author_handle
			});
	collabHub.notifySaved(updated, locals.session.author_name);

	return json({ post: updated, gitSync, gitSyncStatus: getGitSyncStatus() });
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	const [before, folders] = await Promise.all([getPostById(id), listFolders()]);
	if (!before) error(404, 'Beitrag nicht gefunden');

	const ok = await deletePost(id);
	if (!ok) error(404, 'Beitrag nicht gefunden');
	collabHub.resetRoom(id, 'deleted');

	const gitSync = await deletePostFromGit(before, folders, {
		actor: locals.session.author_handle
	});

	return json({ deleted: true, gitSync, gitSyncStatus: getGitSyncStatus() });
};
