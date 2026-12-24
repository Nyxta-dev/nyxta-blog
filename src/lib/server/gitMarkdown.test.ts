import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { formatPostForGit } from './gitSync';
import {
	extractPushChanges,
	isManagedGitMarkdownPath,
	parseGitMarkdownFile,
	verifyGitHubWebhookSignature
} from './gitMarkdown';
import type { Folder, Post } from './db';

describe('gitMarkdown', () => {
	it('accepts only safe posts/ and drafts/ markdown paths', () => {
		expect(isManagedGitMarkdownPath('posts/crowdsec-waf.md')).toBe(true);
		expect(isManagedGitMarkdownPath('drafts/sicherheit/waf/test.md')).toBe(true);

		expect(isManagedGitMarkdownPath('.agents/skills/nyxta-blog-writing/SKILL.md')).toBe(false);
		expect(isManagedGitMarkdownPath('README.md')).toBe(false);
		expect(isManagedGitMarkdownPath('posts/../etc/passwd.md')).toBe(false);
		expect(isManagedGitMarkdownPath('drafts/.secret.md')).toBe(false);
		expect(isManagedGitMarkdownPath('/posts/root.md')).toBe(false);
		expect(isManagedGitMarkdownPath('posts/image.png')).toBe(false);
		expect(isManagedGitMarkdownPath('posts\\win.md')).toBe(false);
	});

	it('verifies GitHub HMAC-SHA256 webhook signatures in constant time', () => {
		const secret = 'super-secret-webhook-key';
		const body = JSON.stringify({ ref: 'refs/heads/main' });
		const validSig = `sha256=${crypto.createHmac('sha256', secret).update(body, 'utf8').digest('hex')}`;

		expect(verifyGitHubWebhookSignature(secret, body, validSig)).toBe(true);
		expect(verifyGitHubWebhookSignature(secret, `${body} `, validSig)).toBe(false);
		expect(verifyGitHubWebhookSignature('wrong-secret', body, validSig)).toBe(false);
		expect(verifyGitHubWebhookSignature(secret, body, 'sha1=deadbeef')).toBe(false);
		expect(verifyGitHubWebhookSignature(secret, body, null)).toBe(false);
	});

	it('round-trips a CMS-exported Markdown post without duplicating title or excerpt', () => {
		const folders: Folder[] = [
			{
				id: 1,
				name: 'Sicherheit',
				slug: 'sicherheit',
				parent_id: null,
				created_at: '2026-12-06T10:00:00.000Z',
				updated_at: '2026-12-06T10:00:00.000Z'
			},
			{
				id: 2,
				name: 'WAF',
				slug: 'waf',
				parent_id: 1,
				created_at: '2026-12-06T10:00:00.000Z',
				updated_at: '2026-12-06T10:00:00.000Z'
			}
		];
		const post: Post = {
			id: 1,
			issue_number: 1,
			slug: 'crowdsec-waf',
			title: 'Eigene WAF mit CrowdSec',
			type: 'beitrag',
			excerpt: 'Zweistufiger Schutz über Hetzner und WireGuard.',
			body_md: '## Einstieg\n\nErster Absatz.\n\n> Wichtiger Betriebshinweis.',
			topic: 'Netzwerk',
			tags: ['WAF', 'CrowdSec'],
			folder_id: 2,
			cover_image: '/uploads/diagram-01.png',
			cover_caption: 'Abb. 01 – Aufbau im Überblick.',
			author_name: 'Cedric Selkmann',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			related: ['siem'],
			sources: [
				'https://doc.crowdsec.net/',
				'BSI, IT-Grundschutz; Baustein "DER.1", 2023',
				'[Logs, "Metriken"; Traces – Elastic \\ Docs](https://elastic.co/a?x=1,2;y=(z)#teil)',
				'[Nur Titel](https://example.org/)'
			],
			ai_assist: 'keine',
			meta: {},
			published_at: '2026-12-06T12:00:00.000Z',
			created_at: '2026-12-06T12:00:00.000Z',
			updated_at: '2026-12-06T12:00:00.000Z'
		};

		const exported = formatPostForGit(post, folders, 'https://nyxta.dev');
		const parsed = parseGitMarkdownFile('posts/sicherheit/waf/crowdsec-waf.md', exported, {
			siteUrl: 'https://nyxta.dev'
		});

		expect(parsed.slug).toBe('crowdsec-waf');
		expect(parsed.title).toBe('Eigene WAF mit CrowdSec');
		expect(parsed.type).toBe('beitrag');
		expect(parsed.excerpt).toBe('Zweistufiger Schutz über Hetzner und WireGuard.');
		expect(parsed.body_md).toBe(post.body_md);
		expect(parsed.topic).toBe('Netzwerk');
		expect(parsed.tags).toEqual(['WAF', 'CrowdSec']);
		expect(parsed.status).toBe('published');
		expect(parsed.reviewed_at).toBe('2026-12-06');
		expect(parsed.review_interval).toBe('12m');
		expect(parsed.license).toBe('CC-BY-SA-4.0');
		expect(parsed.related).toEqual(['siem']);
		expect(parsed.sources).toEqual(post.sources);
		expect(parsed.ai_assist).toBe('keine');
		expect(parsed.cover_image).toBe('/uploads/diagram-01.png');
		expect(parsed.cover_caption).toBe('Abb. 01 – Aufbau im Überblick.');
		expect(parsed.author_name).toBe('Cedric Selkmann');
		expect(parsed.folderSegments).toEqual([
			{ slug: 'sicherheit', name: 'Sicherheit' },
			{ slug: 'waf', name: 'WAF' }
		]);
	});

	it('parses minimal hand-written Markdown without frontmatter and preserves real blockquotes', () => {
		const raw = [
			'# DNS-Split im eigenen Cluster',
			'',
			'> Hinweis: CoreDNS lädt Änderungen erst nach dem Reload.',
			'',
			'## Aufbau',
			'',
			'Klartext.'
		].join('\n');

		const parsed = parseGitMarkdownFile('drafts/netzwerk/dns-split.md', raw);
		expect(parsed.slug).toBe('dns-split');
		expect(parsed.title).toBe('DNS-Split im eigenen Cluster');
		expect(parsed.excerpt).toBe('');
		expect(parsed.status).toBe('draft');
		expect(parsed.topic).toBeUndefined();
		expect(parsed.folderSegments).toEqual([{ slug: 'netzwerk', name: 'Netzwerk' }]);
		expect(parsed.body_md).toContain('> Hinweis: CoreDNS lädt Änderungen erst nach dem Reload.');
		expect(parsed.body_md).not.toContain('# DNS-Split im eigenen Cluster');
	});

	it('sanitizes untrusted cover_image URLs and supports YAML block scalars', () => {
		const raw = [
			'---',
			'title: "Test mit Block-Excerpt"',
			'excerpt: >',
			'  Erste Zeile des',
			'  zusammengefassten Vorspanns.',
			'cover_image: "javascript:alert(1)"',
			'---',
			'',
			'## Inhalt',
			'',
			'Text.'
		].join('\n');

		const parsed = parseGitMarkdownFile('drafts/block-test.md', raw);
		expect(parsed.excerpt).toBe('Erste Zeile des zusammengefassten Vorspanns.');
		expect(parsed.hasCoverImageField).toBe(true);
		expect(parsed.cover_image).toBeNull();
	});

	it('ignores CMS-originated push commits to prevent sync loops', () => {
		const payload = {
			ref: 'refs/heads/main',
			repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
			commits: [
				{
					message: 'cms: posts/crowdsec-waf.md (cedric)',
					added: [],
					modified: ['posts/crowdsec-waf.md'],
					removed: []
				}
			]
		};

		const changes = extractPushChanges(payload, 'Nyxta-dev/nyxta-blog-content', 'main');
		expect(changes.matched).toBe(true);
		expect(changes.skippedCmsOnly).toBe(true);
		expect(changes.upsertPaths).toEqual([]);
	});

	it('extracts managed changes across commits and ignores unrelated paths and branches', () => {
		const wrongBranch = extractPushChanges(
			{
				ref: 'refs/heads/feature-x',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [{ message: 'feat: draft', added: ['drafts/neu.md'] }]
			},
			'Nyxta-dev/nyxta-blog-content',
			'main'
		);
		expect(wrongBranch.matched).toBe(false);

		const push = extractPushChanges(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'docs: update skill and add draft',
						added: ['.agents/skills/nyxta-blog-writing/SKILL.md', 'drafts/temp.md', 'posts/neu.md'],
						modified: [],
						removed: ['drafts/neu.md'],
						author: { name: 'Cedric', username: 'c3dn' }
					},
					{
						message: 'chore: remove temp draft',
						added: [],
						modified: [],
						removed: ['drafts/temp.md'],
						author: { name: 'Cedric', username: 'c3dn' }
					}
				]
			},
			'Nyxta-dev/nyxta-blog-content',
			'main'
		);

		expect(push.matched).toBe(true);
		expect(push.skippedCmsOnly).toBe(false);
		expect(push.upsertPaths).toEqual(['posts/neu.md']);
		expect(push.removedPaths.sort()).toEqual(['drafts/neu.md', 'drafts/temp.md']);
		expect(push.commitAuthorName).toBe('Cedric');
		expect(push.commitAuthorHandle).toBe('c3dn');
	});
});
