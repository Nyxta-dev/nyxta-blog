import { describe, expect, it } from 'vitest';
import {
	formatLlmsFull,
	formatLlmsIndex,
	formatPostAsMarkdown,
	prefersMarkdown
} from './agentMarkdown';
import type { Post } from './db';

function makePost(overrides: Partial<Post> = {}): Post {
	return {
		id: 1,
		issue_number: 1,
		slug: 'crowdsec-waf-hetzner-proxy-wireguard',
		title: 'Eigene WAF mit CrowdSec hinter einem Hetzner-Proxy und WireGuard',
		type: 'beitrag',
		excerpt: 'Hetzner-VPS, WireGuard und CrowdSec als zweistufige WAF.',
		body_md: '## Aufbau\n\nHallo Welt.',
		topic: 'Netzwerk',
		tags: ['WAF', 'CrowdSec'],
		folder_id: null,
		cover_image: null,
		cover_caption: null,
		author_name: 'Cedric Selkmann',
		author_handle: 'c3dn',
		status: 'published',
		reviewed_at: '2026-12-06',
		review_interval: '12m',
		license: 'CC-BY-SA-4.0',
		related: ['siem'],
		sources: ['https://doc.crowdsec.net/'],
		ai_assist: 'keine',
		meta: {},
		published_at: '2026-12-06T12:00:00.000Z',
		created_at: '2026-12-06T12:00:00.000Z',
		updated_at: '2026-12-06T12:00:00.000Z',
		...overrides
	};
}

describe('agent Markdown exports and content negotiation', () => {
	it('prefers Markdown only when text/markdown is explicitly requested at >= HTML quality', () => {
		expect(prefersMarkdown('text/markdown')).toBe(true);
		expect(prefersMarkdown('text/html, text/markdown')).toBe(true);
		expect(prefersMarkdown('text/markdown;q=0')).toBe(false);
		expect(prefersMarkdown('text/markdown, text/html;q=0.8')).toBe(true);
		expect(prefersMarkdown('text/html,application/xhtml+xml,*/*;q=0.8')).toBe(false);
		expect(prefersMarkdown('text/html, text/markdown;q=0.5')).toBe(false);
		expect(prefersMarkdown(null)).toBe(false);
	});

	it('renders full YAML frontmatter including type, review metadata, license, and type-specific fields', () => {
		const rulePost = makePost({
			id: 2,
			slug: 'sigma-powershell-encoded',
			title: 'Encoded PowerShell Command',
			type: 'regel',
			topic: 'Detection Engineering',
			license: 'Apache-2.0',
			meta: {
				format: 'Sigma',
				rule_file: '/rules/sigma/ps-encoded.yml',
				tested_with: ['Elastic 8.15'],
				mitre_attack: ['T1059.001']
			}
		});

		const md = formatPostAsMarkdown(rulePost, 'https://nyxta.dev');
		expect(md).toContain('type: "regel"');
		expect(md).toContain('reviewed_at: "2026-12-06"');
		expect(md).toContain('review_interval: "12m"');
		expect(md).toContain('license: "Apache-2.0"');
		expect(md).toContain('format: "Sigma"');
		expect(md).toContain('rule_file: "/rules/sigma/ps-encoded.yml"');
		expect(md).toContain('mitre_attack: ["T1059.001"]');
		expect(md).toContain('markdown_url: "https://nyxta.dev/regeln/sigma-powershell-encoded.md"');
	});

	it('lists only visible sections in the introduction, links and grouped results', () => {
		const posts = [makePost(), makePost({ type: 'regel', title: 'Ausgeblendet', slug: 'privat' })];
		const md = formatLlmsIndex(posts, undefined, { visibleTypes: ['beitrag'] });
		expect(md.split('\n')[2]).toContain('Beiträge');
		expect(md).not.toMatch(/Regeln|Glossar|Vorlagen|Leitfäden|Use Cases|Ausgeblendet/);
		expect(formatLlmsIndex(posts, undefined, { visibleTypes: [] })).not.toContain('/posts/');
		expect(formatLlmsIndex(posts, undefined, { visibleTypes: ['beitrag'], sectionType: 'regel' }))
			.not.toMatch(/Regeln|Ausgeblendet|\/regeln\//);
	});

	it('groups /llms.txt by content type, includes license per entry, and excludes draft and review items', () => {
		const posts: Post[] = [
			makePost(),
			makePost({
				id: 2,
				slug: 'siem',
				title: 'SIEM',
				type: 'glossar',
				topic: 'SOC',
				excerpt: '',
				meta: { short: 'Security Information and Event Management' }
			}),
			makePost({
				id: 3,
				slug: 'sigma-ps',
				title: 'PowerShell Sigma Regel',
				type: 'regel',
				topic: 'Detection Engineering',
				license: 'Apache-2.0',
				meta: { format: 'Sigma', rule_file: '/rules/ps.yml', tested_with: ['Elastic'] }
			}),
			makePost({
				id: 4,
				slug: 'geheimer-entwurf',
				title: 'Geheimer Entwurf',
				status: 'draft'
			}),
			makePost({
				id: 5,
				slug: 'in-pruefung',
				title: 'Noch in Prüfung',
				status: 'review'
			})
		];

		const index = formatLlmsIndex(posts, 'https://nyxta.dev');
		expect(index).toContain('## Beiträge');
		expect(index).toContain('[Tabletop-Übung fürs SOC](https://nyxta.dev/tabletop-uebung)');
		expect(formatLlmsIndex(posts, 'https://nyxta.dev', { sectionType: 'beitrag' })).not.toContain('tabletop-uebung');
		expect(index).toContain('## Glossar');
		expect(index).toContain('## Regeln');
		expect(index).toContain('https://nyxta.dev/posts/crowdsec-waf-hetzner-proxy-wireguard.md');
		expect(index).toContain('https://nyxta.dev/glossar/siem.md');
		expect(index).toContain('https://nyxta.dev/regeln/sigma-ps.md');
		expect(index).toContain('Lizenz: CC-BY-SA-4.0');
		expect(index).toContain('Lizenz: Apache-2.0');
		expect(index).not.toContain('geheimer-entwurf');
		expect(index).not.toContain('in-pruefung');

		const full = formatLlmsFull(posts, 'https://nyxta.dev');
		expect(full).toContain('Inhalte: 3');
		expect(full).toContain('type: "glossar"');
		expect(full).toContain('type: "regel"');
		expect(full).not.toContain('geheimer-entwurf');
		expect(full).not.toContain('in-pruefung');
	});
});
