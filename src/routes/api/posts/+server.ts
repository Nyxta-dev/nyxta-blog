import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createPost, listAllPosts, listConfiguredTopics, listFolders } from '#lib/server/db';
import { sanitizeCoverImageUrl, sanitizeDownloadUrl } from '#lib/server/security';
import { getGitSyncStatus, syncPostToGit } from '#lib/server/gitSync';
import { normalizeTags } from '#lib/tags';
import {
	DEFAULT_TOPICS,
	defaultLicenseForType,
	isValidLicense,
	normalizeAiAssist,
	normalizeContentMeta,
	normalizeContentStatus,
	normalizeContentType,
	normalizeReviewedAt,
	normalizeSlugList,
	normalizeStringList,
	parseReviewInterval
} from '#lib/contentModel';

function parseFolderId(raw: unknown): number | null {
	if (raw === null || raw === undefined || raw === '') return null;
	const n = Number.parseInt(String(raw), 10);
	return Number.isFinite(n) && n > 0 ? n : null;
}

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const [posts, folders, topics] = await Promise.all([
		listAllPosts(),
		listFolders(),
		listConfiguredTopics()
	]);
	return json({ posts, folders, topics, gitSync: getGitSyncStatus() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}
	const title = String(body.title ?? '').trim() || 'Neuer Entwurf';
	const slug = typeof body.slug === 'string' ? body.slug : '';
	const type = normalizeContentType(body.type);
	const excerpt = String(body.excerpt ?? '');
	const bodyMd = String(body.body_md ?? '');
	const topic = String(body.topic ?? DEFAULT_TOPICS[0]);
	const tags = normalizeTags(body.tags);
	const folderId = parseFolderId(body.folder_id);
	const coverImage = sanitizeCoverImageUrl(body.cover_image);
	const coverCaption = typeof body.cover_caption === 'string' ? body.cover_caption : null;
	const status = normalizeContentStatus(body.status);
	const reviewedAt = normalizeReviewedAt(body.reviewed_at);
	const reviewInterval = parseReviewInterval(body.review_interval)?.normalized ?? null;
	const license =
		typeof body.license === 'string' && body.license.trim()
			? body.license.trim()
			: defaultLicenseForType(type);
	if (!isValidLicense(license)) {
		error(400, `Ungültige Lizenzkennung „${license}“. Erwartet wird eine SPDX-Kennung wie CC-BY-SA-4.0 oder Apache-2.0.`);
	}
	const related = normalizeSlugList(body.related);
	const sources = normalizeStringList(body.sources, 40);
	const aiAssist = normalizeAiAssist(body.ai_assist);
	const rawMeta = normalizeContentMeta(body.meta);
	if (rawMeta.download) {
		rawMeta.download = sanitizeDownloadUrl(rawMeta.download) ?? undefined;
	}

	const post = await createPost({
		slug,
		title,
		type,
		excerpt,
		body_md: bodyMd,
		topic,
		tags,
		folder_id: folderId,
		cover_image: coverImage,
		cover_caption: coverCaption,
		author_name: locals.session.author_name,
		author_handle: locals.session.author_handle,
		status,
		reviewed_at: reviewedAt,
		review_interval: reviewInterval,
		license,
		related,
		sources,
		ai_assist: aiAssist,
		meta: rawMeta
	});

	const folders = await listFolders();
	const gitSync = await syncPostToGit(post, folders, { actor: locals.session.author_handle });

	return json({ post, gitSync, gitSyncStatus: getGitSyncStatus() }, { status: 201 });
};
