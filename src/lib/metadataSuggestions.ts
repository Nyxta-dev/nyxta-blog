/** Answer of `POST /api/posts/[id]/metadata-suggestions`. Every value already passed the rules. */
export interface MetadataSuggestions {
	slug: { value: string; reason: string } | null;
	topic: { value: string; reason: string } | null;
	tags: { value: string; reason: string; isNew: boolean }[];
}
