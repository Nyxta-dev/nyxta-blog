export interface FilterOption {
	value: string;
	label: string;
	count: number;
}

export interface FilterField {
	/** Name of the URL parameter */
	name: string;
	label: string;
	value: string;
	/** Text of the option that clears this filter */
	all: string;
	options: FilterOption[];
	/** Free text with suggestions instead of a fixed list */
	placeholder?: string;
}

/** Topic, folder, tag and technique: the filters that every list of the library offers (#4, #9). */
export function libraryFilters(data: {
	activeTopic: string;
	activeFolder: string;
	activeTag: string;
	activeMitre: string;
	topics: Array<{ topic: string; count: number }>;
	folderOptions: FilterOption[];
	tags: Array<{ tag: string; count: number }>;
	mitreTechniques: Array<{ technique: string; count: number }>;
}): FilterField[] {
	const option = (value: string, count: number) => ({ value, label: value, count });
	return [
		{
			name: 'topic',
			label: 'Thema',
			value: data.activeTopic,
			all: 'Alle Themen',
			options: data.topics.map((t) => option(t.topic, t.count))
		},
		{
			name: 'folder',
			label: 'Ordner',
			value: data.activeFolder,
			all: 'Alle Ordner',
			options: data.folderOptions
		},
		{
			name: 'tag',
			label: 'Tag',
			value: data.activeTag,
			all: 'Alle Tags',
			options: data.tags.map((t) => option(t.tag, t.count))
		},
		{
			name: 'mitre',
			label: 'MITRE ATT&CK',
			value: data.activeMitre,
			all: 'Alle Techniken',
			options: data.mitreTechniques.map((m) => option(m.technique, m.count)),
			placeholder: 'z. B. T1059'
		}
	];
}

/**
 * Splits the fields into the ones that are always visible and the ones behind "Weitere Filter".
 * That group starts open as soon as one of its filters is set, so an active filter is never hidden.
 */
export function splitFilters(fields: FilterField[], primary: readonly string[]) {
	const more = fields.filter((f) => !primary.includes(f.name));
	return {
		main: fields.filter((f) => primary.includes(f.name)),
		more,
		open: more.some((f) => f.value !== '')
	};
}

/** What is filtered right now, one entry per URL parameter, so that each can be removed on its own. */
export function activeFilters(query: string, fields: FilterField[]) {
	const set = fields
		.filter((f) => f.value !== '')
		.map((f) => {
			const option = f.options.find((o) => o.value.toLowerCase() === f.value.toLowerCase());
			return { name: f.name, text: `${f.label}: ${option?.label ?? f.value}` };
		});
	return query ? [{ name: 'q', text: `Suche: „${query}“` }, ...set] : set;
}

/** Address of the same list without one filter. */
export function withoutFilter(url: Pick<URL, 'pathname' | 'search'>, name: string): string {
	const params = new URLSearchParams(url.search);
	params.delete(name);
	const rest = params.toString();
	return rest ? `${url.pathname}?${rest}` : url.pathname;
}
