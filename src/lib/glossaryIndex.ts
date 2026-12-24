export interface GlossaryEntry {
	slug: string;
	title: string;
	url: string;
	englishName: string;
	short: string;
}

export interface GlossaryGroup {
	letter: string;
	id: string;
	entries: GlossaryEntry[];
}

const OTHER = '0–9';
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', OTHER];

const collator = new Intl.Collator('de', { numeric: true });

function letterOf(title: string): string {
	const first = title.trim().normalize('NFD').charAt(0).toUpperCase().charAt(0);
	return /[A-Z]/.test(first) ? first : OTHER;
}

/** All letters in order, including those without entries, so the letter bar can show them as inactive. */
export function groupGlossary(entries: GlossaryEntry[]): GlossaryGroup[] {
	const sorted = [...entries].sort(
		(a, b) => collator.compare(a.title, b.title) || collator.compare(a.slug, b.slug)
	);
	return LETTERS.map((letter) => ({
		letter,
		id: `buchstabe-${letter === OTHER ? '0-9' : letter.toLowerCase()}`,
		entries: sorted.filter((entry) => letterOf(entry.title) === letter)
	}));
}
