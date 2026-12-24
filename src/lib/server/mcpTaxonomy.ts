import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getEditablePostFields, hasUpdateDraft } from '#lib/contentModel';
import { MAX_RELATED, relatedProblem, slugHints, titleHints } from '#lib/metadataRules';
import { slugify } from '#lib/slug';
import { MAX_TAGS_PER_POST } from '#lib/tags';
import type { ConnectorField } from './collab';
import {
	createTopic,
	listAllPosts,
	listConfiguredTopics,
	listFolders,
	type ApiTokenRecord,
	type Post,
	type PostInput
} from './db';
import { syncTopicsToGit } from './gitSync';
import { additive, postId, readOnly, requirePost, result } from './mcpShared';
import { savePostChanges } from './postSave';
import {
	assertDistinctTerms,
	assertTermsAreNew,
	changeTags,
	countTags,
	createGlossaryTerm,
	glossaryNames,
	glossaryTermSchema,
	listGlossary,
	requireTopic,
	same,
	tagList
} from './taxonomy';

const { short, aliases } = glossaryTermSchema.shape;
const slugs = z.array(z.string().trim().min(1)).describe('Slugs von Beiträgen');

function glossarySummary(post: Post) {
	const { title, topic, tags, meta } = getEditablePostFields(post);
	return {
		id: post.id,
		slug: post.slug,
		title,
		short: meta.short ?? '',
		aliases: meta.aliases ?? [],
		en_term: meta.en_term ?? null,
		topic,
		tags,
		status: post.status,
		has_update_draft: hasUpdateDraft(post)
	};
}

export function registerTaxonomyTools(server: McpServer, token: ApiTokenRecord): void {
	const actor = { author_name: token.author_name, author_handle: token.author_handle };

	async function save(post: Post, field: ConnectorField, input: Partial<PostInput>) {
		const saved = await savePostChanges(post, await listFolders(), input, {
			actor,
			connectorFields: [field]
		});
		if (!saved) throw new Error(`Beitrag ${post.id} nicht gefunden.`);
		return {
			post: saved.post,
			info: {
				post_id: post.id,
				saved_as:
					post.status === 'published'
						? 'Änderungsentwurf, die Live-Version bleibt bis zum Veröffentlichen im CMS unverändert'
						: 'direkt gespeichert, der Beitrag ist nicht veröffentlicht',
				git_sync: saved.gitSync
			}
		};
	}

	server.registerTool(
		'list_taxonomy',
		{
			description: 'Listet alle Themen und Tags mit der Anzahl ihrer Beiträge, auch Entwürfe.',
			annotations: readOnly
		},
		async () => {
			const [topics, posts] = await Promise.all([listConfiguredTopics(), listAllPosts()]);
			return result({
				topics: topics.map(({ name }) => ({
					topic: name,
					count: posts.filter((p) => same(getEditablePostFields(p).topic, name)).length
				})),
				tags: [...countTags(posts).values()].sort((a, b) => b.count - a.count)
			});
		}
	);

	server.registerTool(
		'find_glossary_terms',
		{
			description:
				'Durchsucht das Glossar nach Titel, Alias und englischem Begriff, auch in Entwürfen.',
			inputSchema: { query: z.string().optional().describe('Ohne Angabe alle Einträge') },
			annotations: readOnly
		},
		async ({ query }) => {
			const needle = query?.trim().toLowerCase() ?? '';
			const posts = await listGlossary();
			return result(
				posts
					.filter((p) => glossaryNames(p).some((name) => name.toLowerCase().includes(needle)))
					.map(glossarySummary)
			);
		}
	);

	if (token.scope !== 'content') return;

	server.registerTool(
		'create_glossary_term',
		{
			description:
				'Legt einen Glossareintrag als Entwurf an. Veröffentlicht wird nur im CMS. Vorher mit find_glossary_terms prüfen, ob es den Begriff schon gibt.',
			inputSchema: glossaryTermSchema.shape,
			annotations: additive
		},
		async (input) => {
			const { post, newTags, gitSync } = await createGlossaryTerm(input, actor);
			const hints = [...titleHints(post.title), ...slugHints(post.slug, 'glossar')];
			return result({
				...glossarySummary(post),
				new_tags: newTags,
				...(hints.length > 0 ? { hints } : {}),
				git_sync: gitSync
			});
		}
	);

	server.registerTool(
		'update_glossary_term',
		{
			description:
				'Ändert Kurzdefinition, Aliase oder englischen Begriff eines Glossareintrags. Nicht genannte Felder bleiben unverändert.',
			inputSchema: {
				post_id: postId,
				short: short.optional(),
				aliases: aliases.describe('Ersetzt die ganze Alias-Liste'),
				en_term: z.string().trim().max(120).optional().describe('Leerer Text entfernt den Begriff')
			},
			annotations: { ...additive, destructiveHint: true }
		},
		async ({ post_id, ...changes }) => {
			const post = await requirePost(post_id);
			const fields = getEditablePostFields(post);
			if (fields.type !== 'glossar') {
				throw new Error(`„${fields.title}“ ist kein Glossareintrag.`);
			}
			if (changes.aliases !== undefined || changes.en_term !== undefined) {
				const nextAliases = changes.aliases ?? fields.meta.aliases ?? [];
				const nextEnTerm = changes.en_term !== undefined ? changes.en_term : (fields.meta.en_term ?? '');
				assertDistinctTerms([fields.title, ...nextAliases, ...(nextEnTerm ? [nextEnTerm] : [])]);
			}
			await assertTermsAreNew(
				[...(changes.aliases ?? []), ...(changes.en_term ? [changes.en_term] : [])],
				post.id
			);
			const given = Object.fromEntries(
				Object.entries(changes).filter(([, value]) => value !== undefined)
			);
			const saved = await save(post, 'meta', { meta: { ...fields.meta, ...given } });
			return result({ ...glossarySummary(saved.post), ...saved.info });
		}
	);

	server.registerTool(
		'link_posts',
		{
			description:
				'Fügt feste Verknüpfungen eines Beitrags zu anderen Beiträgen hinzu oder entfernt sie. Rückverweise entstehen automatisch.',
			inputSchema: { post_id: postId, add: slugs.optional(), remove: slugs.optional() },
			annotations: { ...additive, idempotentHint: true }
		},
		async ({ post_id, add = [], remove = [] }) => {
			const post = await requirePost(post_id);
			const bySlug = new Map((await listAllPosts()).map((p) => [p.slug, p]));
			const removed = remove.map(slugify);
			const related = getEditablePostFields(post).related.filter((s) => !removed.includes(s));
			const notPublic: string[] = [];
			for (const slug of add.map(slugify)) {
				const problem = relatedProblem(slug, post.slug, bySlug);
				if (problem) throw new Error(problem);
				if (bySlug.get(slug)?.status !== 'published') notPublic.push(slug);
				if (!related.includes(slug)) related.push(slug);
			}
			if (related.length > MAX_RELATED) {
				throw new Error(`Ein Beitrag kann höchstens ${MAX_RELATED} Verknüpfungen haben.`);
			}
			const saved = await save(post, 'related', { related });
			return result({
				...saved.info,
				related,
				...(notPublic.length > 0
					? {
							hint: `Noch nicht öffentlich sichtbar, weil das Ziel nicht veröffentlicht ist: ${notPublic.join(', ')}`
						}
					: {})
			});
		}
	);

	server.registerTool(
		'create_topic',
		{
			description:
				'Legt ein neues Thema an. Nur auf ausdrücklichen Wunsch verwenden, wenn kein vorhandenes Thema aus list_taxonomy passt.',
			inputSchema: { name: z.string().trim().min(1).max(80) },
			annotations: additive
		},
		async ({ name }) => {
			const existing = (await listConfiguredTopics()).find((t) => same(t.name, name));
			if (existing) throw new Error(`Das Thema gibt es schon als „${existing.name}“.`);
			const topic = await createTopic(name);
			const gitSync = await syncTopicsToGit(await listConfiguredTopics(), {
				actor: actor.author_handle
			});
			return result({ topic: topic.name, git_sync: gitSync });
		}
	);

	server.registerTool(
		'set_post_topic',
		{
			description: 'Ordnet einem Beitrag ein vorhandenes Thema zu.',
			inputSchema: { post_id: postId, topic: z.string().describe('Thema aus list_taxonomy') },
			annotations: { ...additive, destructiveHint: true, idempotentHint: true }
		},
		async ({ post_id, topic: name }) => {
			const post = await requirePost(post_id);
			const topic = await requireTopic(name);
			const saved = await save(post, 'topic', { topic });
			return result({ ...saved.info, topic });
		}
	);

	server.registerTool(
		'update_post_tags',
		{
			description: `Fügt einzelne Tags eines Beitrags hinzu oder entfernt sie, höchstens ${MAX_TAGS_PER_POST} je Beitrag. Vorhandene Tags aus list_taxonomy bevorzugen.`,
			inputSchema: { post_id: postId, add: tagList.optional(), remove: tagList.optional() },
			annotations: { ...additive, idempotentHint: true }
		},
		async ({ post_id, add = [], remove = [] }) => {
			const post = await requirePost(post_id);
			const { tags, newTags } = await changeTags(getEditablePostFields(post).tags, add, remove);
			const saved = await save(post, 'tags', { tags });
			return result({ ...saved.info, tags, new_tags: newTags });
		}
	);
}
