import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getEditablePostFields,
	normalizeContentMeta,
	normalizeContentType,
	normalizeSlugList,
	normalizeStringList
} from '#lib/contentModel';
import { findSameTag } from '#lib/metadataRules';
import { claimRequest, getClaudeConfig, releaseRequest } from '#lib/server/commentAssistant';
import {
	getVisibleContentTypes,
	listAllPosts,
	listConfiguredTopics,
	type Post
} from '#lib/server/db';
import { countTags } from '#lib/server/mcpTaxonomy';
import { suggestMetadata } from '#lib/server/metadataAssistant';
import {
	MAX_SPELLCHECK_INPUT_CHARS,
	prepareMarkdownForSpellcheck,
	SpellcheckError
} from '#lib/server/spellcheck';
import { MAX_SOURCES } from '#lib/sources';
import { normalizeTags, SUGGESTED_TAGS } from '#lib/tags';

const MAX_FIELD_CHARS = 1000;

/** Suggests metadata for the text as it stands in the editor. Saves nothing. */
export const POST: RequestHandler = async ({ params, request, locals }) => {
	if (!locals.session) error(401, 'Nicht angemeldet.');
	const config = getClaudeConfig();
	if (!config) error(503, 'Claude ist nicht eingerichtet (OPENROUTER_API_KEY fehlt).');

	const posts = await listAllPosts();
	const post = posts.find((p) => String(p.id) === params.id);
	if (!post) error(404, 'Beitrag nicht gefunden.');

	const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
	if (!payload || typeof payload !== 'object') error(400, 'Ungültige Anfrage.');
	const saved = getEditablePostFields(post);
	const text = (key: string, fallback: string) =>
		(typeof payload[key] === 'string' ? payload[key] : fallback).trim();
	const bodyMd = text('body_md', saved.body_md);
	if (bodyMd.length > MAX_SPELLCHECK_INPUT_CHARS) {
		error(400, `Der Beitrag ist zu lang (höchstens ${MAX_SPELLCHECK_INPUT_CHARS} Zeichen).`);
	}
	if (!prepareMarkdownForSpellcheck(bodyMd).hasCheckableText) {
		error(400, 'Der Beitrag enthält noch keinen Text.');
	}

	const claim = `metadata:${post.id}`;
	const refused = claimRequest(claim, locals.session.author_handle);
	if (refused) error(refused.status, refused.message);
	try {
		const usedTags = [...countTags(posts).values()]
			.sort((a, b) => b.count - a.count)
			.map(({ tag }) => tag);
		const topic = text('topic', saved.topic).slice(0, MAX_FIELD_CHARS);
		const tags = normalizeTags(payload.tags ?? saved.tags);
		const related = normalizeSlugList(payload.related ?? saved.related);
		const steps = normalizeContentMeta(payload.meta ?? saved.meta).steps ?? [];
		const visibleTypes = await getVisibleContentTypes();
		const closeness = (p: Post) =>
			(p.topic === topic ? 2 : 0) + p.tags.filter((t) => findSameTag(t, tags)).length;
		return json(
			await suggestMetadata(config, {
				title: text('title', saved.title).slice(0, MAX_FIELD_CHARS),
				excerpt: text('excerpt', saved.excerpt).slice(0, MAX_FIELD_CHARS),
				bodyMd,
				type: normalizeContentType(payload.type ?? saved.type),
				slug: text('slug', saved.slug).slice(0, MAX_FIELD_CHARS),
				topic,
				tags,
				slugMayChange: post.status !== 'published' && !post.published_at,
				topics: (await listConfiguredTopics()).map((t) => t.name),
				knownTags: [...usedTags, ...SUGGESTED_TAGS.filter((t) => !findSameTag(t, usedTags))],
				takenSlugs: new Set(
					posts
						.filter((p) => p.id !== post.id)
						.flatMap((p) => [p.slug, getEditablePostFields(p).slug, ...(p.old_slugs ?? [])])
				),
				related,
				linkable: posts
					.filter(
						(p) =>
							p.id !== post.id &&
							p.status === 'published' &&
							visibleTypes.includes(p.type) &&
							![...related, ...steps].some((s) => s === p.slug || p.old_slugs?.includes(s))
					)
					.sort((a, b) => closeness(b) - closeness(a))
					.map(({ slug, title, topic }) => ({ slug, title, topic })),
				sources: normalizeStringList(payload.sources ?? saved.sources, MAX_SOURCES)
			})
		);
	} catch (err) {
		console.warn('Metadaten-Vorschläge:', err instanceof Error ? err.message : err);
		const late = err instanceof SpellcheckError && err.status === 504;
		error(502, late ? 'Claude hat nicht rechtzeitig geantwortet.' : 'Claude konnte nicht antworten.');
	} finally {
		releaseRequest(claim);
	}
};
