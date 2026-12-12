import type { PageServerLoad } from './$types';
import {
	getVisibleContentTypes,
	listFolders,
	listPublishedPosts
} from '#lib/server/db';
import { estimateReadingMinutes } from '#lib/server/markdown';
import { buildFolderBreadcrumb, buildFolderPathSegments } from '#lib/folders';
import {
	SECTION_CONFIGS,
	contentUrlForItem,
	getLicenseInfo,
	isContentType,
	type ContentType
} from '#lib/contentModel';
import type { FolderFilterOption } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url }) => {
	const rawType = url.searchParams.get('type')?.trim() || '';
	const parsedType: ContentType | '' = rawType && isContentType(rawType) ? rawType : '';
	const activeTopic = url.searchParams.get('topic')?.trim() || '';
	const activeFolder = url.searchParams.get('folder')?.trim() || '';
	const activeTag = url.searchParams.get('tag')?.trim() || '';
	const activeMitre = url.searchParams.get('mitre')?.trim().toUpperCase() || '';
	const activeQuery = url.searchParams.get('q')?.trim() || '';

	const [visibleTypes, rawItems, rawAllPublished, folders] = await Promise.all([
		getVisibleContentTypes(),
		listPublishedPosts({
			type: parsedType || undefined,
			topic: activeTopic || undefined,
			folder: activeFolder || undefined,
			tag: activeTag || undefined,
			mitre: activeMitre || undefined,
			q: activeQuery || undefined
		}),
		listPublishedPosts(),
		listFolders()
	]);

	const visibleSet = new Set<ContentType>(visibleTypes);
	const activeType: ContentType | '' = parsedType && visibleSet.has(parsedType) ? parsedType : '';
	const allPublished = rawAllPublished.filter((p) => visibleSet.has(p.type));
	const items =
		parsedType && !visibleSet.has(parsedType)
			? []
			: rawItems.filter((p) => visibleSet.has(p.type));

	const topicMap = new Map<string, number>();
	const tagMap = new Map<string, number>();
	const mitreMap = new Map<string, number>();
	const folderMap = new Map<string, FolderFilterOption>();
	for (const p of allPublished) {
		if (p.topic) topicMap.set(p.topic, (topicMap.get(p.topic) || 0) + 1);
		for (const tg of p.tags ?? []) {
			tagMap.set(tg, (tagMap.get(tg) || 0) + 1);
		}
		for (const tech of p.meta?.mitre_attack ?? []) {
			mitreMap.set(tech, (mitreMap.get(tech) || 0) + 1);
		}
		if (p.folder_id === null) continue;
		const segs = buildFolderPathSegments(p.folder_id, folders);
		const value = segs.join('/');
		const label = buildFolderBreadcrumb(p.folder_id, folders);
		if (!value || !label) continue;
		const existing = folderMap.get(value);
		if (existing) existing.count++;
		else folderMap.set(value, { value, label, count: 1 });
	}

	const topics = [...topicMap.entries()]
		.map(([topic, count]) => ({ topic, count }))
		.sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic, 'de'));
	const tags = [...tagMap.entries()]
		.map(([tag, count]) => ({ tag, count }))
		.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'de'));
	const mitreTechniques = [...mitreMap.entries()]
		.map(([technique, count]) => ({ technique, count }))
		.sort((a, b) => b.count - a.count || a.technique.localeCompare(b.technique));
	const folderOptions = [...folderMap.values()].sort((a, b) =>
		a.label.localeCompare(b.label, 'de', { sensitivity: 'base' })
	);

	const typeCounts = visibleTypes.map((t) => ({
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
