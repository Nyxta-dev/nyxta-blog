import {
	SECTION_CONFIGS,
	type ContentMeta,
	type ContentType,
	type LicenseInfo,
	type SectionConfig
} from '#lib/contentModel';
import { formatGermanDate, formatIssueNumber } from '#lib/slug';

/** What the shared list row needs to know about an entry. */
export interface EntryItem {
	type: ContentType;
	issue_number: number | null;
	topic: string;
	tags?: string[];
	author_name: string;
	published_at: string | null;
	readingMinutes: number;
	folderLabel?: string;
	licenseInfo?: LicenseInfo;
	meta?: ContentMeta;
}

export interface GutterLabel {
	value: string;
	note?: string;
}

export interface CountLabel {
	value: string;
	noun: string;
	/** Both as one sentence for screen readers */
	text: string;
}

export interface EntryFact {
	text: string;
	href?: string;
	external?: boolean;
	title?: string;
	datetime?: string;
}

export interface EntryChip {
	text: string;
	href: string;
	accent?: boolean;
}

/** `anchor` jumps back to the list on pages where it does not stand at the top. */
export const filterHref = (listPath: string, name: string, value: string, anchor = '') =>
	`${listPath}?${name}=${encodeURIComponent(value)}${anchor}`;

/**
 * Label in the left gutter. Only posts carry an issue number, so other types show their name.
 * Inside their own section the type is known and the most useful property takes its place.
 */
export function gutterLabel(
	item: Pick<EntryItem, 'type' | 'issue_number' | 'meta'>,
	inOwnSection = false
): GutterLabel {
	if (item.type === 'beitrag') return { value: formatIssueNumber(item.issue_number) };
	if (inOwnSection) {
		if (item.type === 'use-case' && item.meta?.severity) {
			return { value: item.meta.severity, note: 'Schweregrad' };
		}
		if (item.type === 'regel' && item.meta?.format) {
			return { value: item.meta.format, note: 'Format' };
		}
		if (item.type === 'leitfaden') {
			const steps = item.meta?.steps?.length ?? 0;
			return { value: String(steps), note: steps === 1 ? 'Schritt' : 'Schritte' };
		}
	}
	// "Glossareintrag" does not fit the gutter.
	return {
		value: item.type === 'glossar' ? SECTION_CONFIGS.glossar.label : SECTION_CONFIGS[item.type].singular
	};
}

/** Next or previous entry of the same section: "Neuerer Beitrag #03", "Ältere Regel". */
export function neighbourLabel(
	item: Pick<EntryItem, 'type' | 'issue_number' | 'meta'>,
	isNewer: boolean
): GutterLabel {
	const ending = item.type === 'regel' || item.type === 'vorlage' ? 'e' : 'er';
	const word = `${isNewer ? 'Neuer' : 'Älter'}${ending}`;
	if (item.type === 'glossar') return { value: 'Begriff', note: word };
	return { ...gutterLabel(item), note: item.type === 'beitrag' ? `${word} Beitrag` : word };
}

/** "2 Beiträge", with a filter "1 von 2 Beiträgen": German puts the noun into the dative there. */
export function countLabel(
	count: number,
	total: number,
	filtered: boolean,
	singular: string,
	plural: string
): CountLabel {
	const dative = /[ns]$/.test(plural) ? plural : `${plural}n`;
	const value = filtered ? `${count} von ${total}` : String(count);
	const noun = (filtered ? total : count) === 1 ? singular : filtered ? dative : plural;
	return { value, noun, text: `${value} ${noun}` };
}

/** Text of a link to the whole section. "Alle Glossar" would be no German. */
export const allLabel = (section: Pick<SectionConfig, 'type' | 'label'>) =>
	section.type === 'glossar' ? 'Alle Begriffe' : `Alle ${section.label}`;

/** Tags without the one that only repeats the topic. */
export function distinctTags(topic: string, tags: string[] | undefined): string[] {
	const same = topic.trim().toLowerCase();
	return (tags ?? []).filter((tag) => tag.trim().toLowerCase() !== same);
}

/** The properties of a type that its gutter label does not show already. */
function typeFacts(item: EntryItem, inOwnSection: boolean): EntryFact[] {
	const { meta } = item;
	const steps = meta?.steps?.length ?? 0;
	const facts: Array<string | false | undefined> = [];
	if (item.type === 'use-case') {
		facts.push(
			!inOwnSection && meta?.severity && `Schweregrad: ${meta.severity}`,
			meta?.maturity && `Reifegrad: ${meta.maturity}`
		);
	} else if (item.type === 'regel') {
		facts.push(!inOwnSection && meta?.format && `Format: ${meta.format}`, meta?.rule_file);
	} else if (item.type === 'vorlage') {
		facts.push(meta?.audience && `Zielgruppe: ${meta.audience}`);
	} else if (item.type === 'leitfaden') {
		facts.push(
			!inOwnSection && `${steps} ${steps === 1 ? 'Schritt' : 'Schritte'}`,
			meta?.estimated_time && `Dauer: ${meta.estimated_time}`
		);
	}
	const list: EntryFact[] = facts.filter((text) => typeof text === 'string').map((text) => ({ text }));
	// Rules and templates are made to be copied, so their license belongs next to them (Issue #10).
	if ((item.type === 'regel' || item.type === 'vorlage') && item.licenseInfo) {
		list.push({
			text: `Lizenz: ${item.licenseInfo.id}`,
			href: item.licenseInfo.url,
			title: item.licenseInfo.name,
			external: true
		});
	}
	return list;
}

/** Facts in the order topic, author, date, reading time. Full-width lists also name the type details. */
export function entryFacts(
	item: EntryItem,
	listPath: string,
	{
		detailed = false,
		inOwnSection = false,
		anchor = ''
	}: { detailed?: boolean; inOwnSection?: boolean; anchor?: string } = {}
): EntryFact[] {
	return [
		{ text: item.topic, href: filterHref(listPath, 'topic', item.topic, anchor) },
		...(detailed && item.folderLabel ? [{ text: `Ordner: ${item.folderLabel}` }] : []),
		...(detailed ? typeFacts(item, inOwnSection) : []),
		{ text: item.author_name },
		{ text: formatGermanDate(item.published_at), datetime: item.published_at ?? undefined },
		{ text: `${item.readingMinutes} Min.` }
	];
}

/** Clickable filters of a row: techniques first, then tags. */
export function entryChips(item: EntryItem, listPath: string, anchor = ''): EntryChip[] {
	return [
		...(item.meta?.mitre_attack ?? []).map((tech) => ({
			text: tech,
			href: filterHref('/suche', 'mitre', tech),
			accent: true
		})),
		...distinctTags(item.topic, item.tags).map((tag) => ({
			text: tag,
			href: filterHref(listPath, 'tag', tag, anchor)
		}))
	];
}
