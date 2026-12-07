import type { PageServerLoad } from './$types';
import {
	listFolders,
	listMitreTechniques,
	listPublishedPosts,
	listTags,
	listTopics
} from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import {
	CONTENT_TYPES,
	SECTION_CONFIGS,
	contentUrlForItem,
	getLicenseInfo,
	isContentType,
	type ContentType
} from '#lib/contentModel';
import type { FolderFilterOption } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url }) => {
	const rawType = url.searchParams.get('type')?.trim() || '';
	const activeType: ContentType | '' = rawType && isContentType(rawType) ? rawType : '';
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeFolder = url.searchParams.get('folder')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const activeMitre = url.searchParams.get('mitre')?.trim().toUpperCase() || '';
	const activeQuery = url.searchParams.get('q')?.trim() || '';

	const [items, allPublished, topics, tags, mitreTechniques, folders] = await Promise.all([
		listPublishedPosts({
			type: activeType || undefined,
			topic: activeTopic || undefined,
			folder: activeFolder || undefined,
			tag: activeTag || undefined,
			mitre: activeMitre || undefined,
			q: activeQuery || undefined
		}),
		listPublishedPosts(),
		listTopics(),
		listTags(),
		listMitreTechniques(),
		listFolders()
	]);

	const folderMap = new Map<string, FolderFilterOption>();
	for (const p of allPublished) {
		if (p.folder_id === null) continue;
		const segs = buildFolderPathSegments(p.folder_id, folders);
		const value = segs.join('/');
		const label = buildFolderBreadcrumb(p.folder_id, folders);
		if (!value || !label) continue;
		const existing = folderMap.get(value);
		if (existing) existing.count++;
		else folderMap.set(value, { value, label, count: 1 });
	}
	const folderOptions = [...folderMap.values()].sort((a, b) =>
		a.label.localeCompare(b.label, 'de', { sensitivity: 'base' })
	);

	const typeCounts = CONTENT_TYPES.map((t) => ({
		type: t,
		label: SECTION_CONFIGS[t].label,
		count: allPublished.filter((p) => p.type === t).length
	}));

	return {
		items: items.map((p) => ({
			...p,
			url: contentUrlForItem(p),
			sectionLabel: SECTION_CONFIGS[p.type].singular,
			folderLabel: buildFolderBreadcrumb(p.folder_id, folders),
			readingMinutes: estimateReadingMinutes(p.body_md),
			licenseInfo: getLicenseInfo(p.license, p.type)
		})),
		totalPublished: allPublished.length,
		activeType,
		activeTopic,
		activeFolder,
		activeTag,
		activeMitre,
		activeQuery,
		typeCounts,
		topics,
		tags,
		mitreTechniques,
		folderOptions
	};
};
