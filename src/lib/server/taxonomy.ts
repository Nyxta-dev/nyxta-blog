import { z } from 'zod';
import { getEditablePostFields } from '#lib/contentModel';
import { MAX_ALIASES, MAX_SHORT_CHARS, MAX_TERM_CHARS } from '#lib/glossaryDrafts';
import { findSameTag } from '#lib/metadataRules';
import {
	MAX_TAG_LENGTH,
	MAX_TAGS_PER_POST,
	normalizeSingleTag,
	SUGGESTED_TAGS
} from '#lib/tags';
import { createPost, listAllPosts, listConfiguredTopics, listFolders, type Post } from './db';
import { syncPostToGit, type GitSyncResult } from './gitSync';

/** A rule of the glossary, topics or tags is broken. The message is meant for the person asking. */
export class TaxonomyError extends Error {
	constructor(
		message: string,
		/** The entry that already uses `term`. */
		readonly taken?: { term: string; post: Post }
	) {
		super(message);
		this.name = 'TaxonomyError';
	}
}

const term = z.string().trim().min(1).max(MAX_TERM_CHARS);
export const tagList = z.array(z.string().trim().min(1).max(MAX_TAG_LENGTH));

/** Also the input of the MCP tool, so the descriptions address the model. */
export const glossaryTermSchema = z.object({
	title: term.describe('Der Begriff'),
	short: z
		.string()
		.trim()
		.min(1)
		.max(MAX_SHORT_CHARS)
		.describe('Kurzdefinition in ein bis zwei Sätzen'),
	body_md: z.string().max(100_000).optional().describe('Ausführlicher Text in Markdown'),
	aliases: z
		.array(term)
		.max(MAX_ALIASES)
		.describe(
			'Synonyme. Veröffentlichte Aliase werden in allen Beiträgen automatisch verlinkt, deshalb keine sehr kurzen oder allgemeinen Wörter.'
		)
		.optional(),
	en_term: term.optional().describe('Englischer Begriff'),
	topic: z.string().describe('Vorhandenes Thema aus list_taxonomy'),
	tags: tagList.optional()
});

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Live and draft wording of an entry, so neither is created a second time. */
export function glossaryNames(post: Post): string[] {
	return [post, getEditablePostFields(post)].flatMap(({ title, meta }) =>
		[title, ...(meta.aliases ?? []), meta.en_term ?? ''].filter(Boolean)
	);
}

export async function listGlossary(): Promise<Post[]> {
	return (await listAllPosts()).filter((p) => getEditablePostFields(p).type === 'glossar');
}

/** The first entry that already uses one of the terms, also as a synonym, English name or draft. */
export function findTakenTerm(
	terms: string[],
	glossary: Post[]
): { term: string; post: Post } | undefined {
	for (const post of glossary) {
		const taken = terms.find((t) => glossaryNames(post).some((name) => same(name, t)));
		if (taken) return { term: taken, post };
	}
}

export function assertDistinctTerms(terms: string[]): void {
	const seen = new Set<string>();
	for (const raw of terms) {
		const key = raw.toLowerCase();
		if (seen.has(key)) {
			throw new TaxonomyError(`„${raw}“ kommt innerhalb desselben Eintrags mehrfach vor.`);
		}
		seen.add(key);
	}
}

export async function assertTermsAreNew(terms: string[], ownId?: number): Promise<void> {
	const taken = findTakenTerm(
		terms,
		(await listGlossary()).filter((p) => p.id !== ownId)
	);
	if (!taken) return;
	const { term, post } = taken;
	throw new TaxonomyError(
		`„${term}“ gibt es schon im Glossareintrag „${getEditablePostFields(post).title}“ (ID ${post.id}, Slug ${post.slug}).`,
		taken
	);
}

export async function requireTopic(name: string): Promise<string> {
	const topics = await listConfiguredTopics();
	const topic = topics.find((t) => same(t.name, name.trim()));
	if (!topic) {
		throw new TaxonomyError(
			`Das Thema „${name}“ gibt es nicht. Gültige Themen: ${topics.map((t) => t.name).join(', ')}.`
		);
	}
	return topic.name;
}

/** All tags in use, by lower-case spelling. */
export function countTags(posts: Post[]): Map<string, { tag: string; count: number }> {
	const tags = new Map<string, { tag: string; count: number }>();
	for (const post of posts) {
		for (const tag of getEditablePostFields(post).tags) {
			const known = tags.get(tag.toLowerCase());
			if (known) known.count += 1;
			else tags.set(tag.toLowerCase(), { tag, count: 1 });
		}
	}
	return tags;
}

/** Adds and removes tags, reusing existing spellings. Rejects what `normalizeTags` would cut off. */
export async function changeTags(current: string[], add: string[], remove: string[]) {
	const used = [...countTags(await listAllPosts()).values()].map(({ tag }) => tag);
	const clean = (raw: string) => {
		const tag = normalizeSingleTag(raw);
		if (!tag) throw new TaxonomyError(`„${raw}“ ist kein gültiger Tag.`);
		return tag;
	};
	const removed = remove.map((t) => clean(t).toLowerCase());
	const tags = current.filter((t) => !removed.includes(t.toLowerCase()));
	const newTags: string[] = [];
	for (const raw of add) {
		const tag = clean(raw);
		if (findSameTag(tag, tags)) continue;
		const known = findSameTag(tag, used);
		const spelling = known ?? findSameTag(tag, SUGGESTED_TAGS) ?? tag;
		tags.push(spelling);
		if (!known) newTags.push(spelling);
	}
	if (tags.length > MAX_TAGS_PER_POST) {
		throw new TaxonomyError(
			`Mit ${tags.length} Tags wäre die Grenze von ${MAX_TAGS_PER_POST} überschritten. Es wurde nichts geändert.`
		);
	}
	return { tags, newTags };
}

/** Creates a glossary entry, always as a draft. Shared by the CMS and the MCP connector. */
export async function createGlossaryTerm(
	input: z.infer<typeof glossaryTermSchema>,
	actor: { author_name: string; author_handle: string }
): Promise<{ post: Post; newTags: string[]; gitSync: GitSyncResult }> {
	const terms = [
		input.title,
		...(input.aliases ?? []),
		...(input.en_term ? [input.en_term] : [])
	];
	assertDistinctTerms(terms);
	await assertTermsAreNew(terms);
	const topic = await requireTopic(input.topic);
	const { tags, newTags } = await changeTags([], input.tags ?? [], []);
	const post = await createPost({
		title: input.title,
		type: 'glossar',
		excerpt: '',
		body_md: input.body_md ?? '',
		topic,
		tags,
		status: 'draft',
		review_interval: '12m',
		meta: { short: input.short, aliases: input.aliases, en_term: input.en_term },
		author_name: actor.author_name,
		author_handle: actor.author_handle
	});
	const gitSync = await syncPostToGit(post, await listFolders(), { actor: actor.author_handle });
	return { post, newTags, gitSync };
}
