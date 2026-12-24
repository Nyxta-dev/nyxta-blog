import { slugify } from './slug';
import { normalizeTags, tagsEqual } from './tags';

export const CONTENT_TYPES = [
	'beitrag',
	'glossar',
	'use-case',
	'regel',
	'vorlage',
	'leitfaden'
] as const;

export type ContentType = (typeof CONTENT_TYPES)[number];

export const CONTENT_STATUSES = ['draft', 'review', 'published'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const AI_ASSIST_LEVELS = ['keine', 'review', 'rohfassung'] as const;
export type AiAssistLevel = (typeof AI_ASSIST_LEVELS)[number];

export const DEFAULT_TOPICS = [
	'SOC',
	'Detection Engineering',
	'Netzwerk',
	'Incident Response',
	'Compliance und Governance'
] as const;

export const COMPLIANCE_TOPIC_NAME = 'Compliance und Governance';

export const SECTION_SHORT_CODES: Record<ContentType, string> = {
	beitrag: 'BTG',
	glossar: 'GLS',
	'use-case': 'UC',
	regel: 'RGL',
	vorlage: 'VRL',
	leitfaden: 'LTF'
};

export type SectionVisibilityMap = Record<ContentType, boolean>;

export interface SectionSettingRecord {
	type: ContentType;
	visible: boolean;
	updated_at: string;
}

export function defaultSectionVisibilityMap(): SectionVisibilityMap {
	return {
		beitrag: true,
		glossar: true,
		'use-case': true,
		regel: true,
		vorlage: true,
		leitfaden: true
	};
}

export function normalizeSectionVisibilityMap(raw: unknown): SectionVisibilityMap {
	const defaults = defaultSectionVisibilityMap();
	if (!raw || typeof raw !== 'object') return defaults;
	const obj = raw as Record<string, unknown>;
	for (const type of CONTENT_TYPES) {
		if (typeof obj[type] === 'boolean') {
			defaults[type] = obj[type];
		}
	}
	return defaults;
}

export interface SectionConfig {
	type: ContentType;
	segment: string;
	path: string;
	label: string;
	singular: string;
	description: string;
	emptyHeadline: string;
	emptyText: string;
	defaultLicense: string;
}

export const SECTION_CONFIGS: Record<ContentType, SectionConfig> = {
	beitrag: {
		type: 'beitrag',
		segment: 'posts',
		path: '/posts',
		label: 'Beiträge',
		singular: 'Beitrag',
		description:
			'Technische Artikel, Architektur-Analysen und Praxisberichte aus dem Security-Betrieb.',
		emptyHeadline: 'Noch keine Beiträge veröffentlicht',
		emptyText: 'Hier erscheinen technische Beiträge zu SIEM, SOC, Härtung und Betrieb.',
		defaultLicense: 'CC-BY-SA-4.0'
	},
	glossar: {
		type: 'glossar',
		segment: 'glossar',
		path: '/glossar',
		label: 'Glossar',
		singular: 'Glossareintrag',
		description:
			'Kompakte Begriffserklärungen aus Security Operations, Detection Engineering und Compliance.',
		emptyHeadline: 'Noch keine Glossareinträge veröffentlicht',
		emptyText: 'Hier entsteht das technische Glossar mit Querverweisen in alle Inhalte.',
		defaultLicense: 'CC-BY-SA-4.0'
	},
	'use-case': {
		type: 'use-case',
		segment: 'use-cases',
		path: '/use-cases',
		label: 'Use Cases',
		singular: 'Use Case',
		description:
			'Dokumentierte Erkennungsszenarien mit Datenquellen, MITRE-ATT&CK-Zuordnung, Reifegrad und Fehlalarm-Hinweisen.',
		emptyHeadline: 'Noch keine Use Cases veröffentlicht',
		emptyText: 'Hier werden strukturierte SIEM- und SOC-Use-Cases mit MITRE-ATT&CK-Bezug gesammelt.',
		defaultLicense: 'CC-BY-SA-4.0'
	},
	regel: {
		type: 'regel',
		segment: 'regeln',
		path: '/regeln',
		label: 'Regeln',
		singular: 'Regel',
		description:
			'Erkennungsregeln (z. B. Sigma, EQL, KQL, YARA) mit getesteten Umgebungen und direktem Regelbezug.',
		emptyHeadline: 'Noch keine Regeln veröffentlicht',
		emptyText: 'Hier werden getestete Erkennungsregeln unter offenen Lizenzen bereitgestellt.',
		defaultLicense: 'Apache-2.0'
	},
	vorlage: {
		type: 'vorlage',
		segment: 'vorlagen',
		path: '/vorlagen',
		label: 'Vorlagen',
		singular: 'Vorlage',
		description:
			'Praxiserprobte Checklisten, Richtlinien-Entwürfe und Arbeitsvorlagen zum direkten Download.',
		emptyHeadline: 'Noch keine Vorlagen veröffentlicht',
		emptyText: 'Hier erscheinen herunterladbare Vorlagen, Checklisten und Prozessdokumente.',
		defaultLicense: 'CC-BY-SA-4.0'
	},
	leitfaden: {
		type: 'leitfaden',
		segment: 'leitfaden',
		path: '/leitfaden',
		label: 'Leitfäden',
		singular: 'Leitfaden',
		description:
			'Geführte Schritt-für-Schritt-Anleitungen, die zusammengehörige Inhalte in fester Reihenfolge verbinden.',
		emptyHeadline: 'Noch keine Leitfäden veröffentlicht',
		emptyText: 'Hier entstehen mehrstufige Leitfäden für Aufbau, Einführung und Incident Response.',
		defaultLicense: 'CC-BY-SA-4.0'
	}
};

export interface ContentMeta {
	// glossar
	short?: string;
	aliases?: string[];
	en_term?: string;
	// use-case
	data_sources?: string[];
	mitre_attack?: string[];
	severity?: string;
	maturity?: string;
	false_positives?: string[];
	// regel
	format?: string;
	rule_file?: string;
	tested_with?: string[];
	// vorlage
	download?: string;
	audience?: string;
	// leitfaden
	steps?: string[];
	estimated_time?: string;
}

export interface LicenseInfo {
	id: string;
	name: string;
	url: string;
}

export const KNOWN_LICENSES: Record<string, LicenseInfo> = {
	'CC-BY-SA-4.0': {
		id: 'CC-BY-SA-4.0',
		name: 'Creative Commons Namensnennung – Weitergabe unter gleichen Bedingungen 4.0 International (CC-BY-SA-4.0)',
		url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.de'
	},
	'CC-BY-4.0': {
		id: 'CC-BY-4.0',
		name: 'Creative Commons Namensnennung 4.0 International (CC-BY-4.0)',
		url: 'https://creativecommons.org/licenses/by/4.0/deed.de'
	},
	'CC0-1.0': {
		id: 'CC0-1.0',
		name: 'Creative Commons Zero 1.0 Universal (CC0-1.0)',
		url: 'https://creativecommons.org/publicdomain/zero/1.0/deed.de'
	},
	'Apache-2.0': {
		id: 'Apache-2.0',
		name: 'Apache License 2.0 (Apache-2.0)',
		url: 'https://www.apache.org/licenses/LICENSE-2.0'
	},
	MIT: {
		id: 'MIT',
		name: 'MIT License (MIT)',
		url: 'https://opensource.org/license/mit'
	},
	'BSD-3-Clause': {
		id: 'BSD-3-Clause',
		name: 'BSD 3-Clause License (BSD-3-Clause)',
		url: 'https://opensource.org/license/bsd-3-clause'
	},
	'GPL-3.0-or-later': {
		id: 'GPL-3.0-or-later',
		name: 'GNU General Public License v3.0 or later (GPL-3.0-or-later)',
		url: 'https://www.gnu.org/licenses/gpl-3.0.html'
	}
};

const SPDX_LIKE_RE = /^[A-Za-z0-9][A-Za-z0-9.+_-]{1,63}$/;

export function isContentType(value: unknown): value is ContentType {
	return typeof value === 'string' && (CONTENT_TYPES as readonly string[]).includes(value);
}

export function normalizeContentType(value: unknown): ContentType {
	if (typeof value === 'string') {
		const clean = value.trim().toLowerCase();
		if (isContentType(clean)) return clean;
	}
	return 'beitrag';
}

export function isContentStatus(value: unknown): value is ContentStatus {
	return typeof value === 'string' && (CONTENT_STATUSES as readonly string[]).includes(value);
}

export function normalizeContentStatus(value: unknown): ContentStatus {
	if (typeof value === 'string') {
		const clean = value.trim().toLowerCase();
		if (isContentStatus(clean)) return clean;
	}
	return 'draft';
}

export function isAiAssistLevel(value: unknown): value is AiAssistLevel {
	return typeof value === 'string' && (AI_ASSIST_LEVELS as readonly string[]).includes(value);
}

export function normalizeAiAssist(value: unknown): AiAssistLevel | null {
	if (typeof value !== 'string') return null;
	const clean = value.trim().toLowerCase();
	return isAiAssistLevel(clean) ? clean : null;
}

export function aiAssistLabel(level: AiAssistLevel): string {
	switch (level) {
		case 'keine':
			return 'Ohne KI-Unterstützung verfasst';
		case 'review':
			return 'Redaktionell mit KI-Review geprüft';
		case 'rohfassung':
			return 'KI-gestützte Rohfassung, redaktionell überarbeitet und geprüft';
	}
}

export function statusLabel(status: ContentStatus): string {
	switch (status) {
		case 'published':
			return 'Veröffentlicht';
		case 'review':
			return 'In Prüfung';
		case 'draft':
			return 'Entwurf';
	}
}

export function sectionPathForType(type: ContentType): string {
	return SECTION_CONFIGS[type]?.path ?? '/posts';
}

export function contentUrlForItem(item: { type?: ContentType | null; slug: string }): string {
	const type = normalizeContentType(item.type);
	return `${sectionPathForType(type)}/${item.slug}`;
}

export function markdownUrlForItem(item: { type?: ContentType | null; slug: string }): string {
	return `${contentUrlForItem(item)}.md`;
}

/** Empty when the English name only repeats the title, as with most abbreviations. */
export function glossaryEnglishName(item: { title: string; meta?: ContentMeta }): string {
	const name = item.meta?.en_term?.trim() ?? '';
	return name.toLowerCase() === item.title.trim().toLowerCase() ? '' : name;
}

export function typeFromSectionSegment(segment: string): ContentType | null {
	const clean = segment.trim().toLowerCase();
	for (const type of CONTENT_TYPES) {
		if (SECTION_CONFIGS[type].segment === clean) return type;
	}
	return null;
}

export function defaultLicenseForType(type: ContentType): string {
	return SECTION_CONFIGS[type]?.defaultLicense ?? 'CC-BY-SA-4.0';
}

export function isValidLicense(value: unknown): boolean {
	if (typeof value !== 'string') return false;
	const clean = value.trim();
	if (!clean) return false;
	return clean in KNOWN_LICENSES || SPDX_LIKE_RE.test(clean);
}

export function getLicenseInfo(license: string | null | undefined, type: ContentType = 'beitrag'): LicenseInfo {
	const id = (license || '').trim() || defaultLicenseForType(type);
	const known = KNOWN_LICENSES[id];
	if (known) return known;
	return {
		id,
		name: id,
		url: `https://spdx.org/licenses/${encodeURIComponent(id)}.html`
	};
}

export function normalizeStringList(raw: unknown, maxItems = 50): string[] {
	if (!raw) return [];
	let list: unknown[] = [];
	if (Array.isArray(raw)) {
		list = raw;
	} else if (typeof raw === 'string') {
		const trimmed = raw.trim();
		if (!trimmed) return [];
		if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
			try {
				const parsed = JSON.parse(trimmed);
				if (Array.isArray(parsed)) {
					list = parsed;
				} else {
					list = trimmed.slice(1, -1).split(',');
				}
			} catch {
				list = trimmed.slice(1, -1).split(',');
			}
		} else {
			list = trimmed.split(/[\n,;]/);
		}
	}

	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of list) {
		if (typeof item !== 'string' && typeof item !== 'number') continue;
		const clean = String(item)
			.trim()
			.replace(/^["']|["']$/g, '')
			.trim();
		if (!clean) continue;
		const key = clean.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(clean);
		if (out.length >= maxItems) break;
	}
	return out;
}

export function normalizeSlugList(raw: unknown, maxItems = 50): string[] {
	const items = normalizeStringList(raw, maxItems);
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of items) {
		const s = slugify(item);
		if (!s || seen.has(s)) continue;
		seen.add(s);
		out.push(s);
	}
	return out;
}

const MITRE_ID_RE = /^[TSM]\d{4}(?:\.\d{3})?$/i;

export function normalizeMitreIds(raw: unknown): string[] {
	const items = normalizeStringList(raw, 40);
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of items) {
		const upper = item.toUpperCase();
		if (seen.has(upper)) continue;
		seen.add(upper);
		out.push(upper);
	}
	return out;
}

export function isValidMitreId(id: string): boolean {
	return MITRE_ID_RE.test(id.trim());
}

export function mitreAttackUrl(id: string): string {
	const clean = id.trim().toUpperCase();
	if (/^T\d{4}\.\d{3}$/.test(clean)) {
		const [main, sub] = clean.split('.');
		return `https://attack.mitre.org/techniques/${main}/${sub}/`;
	}
	if (/^T\d{4}$/.test(clean)) {
		return `https://attack.mitre.org/techniques/${clean}/`;
	}
	return `https://attack.mitre.org/search/?q=${encodeURIComponent(clean)}`;
}

export function normalizeContentMeta(raw: unknown): ContentMeta {
	if (!raw || typeof raw !== 'object') return {};
	const obj = raw as Record<string, unknown>;
	const meta: ContentMeta = {};

	const str = (key: string): string | undefined => {
		const v = obj[key];
		if (typeof v !== 'string') return undefined;
		const t = v.trim();
		return t || undefined;
	};

	const short = str('short');
	if (short) meta.short = short;

	const aliases = normalizeStringList(obj.aliases, 25);
	if (aliases.length > 0) meta.aliases = aliases;

	const enTerm = str('en_term');
	if (enTerm) meta.en_term = enTerm;

	const dataSources = normalizeStringList(obj.data_sources, 30);
	if (dataSources.length > 0) meta.data_sources = dataSources;

	const mitre = normalizeMitreIds(obj.mitre_attack);
	if (mitre.length > 0) meta.mitre_attack = mitre;

	const severity = str('severity');
	if (severity) meta.severity = severity;

	const maturity = str('maturity');
	if (maturity) meta.maturity = maturity;

	const falsePositives = normalizeStringList(obj.false_positives, 30);
	if (falsePositives.length > 0) meta.false_positives = falsePositives;

	const format = str('format');
	if (format) meta.format = format;

	const ruleFile = str('rule_file');
	if (ruleFile) meta.rule_file = ruleFile;

	const testedWith = normalizeStringList(obj.tested_with, 20);
	if (testedWith.length > 0) meta.tested_with = testedWith;

	const download = str('download');
	if (download) meta.download = download;

	const audience = str('audience');
	if (audience) meta.audience = audience;

	const steps = normalizeSlugList(obj.steps, 50);
	if (steps.length > 0) meta.steps = steps;

	const estimatedTime = str('estimated_time');
	if (estimatedTime) meta.estimated_time = estimatedTime;

	return meta;
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function normalizeReviewedAt(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	const match = YMD_RE.exec(trimmed);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const d = new Date(Date.UTC(year, month - 1, day));
	if (
		d.getUTCFullYear() !== year ||
		d.getUTCMonth() !== month - 1 ||
		d.getUTCDate() !== day
	) {
		return null;
	}
	return trimmed;
}

export function isValidReviewedAt(value: unknown): boolean {
	return normalizeReviewedAt(value) !== null;
}

const REVIEW_INTERVAL_RE = /^(\d+)\s*([dmy])$/i;

export interface ParsedReviewInterval {
	amount: number;
	unit: 'd' | 'm' | 'y';
	normalized: string;
}

export function parseReviewInterval(value: unknown): ParsedReviewInterval | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (!trimmed) return null;
	const match = REVIEW_INTERVAL_RE.exec(trimmed);
	if (!match) return null;
	const amount = Number.parseInt(match[1], 10);
	if (!Number.isFinite(amount) || amount < 1 || amount > 3650) return null;
	const unit = match[2].toLowerCase() as 'd' | 'm' | 'y';
	return { amount, unit, normalized: `${amount}${unit}` };
}

export function computeReviewDueDate(
	reviewedAt: string | null | undefined,
	reviewInterval: string | null | undefined
): Date | null {
	const ymd = normalizeReviewedAt(reviewedAt);
	const parsed = parseReviewInterval(reviewInterval);
	if (!ymd || !parsed) return null;
	const [year, month, day] = ymd.split('-').map(Number);
	const due = new Date(Date.UTC(year, month - 1, day));
	if (parsed.unit === 'd') {
		due.setUTCDate(due.getUTCDate() + parsed.amount);
	} else if (parsed.unit === 'm') {
		due.setUTCMonth(due.getUTCMonth() + parsed.amount);
	} else {
		due.setUTCFullYear(due.getUTCFullYear() + parsed.amount);
	}
	return due;
}

export function isReviewOverdue(
	reviewedAt: string | null | undefined,
	reviewInterval: string | null | undefined,
	now: Date = new Date()
): boolean {
	const due = computeReviewDueDate(reviewedAt, reviewInterval);
	if (!due) return false;
	const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
	return todayUtc > due.getTime();
}

export function formatReviewDateGerman(value: string | null | undefined): string {
	if (!value) return '';
	const ymd = normalizeReviewedAt(value);
	const date = ymd ? new Date(`${ymd}T12:00:00Z`) : new Date(value);
	if (Number.isNaN(date.getTime())) return '';
	return new Intl.DateTimeFormat('de-DE', {
		day: '2-digit',
		month: '2-digit',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(date);
}

export function isComplianceTopic(topic: string | null | undefined): boolean {
	if (!topic) return false;
	return topic.trim().toLowerCase() === COMPLIANCE_TOPIC_NAME.toLowerCase();
}

export interface ValidationIssue {
	file: string;
	field: string;
	reason: string;
	severity: 'error' | 'warning';
}

export interface ContentValidationResult {
	valid: boolean;
	errors: ValidationIssue[];
	warnings: ValidationIssue[];
}

export interface ValidatableContent {
	title?: string;
	rawType?: string;
	type: ContentType;
	topic?: string;
	folder?: string | null;
	author?: string;
	rawStatus?: string;
	status: ContentStatus;
	reviewed_at?: string | null;
	rawReviewedAt?: string;
	review_interval?: string | null;
	rawReviewInterval?: string;
	license?: string | null;
	excerpt?: string;
	meta?: ContentMeta;
	ai_assist?: string | null;
	rawAiAssist?: string;
}

export function formatValidationIssue(issue: ValidationIssue): string {
	return `${issue.file} (${issue.field}): ${issue.reason}`;
}

export function validateContentRecord(
	content: ValidatableContent,
	options: {
		filePath?: string;
		validTopics?: ReadonlySet<string> | readonly string[];
	} = {}
): ContentValidationResult {
	const file = options.filePath || 'Inhalt';
	const errors: ValidationIssue[] = [];
	const warnings: ValidationIssue[] = [];

	const addError = (field: string, reason: string) => {
		errors.push({ file, field, reason, severity: 'error' });
	};
	const addWarning = (field: string, reason: string) => {
		warnings.push({ file, field, reason, severity: 'warning' });
	};

	// Structural checks (apply to draft, review, and published)
	if (content.rawType && !isContentType(content.rawType.trim().toLowerCase())) {
		addError(
			'type',
			`Ungültiger Inhaltstyp „${content.rawType}“. Erlaubt sind: ${CONTENT_TYPES.join(', ')}.`
		);
	}

	if (content.rawStatus && !isContentStatus(content.rawStatus.trim().toLowerCase())) {
		addError(
			'status',
			`Ungültiger Status „${content.rawStatus}“. Erlaubt sind: ${CONTENT_STATUSES.join(', ')}.`
		);
	}

	if (content.rawReviewedAt && !isValidReviewedAt(content.rawReviewedAt)) {
		addError('reviewed_at', `Ungültiges Datum „${content.rawReviewedAt}“. Erwartet wird JJJJ-MM-TT.`);
	}

	if (content.rawReviewInterval && !parseReviewInterval(content.rawReviewInterval)) {
		addError(
			'review_interval',
			`Ungültiges Prüfintervall „${content.rawReviewInterval}“. Beispiele: 6m, 12m, 24m, 90d.`
		);
	}

	if (content.license && !isValidLicense(content.license)) {
		addError(
			'license',
			`Ungültige Lizenzkennung „${content.license}“. Erwartet wird eine SPDX-Kennung wie CC-BY-SA-4.0 oder Apache-2.0.`
		);
	}

	if (content.rawAiAssist && !isAiAssistLevel(content.rawAiAssist.trim().toLowerCase())) {
		addError(
			'ai_assist',
			`Ungültiger Wert „${content.rawAiAssist}“. Erlaubt sind: ${AI_ASSIST_LEVELS.join(', ')}.`
		);
	}

	// Required field checks only block when status === 'published'
	if (content.status === 'published') {
		if (!content.title?.trim()) {
			addError('title', 'Pflichtfeld darf bei veröffentlichten Inhalten nicht leer sein.');
		}
		if (!content.topic?.trim()) {
			addError('topic', 'Pflichtfeld darf bei veröffentlichten Inhalten nicht leer sein.');
		} else if (options.validTopics) {
			const topicSet = new Set(
				[...options.validTopics].map((t) => t.trim().toLowerCase()).filter(Boolean)
			);
			if (topicSet.size > 0 && !topicSet.has(content.topic.trim().toLowerCase())) {
				addError(
					'topic',
					`Unbekanntes Thema „${content.topic}“. Konfigurierte Themen: ${[...options.validTopics].join(', ')}.`
				);
			}
		}
		if (!content.folder?.trim()) {
			addError(
				'folder',
				'Pflichtfeld fehlt (Ordner über Verzeichnispfad oder Frontmatter-Feld `folder` angeben).'
			);
		}
		if (!content.author?.trim()) {
			addError('author', 'Pflichtfeld darf bei veröffentlichten Inhalten nicht leer sein.');
		}
		if (!content.reviewed_at || !isValidReviewedAt(content.reviewed_at)) {
			if (!content.rawReviewedAt) {
				addError('reviewed_at', 'Pflichtfeld fehlt (Format JJJJ-MM-TT).');
			}
		}
		if (!content.review_interval || !parseReviewInterval(content.review_interval)) {
			if (!content.rawReviewInterval) {
				addError('review_interval', 'Pflichtfeld fehlt (z. B. 6m, 12m, 24m).');
			}
		}
		if (!content.license?.trim()) {
			addError('license', 'Pflichtfeld fehlt (z. B. CC-BY-SA-4.0 oder Apache-2.0).');
		}

		const meta = content.meta ?? {};
		switch (content.type) {
			case 'beitrag':
				if (!content.excerpt?.trim()) {
					addError('excerpt', 'Pflichtfeld für Typ `beitrag` fehlt.');
				}
				break;
			case 'glossar':
				if (!meta.short?.trim()) {
					addError('short', 'Pflichtfeld für Typ `glossar` fehlt (Kurzdefinition).');
				}
				break;
			case 'use-case':
				if (!meta.data_sources || meta.data_sources.length === 0) {
					addError('data_sources', 'Pflichtfeld für Typ `use-case` fehlt (mindestens eine Datenquelle).');
				}
				if (!meta.mitre_attack || meta.mitre_attack.length === 0) {
					addError('mitre_attack', 'Pflichtfeld für Typ `use-case` fehlt (mindestens eine MITRE-Technik).');
				}
				if (!meta.severity?.trim()) {
					addError('severity', 'Pflichtfeld für Typ `use-case` fehlt.');
				}
				if (!meta.maturity?.trim()) {
					addError('maturity', 'Pflichtfeld für Typ `use-case` fehlt.');
				}
				break;
			case 'regel':
				if (!meta.format?.trim()) {
					addError('format', 'Pflichtfeld für Typ `regel` fehlt (z. B. Sigma, EQL, KQL).');
				}
				if (!meta.rule_file?.trim()) {
					addError('rule_file', 'Pflichtfeld für Typ `regel` fehlt (Pfad oder Dateiname der Regel).');
				}
				if (!meta.tested_with || meta.tested_with.length === 0) {
					addError('tested_with', 'Pflichtfeld für Typ `regel` fehlt (getestete Umgebung/Version).');
				}
				break;
			case 'vorlage':
				if (!meta.download?.trim()) {
					addError('download', 'Pflichtfeld für Typ `vorlage` fehlt (Download-Pfad oder URL).');
				}
				if (!meta.audience?.trim()) {
					addError('audience', 'Pflichtfeld für Typ `vorlage` fehlt (Zielgruppe).');
				}
				break;
			case 'leitfaden':
				if (!meta.steps || meta.steps.length === 0) {
					addError('steps', 'Pflichtfeld für Typ `leitfaden` fehlt (geordnete Liste von Schritt-Slugs).');
				}
				break;
		}
	} else if (content.status === 'review') {
		if (!content.reviewed_at) {
			addWarning('reviewed_at', 'Prüfdatum fehlt noch vor Veröffentlichung.');
		}
	}

	return {
		valid: errors.length === 0,
		errors,
		warnings
	};
}

export interface EditablePostFields {
	slug: string;
	title: string;
	type: ContentType;
	excerpt: string;
	body_md: string;
	topic: string;
	tags: string[];
	folder_id: number | null;
	cover_image: string | null;
	cover_caption: string | null;
	reviewed_at: string | null;
	review_interval: string | null;
	license: string;
	related: string[];
	sources: string[];
	ai_assist: AiAssistLevel | null;
	meta: ContentMeta;
}

export interface PostDraftRevision extends EditablePostFields {
	updated_at: string;
	updated_by?: string | null;
}

export interface PostWithOptionalDraft extends EditablePostFields {
	status: ContentStatus;
	draft_revision?: PostDraftRevision | null;
}

export function hasUpdateDraft(post: {
	status: ContentStatus;
	draft_revision?: PostDraftRevision | null;
}): post is { status: 'published'; draft_revision: PostDraftRevision } {
	return post.status === 'published' && Boolean(post.draft_revision);
}

export function normalizeDraftRevision(
	raw: unknown,
	fallback?: Partial<EditablePostFields>
): PostDraftRevision | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	const type = normalizeContentType(obj.type ?? fallback?.type);
	const rawSlug = typeof obj.slug === 'string' ? obj.slug.trim() : '';
	const slug = rawSlug || fallback?.slug || '';
	const title =
		typeof obj.title === 'string'
			? obj.title.trim() || 'Ohne Titel'
			: fallback?.title || 'Ohne Titel';
	const excerpt =
		typeof obj.excerpt === 'string' ? obj.excerpt.trim() : (fallback?.excerpt ?? '');
	const bodyMd =
		typeof obj.body_md === 'string' ? obj.body_md : (fallback?.body_md ?? '');
	const topic =
		typeof obj.topic === 'string'
			? obj.topic.trim() || fallback?.topic || DEFAULT_TOPICS[0]
			: (fallback?.topic ?? DEFAULT_TOPICS[0]);
	const tags = obj.tags !== undefined ? normalizeTags(obj.tags) : normalizeTags(fallback?.tags);
	const folderId =
		obj.folder_id === null
			? null
			: typeof obj.folder_id === 'number' && Number.isInteger(obj.folder_id) && obj.folder_id > 0
				? obj.folder_id
				: obj.folder_id === undefined
					? (fallback?.folder_id ?? null)
					: null;
	const coverImage =
		obj.cover_image === null
			? null
			: typeof obj.cover_image === 'string'
				? obj.cover_image.trim() || null
				: obj.cover_image === undefined
					? (fallback?.cover_image ?? null)
					: null;
	const coverCaption =
		obj.cover_caption === null
			? null
			: typeof obj.cover_caption === 'string'
				? obj.cover_caption.trim() || null
				: obj.cover_caption === undefined
					? (fallback?.cover_caption ?? null)
					: null;
	const reviewedAt =
		obj.reviewed_at !== undefined
			? normalizeReviewedAt(obj.reviewed_at)
			: (fallback?.reviewed_at ?? null);
	const reviewInterval =
		obj.review_interval !== undefined
			? parseReviewInterval(obj.review_interval)?.normalized ?? null
			: (fallback?.review_interval ?? null);
	const license =
		typeof obj.license === 'string' && obj.license.trim()
			? obj.license.trim()
			: fallback?.license || defaultLicenseForType(type);
	const related =
		obj.related !== undefined
			? normalizeSlugList(obj.related)
			: normalizeSlugList(fallback?.related);
	const sources =
		obj.sources !== undefined
			? normalizeStringList(obj.sources, 40)
			: normalizeStringList(fallback?.sources, 40);
	const aiAssist =
		obj.ai_assist !== undefined
			? normalizeAiAssist(obj.ai_assist)
			: (fallback?.ai_assist ?? null);
	const meta =
		obj.meta !== undefined
			? normalizeContentMeta(obj.meta)
			: normalizeContentMeta(fallback?.meta);
	const updatedAt =
		typeof obj.updated_at === 'string' && obj.updated_at.trim()
			? obj.updated_at
			: new Date().toISOString();
	const updatedBy =
		typeof obj.updated_by === 'string' && obj.updated_by.trim() ? obj.updated_by.trim() : null;

	return {
		slug,
		title,
		type,
		excerpt,
		body_md: bodyMd,
		topic,
		tags,
		folder_id: folderId,
		cover_image: coverImage,
		cover_caption: coverCaption,
		reviewed_at: reviewedAt,
		review_interval: reviewInterval,
		license,
		related,
		sources,
		ai_assist: aiAssist,
		meta,
		updated_at: updatedAt,
		updated_by: updatedBy
	};
}

export function getEditablePostFields<T extends PostWithOptionalDraft>(
	post: T
): EditablePostFields {
	const src = hasUpdateDraft(post) ? post.draft_revision : post;
	return {
		slug: src.slug,
		title: src.title,
		type: src.type,
		excerpt: src.excerpt,
		body_md: src.body_md,
		topic: src.topic,
		tags: [...(src.tags ?? [])],
		folder_id: src.folder_id ?? null,
		cover_image: src.cover_image ?? null,
		cover_caption: src.cover_caption ?? null,
		reviewed_at: src.reviewed_at ?? null,
		review_interval: src.review_interval ?? null,
		license: src.license || defaultLicenseForType(src.type),
		related: [...(src.related ?? [])],
		sources: [...(src.sources ?? [])],
		ai_assist: src.ai_assist ?? null,
		meta: { ...(src.meta ?? {}) }
	};
}

export function applyDraftRevisionToPost<T extends PostWithOptionalDraft>(post: T): T {
	if (!hasUpdateDraft(post)) return post;
	const fields = getEditablePostFields(post);
	return {
		...post,
		...fields
	};
}

function stringArraysEqual(a: string[] | undefined, b: string[] | undefined): boolean {
	const left = a ?? [];
	const right = b ?? [];
	if (left.length !== right.length) return false;
	for (let i = 0; i < left.length; i++) {
		if (left[i] !== right[i]) return false;
	}
	return true;
}

export function draftRevisionMatchesLive(
	live: EditablePostFields,
	draft: EditablePostFields
): boolean {
	return (
		live.slug.trim() === draft.slug.trim() &&
		live.title.trim() === draft.title.trim() &&
		live.type === draft.type &&
		live.excerpt.trim() === draft.excerpt.trim() &&
		live.body_md.replace(/\r\n/g, '\n') === draft.body_md.replace(/\r\n/g, '\n') &&
		live.topic.trim() === draft.topic.trim() &&
		tagsEqual(live.tags, draft.tags) &&
		(live.folder_id ?? null) === (draft.folder_id ?? null) &&
		(live.cover_image || null) === (draft.cover_image || null) &&
		(live.cover_caption || null) === (draft.cover_caption || null) &&
		(live.reviewed_at || null) === (draft.reviewed_at || null) &&
		(live.review_interval || null) === (draft.review_interval || null) &&
		(live.license || defaultLicenseForType(live.type)) ===
			(draft.license || defaultLicenseForType(draft.type)) &&
		stringArraysEqual(live.related, draft.related) &&
		stringArraysEqual(live.sources, draft.sources) &&
		(live.ai_assist || null) === (draft.ai_assist || null) &&
		JSON.stringify(normalizeContentMeta(live.meta)) ===
			JSON.stringify(normalizeContentMeta(draft.meta))
	);
}

export interface CmsTemplateRecord {
	id: number;
	slug: string;
	name: string;
	description: string;
	type: ContentType;
	topic: string;
	tags: string[];
	review_interval: string | null;
	license: string;
	meta: ContentMeta;
	body_md: string;
	created_at: string;
	updated_at: string;
}

export interface CmsTemplateInput {
	slug?: string;
	name: string;
	description?: string;
	type: ContentType;
	topic?: string;
	tags?: string[];
	review_interval?: string | null;
	license?: string;
	meta?: ContentMeta;
	body_md: string;
}

export const DEFAULT_CMS_TEMPLATES: readonly CmsTemplateInput[] = [
	{
		slug: 'use-case-standard',
		name: 'Use Case (Standard)',
		description: 'Strukturiertes Erkennungsszenario mit Ziel, Datenquellen, Logik, Fehlalarmen und Reaktion.',
		type: 'use-case',
		topic: 'Detection Engineering',
		tags: ['use-case'],
		review_interval: '6m',
		license: 'CC-BY-SA-4.0',
		meta: {
			severity: 'mittel',
			maturity: 'entwurf',
			data_sources: ['Windows Security Events', 'Firewall-Logs'],
			mitre_attack: ['T1078'],
			false_positives: ['Wartungsfenster', 'Automatisierte Scanner']
		},
		body_md: [
			'## Ziel',
			'',
			'Welches Angriffs- oder Fehlverhalten soll dieser Use Case zuverlässig sichtbar machen?',
			'',
			'## Datenquellen',
			'',
			'- Logquelle / Sensor (benötigte Felder und Event-IDs)',
			'- Mindestaufbewahrung und Zeitabgleich',
			'',
			'## Erkennungslogik',
			'',
			'- Relevante Ereignisse und Schwellenwerte',
			'- Korrelation und Zeitfenster',
			'- Ausnahmeliste für bekannte Dienste',
			'',
			'## Bekannte Fehlalarme',
			'',
			'- Typische harmlose Auslöser und wie sie im Triage-Prozess ausgeschlossen werden',
			'',
			'## Reaktion (Playbook)',
			'',
			'1. Betroffenen Host, Account und Kontextdaten prüfen',
			'2. Aktivität gegen erwartetes Normalverhalten verifizieren',
			'3. Bei Bestätigung an Incident Response eskalieren'
		].join('\n')
	},
	{
		slug: 'regel-sigma-standard',
		name: 'Erkennungsregel (Sigma)',
		description: 'Vorlage für Sigma- und SIEM-Regeln mit Logik, Regeldatei, Testumgebung und Tuning-Hinweisen.',
		type: 'regel',
		topic: 'Detection Engineering',
		tags: ['sigma', 'regel'],
		review_interval: '6m',
		license: 'Apache-2.0',
		meta: {
			format: 'Sigma',
			rule_file: 'rules/sigma/beispiel-regel.yml',
			tested_with: ['Elastic 8.x', 'Sigma CLI'],
			mitre_attack: ['T1110']
		},
		body_md: [
			'## Überblick',
			'',
			'Kurze Beschreibung, welche Aktivität die Regel erkennt und in welcher Umgebung sie eingesetzt wird.',
			'',
			'## Voraussetzungen & Logfelder',
			'',
			'- Benötigtes Logschema (z. B. Windows Security / Sysmon / Zeek)',
			'- Erforderliche Felder und Normalisierung',
			'',
			'## Regeldefinition',
			'',
			'```yaml',
			'title: Beispiel-Erkennungsregel',
			'status: experimental',
			'logsource:',
			'  category: authentication',
			'detection:',
			'  selection:',
			'    event.outcome: failure',
			'  condition: selection',
			'level: medium',
			'```',
			'',
			'## Tests & Tuning',
			'',
			'- Getestete Logbeispiele und erwartete Fehlalarme',
			'- Empfohlene Filter für produktiven Betrieb'
		].join('\n')
	}
];
