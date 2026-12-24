export interface FieldSuggestion {
	value: string;
	reason: string;
}

export interface SourceSuggestion extends FieldSuggestion {
	/** The line this replaces, null for a link from the text that is not listed yet. */
	replaces: string | null;
	/** Names what is missing. Empty when the source is complete. */
	incomplete: string;
}

/** Answer of `POST /api/posts/[id]/metadata-suggestions`. Every value already passed the rules. */
export interface MetadataSuggestions {
	excerpt: FieldSuggestion | null;
	slug: FieldSuggestion | null;
	topic: FieldSuggestion | null;
	tags: (FieldSuggestion & { isNew: boolean })[];
	/** `value` is the slug. */
	related: (FieldSuggestion & { title: string })[];
	sources: SourceSuggestion[];
}
