import { normalizeStringList, type ContentStatus } from './contentModel';
import type { Post } from './server/db';
import type { GitSyncResult, GitSyncStatus } from './server/gitSync';

export const MAX_TERM_CHARS = 120;
export const MAX_SHORT_CHARS = 500;
export const MAX_ALIASES = 25;

/** What the CMS form holds; synonyms are typed as one comma-separated line. */
export interface GlossaryDraftForm {
	title: string;
	short: string;
	topic: string;
	aliases: string;
	enTerm: string;
}

/** An entry that already uses `term` as its title, synonym or English name. */
export interface ExistingGlossaryEntry {
	term: string;
	id: number;
	title: string;
	short: string;
	status: ContentStatus;
}

export interface CreatedGlossaryDraft {
	post: Post;
	gitSync: GitSyncResult;
	gitSyncStatus: GitSyncStatus;
}

export type GlossaryDraftResult =
	| { created: CreatedGlossaryDraft }
	| { problem: string; existing?: ExistingGlossaryEntry };

export async function createGlossaryDraft(form: GlossaryDraftForm): Promise<GlossaryDraftResult> {
	const aliases = normalizeStringList(form.aliases);
	try {
		const res = await fetch('/api/glossary', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				title: form.title,
				short: form.short,
				topic: form.topic,
				...(aliases.length > 0 ? { aliases } : {}),
				...(form.enTerm.trim() ? { en_term: form.enTerm } : {})
			})
		});
		const out = await res.json().catch(() => ({}));
		if (res.ok && out.post) return { created: out };
		return { problem: out.message || 'Entwurf konnte nicht angelegt werden.', existing: out.existing };
	} catch {
		return {
			problem: 'Verbindung unterbrochen. Bitte in der Liste prüfen, ob der Entwurf schon da ist.'
		};
	}
}

/** Null also when the check fails: creating the draft checks again. */
export async function findExistingEntry(
	term: string,
	signal?: AbortSignal
): Promise<ExistingGlossaryEntry | null> {
	try {
		const res = await fetch(`/api/glossary?${new URLSearchParams({ term })}`, { signal });
		return res.ok ? (await res.json()).existing : null;
	} catch {
		return null;
	}
}
