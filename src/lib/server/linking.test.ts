import { describe, expect, it } from 'vitest';
import type { Post } from './db';
import { renderMarkdown, sanitizeRenderedHtml } from './markdown';
import {
	autoLinkGlossaryHtml,
	collectLinkWarnings,
	findBacklinks,
	resolveGuideSteps,
	resolveRelatedPosts
} from './linking';

function makePost(overrides: Partial<Post>): Post {
	return {
		id: 1,
		issue_number: 1,
		slug: 'post-a',
		title: 'Post A',
		type: 'beitrag',
		excerpt: 'Kurzfassung',
		body_md: 'Text',
		topic: 'SOC',
		tags: [],
		folder_id: null,
		cover_image: null,
		cover_caption: null,
		author_name: 'Cedric',
		author_handle: 'c3dn',
		status: 'published',
		reviewed_at: '2026-12-06',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		related: [],
		sources: [],
		ai_assist: null,
		meta: {},
		published_at: '2026-12-06T12:00:00.000Z',
		created_at: '2026-12-06T12:00:00.000Z',
		updated_at: '2026-12-06T12:00:00.000Z',
		...overrides
	};
}

describe('linking, backlinks, guide steps, and glossary auto-links (#5, #6)', () => {
	it('resolves related links and backlinks exclusively for published items', () => {
		const target = makePost({ id: 1, slug: 'siem-grundlagen', title: 'SIEM Grundlagen', type: 'glossar', meta: { short: 'Kurz' } });
		const source = makePost({ id: 2, slug: 'soc-aufbau', title: 'SOC Aufbau', related: ['siem-grundlagen', 'geheimer-entwurf', 'unbekannt'] });
		const draft = makePost({ id: 3, slug: 'geheimer-entwurf', title: 'Entwurf', status: 'draft', related: ['siem-grundlagen'] });
		const all = [target, source, draft];

		const related = resolveRelatedPosts(source, all);
		expect(related.map((r) => r.slug)).toEqual(['siem-grundlagen']);
		expect(related[0].url).toBe('/glossar/siem-grundlagen');

		const backlinks = findBacklinks({ slug: 'siem-grundlagen' }, all);
		expect(backlinks.map((b) => b.slug)).toEqual(['soc-aufbau']);
		expect(backlinks.map((b) => b.slug)).not.toContain('geheimer-entwurf');
	});

	it('auto-links glossary terms (title, aliases, en_term) at most once, skipping headings, code, links, drafts, and self', () => {
		const glossary: Post[] = [
			makePost({
				id: 10,
				slug: 'siem',
				title: 'SIEM',
				type: 'glossar',
				status: 'published',
				meta: {
					short: 'Security Information and Event Management',
					aliases: ['Log-Management-System'],
					en_term: 'Event Correlation'
				}
			}),
			makePost({
				id: 11,
				slug: 'draft-term',
				title: 'Geheimbegriff',
				type: 'glossar',
				status: 'draft',
				meta: { short: 'Darf nicht erscheinen' }
			})
		];

		const html = [
			'<h2 id="siem">SIEM im Überblick</h2>',
			'<p>Im Code <code>SIEM</code> und im <a href="/extern">SIEM Link</a> nicht verlinken.</p>',
			'<p>Ein modernes SIEM korreliert Ereignisse. Danach erwähnen wir SIEM und Event Correlation erneut. Geheimbegriff bleibt unverlinkt.</p>'
		].join('\n');

		const out = autoLinkGlossaryHtml(html, glossary, 'soc-artikel');

		// Heading, code, and existing <a> remain untouched
		expect(out).toContain('<h2 id="siem">SIEM im Überblick</h2>');
		expect(out).toContain('<code>SIEM</code>');
		expect(out).toContain('<a href="/extern">SIEM Link</a>');

		// Linked exactly once in prose
		const matches = out.match(/class="glossary-autolink"/g) ?? [];
		expect(matches).toHaveLength(1);
		expect(out).toContain('href="/glossar/siem" class="glossary-autolink"');
		expect(out).not.toContain('/glossar/draft-term');

		// Never self-links on the glossary entry's own page
		const selfOut = autoLinkGlossaryHtml('<p>Ein SIEM sammelt Logs.</p>', glossary, 'siem');
		expect(selfOut).not.toContain('glossary-autolink');

		// Matches en_term and alias when title is absent
		const aliasOut = autoLinkGlossaryHtml('<p>Gute Event Correlation spart Zeit.</p>', glossary, 'other');
		expect(aliasOut).toContain('href="/glossar/siem" class="glossary-autolink"');
	});

	it('carries term, English name, and definition as escaped text that survives sanitizing (#41)', () => {
		const link = (overrides: Partial<Post>) =>
			sanitizeRenderedHtml(
				autoLinkGlossaryHtml(renderMarkdown('Ein SIEM sammelt Logs.'), [
					makePost({ slug: 'siem', title: 'SIEM', type: 'glossar', excerpt: '', ...overrides })
				])
			);

		const out = link({
			meta: {
				short: 'Sammelt "Logs" & <img src=x onerror=alert(1)> > alles\'',
				en_term: 'Security <b>Information</b>'
			}
		});
		expect(out).toContain('data-glossary-term="SIEM"');
		expect(out).toContain('data-glossary-en="Security &lt;b&gt;Information&lt;/b&gt;"');
		expect(out).toMatch(
			/data-glossary-short="Sammelt &quot;Logs&quot; &amp; &lt;img src=x onerror=alert\(1\)&gt; &gt; alles'"/
		);
		expect(out).not.toContain('<img');
		expect(out).not.toContain('<b>');
		expect(out).not.toContain('title=');
		expect(out).toMatch(/">SIEM<\/a> sammelt Logs\.<\/p>\s*$/);

		const plain = link({ meta: { short: 'Kurz', en_term: 'siem' } });
		expect(plain).toContain('data-glossary-short="Kurz"');
		expect(plain).not.toContain('data-glossary-en');
		expect(link({ status: 'review', meta: { short: 'Kurz' } })).toBe('<p>Ein SIEM sammelt Logs.</p>\n');
	});

	it('resolves ordered published guide steps and reports warnings for unknown or unpublished slugs', () => {
		const step1 = makePost({ id: 1, slug: 'schritt-eins', title: 'Schritt 1' });
		const step2 = makePost({ id: 2, slug: 'schritt-zwei', title: 'Schritt 2', status: 'draft' });
		const step3 = makePost({ id: 3, slug: 'schritt-drei', title: 'Schritt 3' });
		const guide = makePost({
			id: 4,
			slug: 'soc-leitfaden',
			title: 'SOC Leitfaden',
			type: 'leitfaden',
			related: ['fehlt-rel'],
			meta: { steps: ['schritt-eins', 'schritt-zwei', 'schritt-fehlt', 'schritt-drei'] }
		});

		const resolved = resolveGuideSteps(guide, [step1, step2, step3, guide]);
		expect(resolved.map((s) => s.slug)).toEqual(['schritt-eins', 'schritt-drei']);

		const warnings = collectLinkWarnings([
			{ path: 'posts/soc-leitfaden.md', slug: guide.slug, type: guide.type, status: guide.status, related: guide.related, meta: guide.meta },
			{ path: 'posts/schritt-eins.md', slug: step1.slug, type: step1.type, status: step1.status, related: [], meta: {} },
			{ path: 'drafts/schritt-zwei.md', slug: step2.slug, type: step2.type, status: step2.status, related: [], meta: {} },
			{ path: 'posts/schritt-drei.md', slug: step3.slug, type: step3.type, status: step3.status, related: [], meta: {} }
		]);
		expect(warnings.some((w) => w.includes('fehlt-rel'))).toBe(true);
		expect(warnings.some((w) => w.includes('schritt-fehlt'))).toBe(true);
		expect(warnings.some((w) => w.includes('schritt-zwei') && w.includes('nicht veröffentlicht'))).toBe(true);
	});
});
