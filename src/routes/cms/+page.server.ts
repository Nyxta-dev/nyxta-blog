import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import {
	listAllPosts,
	listCmsTemplates,
	listConfiguredTopics,
	listDrawingUploadSummaries,
	listFolders,
	listSectionSettings
} from '#lib/server/db';
import { toPublicSession } from '#lib/server/auth';
import { getDrawPublicStatus } from '#lib/server/draw';
import { renderMarkdown } from '#lib/server/markdown';
import { getGitSyncStatus } from '#lib/server/gitSync';
import { getSpellcheckStatus } from '#lib/server/spellcheck';
import { getLanguageToolUrl } from '#lib/server/languageTool';
import { getEditablePostFields } from '#lib/contentModel';
import type { DrawUploadMetaClient } from '#lib/drawTypes';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.session) {
		redirect(302, '/cms/login');
	}

	const [posts, folders, topics, sectionSettings, templates, drawingUploadList] = await Promise.all([
		listAllPosts(),
		listFolders(),
		listConfiguredTopics(),
		listSectionSettings(),
		listCmsTemplates(),
		listDrawingUploadSummaries()
	]);

	const drawingUploads: Record<string, DrawUploadMetaClient> = {};
	const drawingUploadUrls = new Set<string>();
	for (const item of drawingUploadList) {
		drawingUploads[item.url] = item;
		drawingUploadUrls.add(item.url);
	}

	const requestedId = Number.parseInt(url.searchParams.get('id') || '', 10);
	const initialPost = posts.find((p) => p.id === requestedId) ?? posts[0] ?? null;

	return {
		session: toPublicSession(locals.session)!,
		posts,
		folders,
		topics,
		sectionSettings,
		templates,
		gitSync: getGitSyncStatus(),
		draw: getDrawPublicStatus(),
		spellcheck: getSpellcheckStatus(),
		spellingEnabled: getLanguageToolUrl() !== null,
		drawingUploads,
		initialSelectedId: initialPost?.id ?? null,
		initialPreviewHtml: initialPost
			? renderMarkdown(getEditablePostFields(initialPost).body_md, {
					drawingUploadUrls,
					embedTargets: posts,
					allowDraftEmbeds: true,
					currentSlug: initialPost.slug
				})
			: ''
	};
};
