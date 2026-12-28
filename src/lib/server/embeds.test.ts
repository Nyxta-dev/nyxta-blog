import { describe, expect, it } from 'vitest';
import type { Post } from './db';
import {
	expandEmbedsInMarkdown,
	extractEmbedRefs,
	extractLeadingCodeBlock,
	parseEmbedDirective,
	resolveEmbedTarget
} from './embeds';
import { renderMarkdownWithHeadings, sanitizeRenderedHtml } from './markdown';
import { findBacklinks } from './linking';
import { formatPostAsMarkdown } from './agentMarkdown';

function makePost(overrides: Partial<Post> & Pick<Post, 'slug' | 'title' | 'type'>): Post {
	return {
		id: 1,
		excerpt: '',
		body_md: '',
		topic: 'Detection Engineering',
		tags: [],
		status: 'published',
		issue_number: null,
		folder_id: 1,
		author_handle: 'cedric',
		author_name: 'Cedric',
		cover_image: null,
		cover_caption: null,
		published_at: '2026-12-28T10:00:00.000Z',
		created_at: '2026-12-28T10:00:00.000Z',
		updated_at: '2026-12-28T10:00:00.000Z',
		reviewed_at: '2026-12-28',
		review_interval: '6m',
		license: overrides.type === 'regel' ? 'Apache-2.0' : 'CC-BY-SA-4.0',
		related: [],
		sources: [],
		ai_assist: null,
		meta: {},
		old_slugs: [],
		draft_revision: null,
		...overrides
	};
}

const sampleUseCase = makePost({
	id: 10,
	slug: 'uc-siem-001-index-loeschung',
	title: 'UC-SIEM-001: Unautorisierte Index-Löschung in Elasticsearch',
	type: 'use-case',
	excerpt: 'Erkennt Löschvorgänge auf geschützten Sicherheitsindizes.',
	body_md: '## Ziel\n\nLöschungen auf `logs-*` innerhalb von 5 Minuten melden.\n\n## Reaktion\n\nChange-Ticket prüfen.',
	meta: {
		severity: 'hoch',
		maturity: 'getestet',
		data_sources: ['Elasticsearch Audit-Log'],
		mitre_attack: ['T1070', 'T1485'],
		false_positives: ['Automatische ILM-Bereinigung']
	},
	old_slugs: ['alter-uc-slug']
});

const sampleRule = makePost({
	id: 11,
	slug: 'uc-siem-001-es-index-delete',
	title: 'UC-SIEM-001 Elasticsearch Sicherheitsindex gelöscht',
	type: 'regel',
	excerpt: 'Kibana-Detection-Rule (Query) für Index- und Data-Stream-Löschungen.',
	body_md:
		'## Überblick\n\nPrüft `indices:admin/delete`.\n\n```json:rules/uc-siem-001-index-delete.json\n{"rule_id":"uc-siem-001-es-index-delete"}\n```\n\n## Tuning\n\nNur `_system` ausnehmen.',
	meta: {
		format: 'Elastic Detection Rule (KQL)',
		rule_file: 'https://github.com/Nyxta-dev/nyxta-use-case-lab/blob/main/rules/uc-siem-001-index-delete.json',
		tested_with: ['Elastic 9.6.0'],
		mitre_attack: ['T1070', 'T1485']
	}
});

const draftUseCase = makePost({
	id: 12,
	slug: 'geheimer-entwurf',
	title: 'Unveröffentlichter Entwurf',
	type: 'use-case',
	status: 'draft',
	excerpt: 'Darf öffentlich nicht auftauchen.',
	body_md: 'Geheimer Text.'
});

describe('use-case and regel embeds', () => {
	it('parses singular, plural, and leading-slash embed directives while rejecting invalid syntax', () => {
		expect(parseEmbedDirective('::embed[use-case/uc-siem-001]')).toEqual({
			type: 'use-case',
			slug: 'uc-siem-001',
			raw: '::embed[use-case/uc-siem-001]'
		});
		expect(parseEmbedDirective('::embed[/use-cases/uc-siem-001]')).toMatchObject({
			type: 'use-case',
			slug: 'uc-siem-001'
		});
		expect(parseEmbedDirective('::embed[regeln/sigma-login]')).toMatchObject({
			type: 'regel',
			slug: 'sigma-login'
		});
		expect(parseEmbedDirective('::embed[beitrag/foo]')).toBeNull();
		expect(parseEmbedDirective('Text ::embed[use-case/uc-siem-001]')).toBeNull();
	});

	it('ignores embed directives inside fenced code blocks', () => {
		const md = [
			'```markdown',
			'::embed[use-case/uc-siem-001-index-loeschung]',
			'```',
			'',
			'::embed[regel/uc-siem-001-es-index-delete]'
		].join('\n');
		const refs = extractEmbedRefs(md);
		expect(refs).toHaveLength(1);
		expect(refs[0]).toMatchObject({ type: 'regel', slug: 'uc-siem-001-es-index-delete' });
	});

	it('extracts the first fenced code block from a rule body without losing surrounding prose', () => {
		const { codeBlockMarkdown, restMarkdown } = extractLeadingCodeBlock(sampleRule.body_md);
		expect(codeBlockMarkdown).toContain('"rule_id":"uc-siem-001-es-index-delete"');
		expect(restMarkdown).toContain('## Überblick');
		expect(restMarkdown).toContain('## Tuning');
		expect(restMarkdown).not.toContain('```json');
	});

	it('renders embedded use-case and regel cards without polluting host TOC headings', () => {
		const md = [
			'## Praxis-Szenario',
			'',
			'::embed[use-case/uc-siem-001-index-loeschung]',
			'',
			'::embed[regel/uc-siem-001-es-index-delete]'
		].join('\n');

		const { html, headings } = renderMarkdownWithHeadings(md, {
			embedTargets: [sampleUseCase, sampleRule, draftUseCase],
			allowDraftEmbeds: false,
			currentSlug: 'use-cases-elastic-umsetzen'
		});

		expect(headings).toEqual([{ id: 'praxis-szenario', text: 'Praxis-Szenario', depth: 2 }]);
		expect(html).toContain('class="embed-card embed-card--use-case"');
		expect(html).toContain('href="/use-cases/uc-siem-001-index-loeschung"');
		expect(html).toContain('Vollständigen Steckbrief einblenden');
		expect(html).toContain('class="embed-card-heading">Ziel</h4>');
		expect(html).toContain('class="embed-card embed-card--regel"');
		expect(html).toContain('href="/regeln/uc-siem-001-es-index-delete"');
		expect(html).toContain('data-copy-code');
		expect(html).toContain('Details &amp; Hinweise einblenden');
		expect(html).toContain('T1070');
	});

	it('never exposes unpublished targets on public pages, while showing them in CMS preview', () => {
		const md = '::embed[use-case/geheimer-entwurf]\n\n::embed[regel/nicht-vorhanden]';

		const publicRes = renderMarkdownWithHeadings(md, {
			embedTargets: [draftUseCase],
			allowDraftEmbeds: false
		});
		expect(publicRes.html).not.toContain('Geheimer Text');
		expect(publicRes.html).not.toContain('Unveröffentlichter Entwurf');
		expect(publicRes.html).not.toContain('nicht-vorhanden');

		const previewRes = renderMarkdownWithHeadings(md, {
			embedTargets: [draftUseCase],
			allowDraftEmbeds: true
		});
		expect(previewRes.html).toContain('Unveröffentlichter Entwurf');
		expect(previewRes.html).toContain('Entwurf');
		expect(previewRes.html).toContain('embed-card--missing');
	});

	it('prevents self-embedding and nested recursive embedding, and resolves old_slugs', () => {
		const recursiveUseCase = makePost({
			id: 13,
			slug: 'uc-rekursiv',
			title: 'Rekursiv',
			type: 'use-case',
			body_md: '::embed[use-case/uc-siem-001-index-loeschung]'
		});

		expect(
			resolveEmbedTarget(
				{ type: 'use-case', slug: 'alter-uc-slug', raw: '::embed[use-case/alter-uc-slug]' },
				[sampleUseCase]
			)?.slug
		).toBe('uc-siem-001-index-loeschung');

		expect(
			resolveEmbedTarget(
				{ type: 'use-case', slug: 'uc-rekursiv', raw: '::embed[use-case/uc-rekursiv]' },
				[recursiveUseCase],
				{ currentSlug: 'uc-rekursiv' }
			)
		).toBeNull();

		const { html } = renderMarkdownWithHeadings('::embed[use-case/uc-rekursiv]', {
			embedTargets: [recursiveUseCase, sampleUseCase]
		});
		// Outer embed renders, nested embed inside body stays plain text (depth guard)
		expect(html).toContain('embed-card--use-case');
		expect(html).not.toContain('Erkennt Löschvorgänge auf geschützten Sicherheitsindizes');
	});

	it('tracks embed references in findBacklinks and expands embeds only in public Markdown exports', () => {
		const article = makePost({
			id: 20,
			slug: 'use-cases-elastic-umsetzen',
			title: 'Use Cases im SOC mit Elastic umsetzen',
			type: 'beitrag',
			body_md: 'Text\n\n::embed[use-case/uc-siem-001-index-loeschung]\n\n::embed[regel/uc-siem-001-es-index-delete]'
		});

		const ucBacklinks = findBacklinks(sampleUseCase, [article, sampleUseCase, sampleRule]);
		expect(ucBacklinks.map((b) => b.slug)).toEqual(['use-cases-elastic-umsetzen']);

		const ruleBacklinks = findBacklinks(sampleRule, [article, sampleUseCase, sampleRule]);
		expect(ruleBacklinks.map((b) => b.slug)).toEqual(['use-cases-elastic-umsetzen']);

		// Without embedTargets (Git sync): keeps raw directive intact
		const gitMd = formatPostAsMarkdown(article, 'https://nyxta.dev');
		expect(gitMd).toContain('::embed[use-case/uc-siem-001-index-loeschung]');

		// With embedTargets (public .md / llms-full): expands to Markdown reference with .md URL
		const publicMd = formatPostAsMarkdown(article, 'https://nyxta.dev', {
			embedTargets: [sampleUseCase, sampleRule]
		});
		expect(publicMd).toContain(
			'[UC-SIEM-001: Unautorisierte Index-Löschung in Elasticsearch](https://nyxta.dev/use-cases/uc-siem-001-index-loeschung.md)'
		);
		expect(publicMd).toContain(
			'[UC-SIEM-001 Elasticsearch Sicherheitsindex gelöscht](https://nyxta.dev/regeln/uc-siem-001-es-index-delete.md)'
		);
		expect(publicMd).not.toContain('::embed[');

		// Preserves directives inside code fences when expanding
		const withFence = expandEmbedsInMarkdown(
			'```md\n::embed[use-case/uc-siem-001-index-loeschung]\n```',
			[sampleUseCase],
			'https://nyxta.dev'
		);
		expect(withFence).toContain('::embed[use-case/uc-siem-001-index-loeschung]');
	});

	it('agrees across HTML rendering, extractEmbedRefs, and Markdown export on non-standalone and indented directives', () => {
		const attachedMd = 'Vorherige Zeile ohne Leerzeile\n::embed[use-case/uc-siem-001-index-loeschung]';
		const indentedMd = '    ::embed[use-case/uc-siem-001-index-loeschung]';

		expect(extractEmbedRefs(attachedMd)).toEqual([]);
		expect(extractEmbedRefs(indentedMd)).toEqual([]);

		expect(
			renderMarkdownWithHeadings(attachedMd, { embedTargets: [sampleUseCase] }).html
		).not.toContain('embed-card');
		expect(
			renderMarkdownWithHeadings(indentedMd, { embedTargets: [sampleUseCase] }).html
		).not.toContain('embed-card');

		expect(
			expandEmbedsInMarkdown(attachedMd, [sampleUseCase], 'https://nyxta.dev')
		).toBe(attachedMd);
		expect(
			expandEmbedsInMarkdown(indentedMd, [sampleUseCase], 'https://nyxta.dev')
		).toBe(indentedMd);
	});

	it('keeps embed card structure and aria attributes through sanitizeRenderedHtml and blocks unsafe rule_file schemes', () => {
		const unsafeRule = makePost({
			id: 14,
			slug: 'unsafe-rule-file',
			title: 'Unsichere Regeldatei',
			type: 'regel',
			body_md: '```json\n{"ok":true}\n```\n\n## Hinweis\n\nNur Text.',
			meta: {
				format: 'KQL',
				rule_file: 'javascript:alert(1)'
			}
		});

		const { html } = renderMarkdownWithHeadings('::embed[regel/unsafe-rule-file]', {
			embedTargets: [unsafeRule]
		});
		const resanitized = sanitizeRenderedHtml(html);

		expect(resanitized).toContain('<aside class="embed-card embed-card--regel" aria-label="Regel: Unsichere Regeldatei">');
		expect(resanitized).toContain('<dl class="embed-card-meta">');
		expect(resanitized).toContain('<dt>Regeldatei</dt><dd>javascript:alert(1)</dd>');
		expect(resanitized).not.toContain('href="javascript:');
		expect(resanitized).toContain('<details class="embed-card-details">');
		expect(resanitized).toContain('<summary class="embed-card-summary">Details &amp; Hinweise einblenden</summary>');
		expect(resanitized).toContain('<h4 class="embed-card-heading">Hinweis</h4>');
	});
});
