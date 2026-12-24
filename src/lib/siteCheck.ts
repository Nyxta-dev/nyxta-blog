import type { ContentStatus, ContentType } from './contentModel';

/** Answer of `/api/site-check`, `/api/site-check/external-links` and the MCP tool `check_content`. */
export interface SiteCheckFinding {
	severity: 'error' | 'hint';
	field: string;
	problem: string;
	rule: string;
}

export interface SiteCheckPost {
	id: number;
	slug: string;
	title: string;
	type: ContentType;
	status: ContentStatus;
	/** A published post with an update draft is checked in the version its editors see. */
	checked_version: 'live' | 'update_draft' | 'draft';
	findings: SiteCheckFinding[];
}

export interface SiteCheckResult {
	checked_posts: number;
	/** Only posts with findings, but always the one a single-post check asked for. */
	posts: SiteCheckPost[];
}

export interface ExternalLinkCheckResult extends SiteCheckResult {
	checked_links: number;
}

/** What the dialog in the CMS checks. */
export type SiteCheckScopeChoice = 'all' | 'published' | 'post';

const FIELD_LABELS: Record<string, string> = {
	title: 'Titel',
	excerpt: 'Kurzbeschreibung',
	slug: 'Slug',
	old_slugs: 'Alte Adressen',
	topic: 'Thema',
	tags: 'Tags',
	folder: 'Ordner',
	author: 'Autor',
	license: 'Lizenz',
	reviewed_at: 'Prüfdatum',
	review_interval: 'Prüfintervall',
	related: 'Verwandte Inhalte',
	sources: 'Quellen',
	body_md: 'Text',
	short: 'Kurzdefinition',
	data_sources: 'Datenquellen',
	mitre_attack: 'MITRE-Techniken',
	severity: 'Schweregrad',
	maturity: 'Reifegrad',
	format: 'Format',
	rule_file: 'Regeldatei',
	tested_with: 'Getestet mit',
	download: 'Download',
	audience: 'Zielgruppe',
	steps: 'Schritte'
};

export const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;

const SUGGESTABLE_FIELDS = new Set(['excerpt', 'slug', 'topic', 'tags', 'related', 'sources']);

/** Whether „Vorschläge holen“ can propose a value for the field. */
export const isSuggestable = (field: string) => SUGGESTABLE_FIELDS.has(field);
