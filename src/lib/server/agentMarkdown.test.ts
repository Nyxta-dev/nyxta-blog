import { describe, expect, it } from 'vitest';
import { formatLlmsIndex, formatPostAsMarkdown, prefersMarkdown } from './agentMarkdown';
import type { Post } from './db';

const samplePost: Post = {
	id: 1,
	issue_number: 1,
	slug: 'crowdsec-waf-hetzner-proxy-wireguard',
	title: 'Eigene WAF mit CrowdSec hinter einem Hetzner-Proxy und WireGuard',
	excerpt: 'Hetzner-VPS, WireGuard und CrowdSec als zweistufige WAF.',
	body_md: '## Aufbau\n\nHallo Welt.',
	topic: 'Sicherheit',
	tags: ['WAF', 'CrowdSec'],
	folder_id: null,
	cover_image: null,
	cover_caption: null,
	author_name: 'Cedric Selkmann',
	author_handle: 'c3dn',
	status: 'published',
	published_at: '2026-12-06T12:00:00.000Z',
	created_at: '2026-12-06T12:00:00.000Z',
	updated_at: '2026-12-06T12:00:00.000Z'
};

describe('agent Markdown exports and content negotiation', () => {
	it('prefers Markdown only when text/markdown is explicitly requested at >= HTML quality', () => {
		expect(prefersMarkdown('text/markdown')).toBe(true);
		expect(prefersMarkdown('text/markdown, text/html;q=0.8')).toBe(true);
		expect(prefersMarkdown('text/html,application/xhtml+xml,*/*;q=0.8')).toBe(false);
		expect(prefersMarkdown('text/html, text/markdown;q=0.5')).toBe(false);
		expect(prefersMarkdown(null)).toBe(false);
	});

	it('renders YAML frontmatter and clean Markdown body for an article', () => {
		const md = formatPostAsMarkdown(samplePost, 'https://nyxta.dev');
		expect(md).toContain('title: "Eigene WAF mit CrowdSec hinter einem Hetzner-Proxy und WireGuard"');
		expect(md).toContain('markdown_url: "https://nyxta.dev/posts/crowdsec-waf-hetzner-proxy-wireguard.md"');
		expect(md).toContain('## Aufbau');
	});

	it('renders /llms.txt index with direct .md article links', () => {
		const index = formatLlmsIndex([samplePost], 'https://nyxta.dev');
		expect(index).toContain('https://nyxta.dev/llms-full.txt');
		expect(index).toContain('https://nyxta.dev/posts/crowdsec-waf-hetzner-proxy-wireguard.md');
	});
});
