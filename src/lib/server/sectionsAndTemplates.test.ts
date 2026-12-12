import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createCmsTemplate,
	createPost,
	deleteCmsTemplate,
	getVisibleContentTypes,
	isSectionVisible,
	listCmsTemplates,
	listSectionSettings,
	resetDbInitForTests,
	setSectionVisibility,
	updateCmsTemplate
} from './db';
import { loadContentDetail, loadSectionOverview } from './contentPage';
import {
	extractPushChanges,
	formatSectionsConfigJson,
	formatTemplateForGit,
	isManagedGitTemplatePath,
	parseGitTemplateFile,
	parseSectionsConfigJson
} from './gitMarkdown';
import { rebuildAllFromGit, resetGitSyncStateForTests, type GitSyncConfig } from './gitSync';
import { buildSitemapXml } from './sitemap';
import { formatLlmsIndex } from './agentMarkdown';

describe('section visibility settings, CMS templates, and Git sync', () => {
	let tempDir = '';
	let tempStore = '';
	const prevDbUrl = process.env.DATABASE_URL;
	const prevLocalPath = process.env.LOCAL_DATA_PATH;
	const prevDisableSeed = process.env.DISABLE_SEED;

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-sec-tpl-test-'));
		tempStore = path.join(tempDir, 'store.json');
		delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = tempStore;
		process.env.DISABLE_SEED = 'true';
		resetDbInitForTests();
		resetGitSyncStateForTests();
	});

	afterEach(() => {
		if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
		else process.env.DATABASE_URL = prevDbUrl;
		if (prevLocalPath === undefined) delete process.env.LOCAL_DATA_PATH;
		else process.env.LOCAL_DATA_PATH = prevLocalPath;
		if (prevDisableSeed === undefined) delete process.env.DISABLE_SEED;
		else process.env.DISABLE_SEED = prevDisableSeed;
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('manages section visibility in DB, enforces 404 on public pages, and filters sitemap & llms.txt', async () => {
		const initial = await listSectionSettings();
		expect(initial.every((s) => s.visible)).toBe(true);

		await createPost({
			slug: 'uc-kerberoasting',
			title: 'Kerberoasting erkennen',
			type: 'use-case',
			excerpt: 'T1558.003 Erkennung',
			body_md: '## Ziel\nKerberoasting erkennen.',
			topic: 'Detection Engineering',
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-10',
			review_interval: '6m',
			license: 'CC-BY-SA-4.0',
			meta: {
				data_sources: ['Windows Security 4769'],
				mitre_attack: ['T1558.003'],
				severity: 'hoch',
				maturity: 'produktiv'
			}
		});

		await createPost({
			slug: 'soc-einstieg',
			title: 'Was ist ein SOC?',
			type: 'beitrag',
			excerpt: 'Grundlagen',
			body_md: 'Ein SOC überwacht Systeme.',
			topic: 'SOC',
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-10',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0'
		});

		// Hide use-case and regel sections
		await setSectionVisibility('use-case', false);
		await setSectionVisibility('regel', false);

		expect(await isSectionVisible('use-case')).toBe(false);
		expect(await isSectionVisible('beitrag')).toBe(true);
		const visible = await getVisibleContentTypes();
		expect(visible).not.toContain('use-case');
		expect(visible).not.toContain('regel');
		expect(visible).toContain('beitrag');

		// Public overview and detail throw 404 when hidden
		await expect(
			loadSectionOverview('use-case', new URL('https://nyxta.dev/use-cases'), {
				includeHidden: false
			})
		).rejects.toMatchObject({ status: 404 });

		await expect(
			loadContentDetail({
				slug: 'uc-kerberoasting',
				expectedType: 'use-case',
				includeDrafts: false,
				url: new URL('https://nyxta.dev/use-cases/uc-kerberoasting')
			})
		).rejects.toMatchObject({ status: 404 });

		// Authenticated editors can still preview hidden sections
		const editorOverview = await loadSectionOverview(
			'use-case',
			new URL('https://nyxta.dev/use-cases'),
			{ includeHidden: true }
		);
		expect(editorOverview.sectionHidden).toBe(true);
		expect(editorOverview.items).toHaveLength(1);

		const editorDetail = await loadContentDetail({
			slug: 'uc-kerberoasting',
			expectedType: 'use-case',
			includeDrafts: true,
			url: new URL('https://nyxta.dev/use-cases/uc-kerberoasting')
		});
		expect(editorDetail.sectionHidden).toBe(true);

		// Sitemap & llms.txt exclude hidden sections
		const xml = buildSitemapXml('https://nyxta.dev', [], visible);
		expect(xml).toContain('https://nyxta.dev/posts');
		expect(xml).not.toContain('https://nyxta.dev/use-cases');
		expect(xml).not.toContain('https://nyxta.dev/regeln');

		const llms = formatLlmsIndex([], 'https://nyxta.dev', { visibleTypes: visible });
		expect(llms).toContain('https://nyxta.dev/posts');
		expect(llms).not.toContain('https://nyxta.dev/use-cases');
	});

	it('seeds default Use Case and Rule templates and supports full CRUD', async () => {
		const seeded = await listCmsTemplates();
		expect(seeded.some((t) => t.type === 'use-case')).toBe(true);
		expect(seeded.some((t) => t.type === 'regel')).toBe(true);

		const created = await createCmsTemplate({
			name: 'Use Case (Netzwerk NTA)',
			description: 'Vorlage für Zeek/Suricata Use Cases',
			type: 'use-case',
			topic: 'Netzwerk',
			tags: ['nta', 'zeek'],
			review_interval: '6m',
			license: 'CC-BY-SA-4.0',
			meta: {
				severity: 'hoch',
				maturity: 'test',
				data_sources: ['Zeek conn.log'],
				mitre_attack: ['T1071']
			},
			body_md: '## Ziel\nNetzwerkanomalie erkennen.'
		});
		expect(created.slug).toBe('use-case-netzwerk-nta');
		expect(created.meta.severity).toBe('hoch');

		const updated = await updateCmsTemplate(created.id, {
			name: 'Use Case (NTA Spezial)',
			meta: { severity: 'kritisch', data_sources: ['Zeek dns.log'] }
		});
		expect(updated?.name).toBe('Use Case (NTA Spezial)');
		expect(updated?.meta.severity).toBe('kritisch');

		expect(await deleteCmsTemplate(created.id)).toBe(true);
		const afterDelete = await listCmsTemplates();
		expect(afterDelete.some((t) => t.id === created.id)).toBe(false);
	});

	it('round-trips sections.json and cms-templates/*.md and restores them during Git rebuild', async () => {
		const secJson = formatSectionsConfigJson({
			beitrag: true,
			glossar: true,
			'use-case': false,
			regel: false,
			vorlage: true,
			leitfaden: true
		});
		expect(parseSectionsConfigJson(secJson)).toEqual({
			beitrag: true,
			glossar: true,
			'use-case': false,
			regel: false,
			vorlage: true,
			leitfaden: true
		});

		const tplList = await listCmsTemplates();
		const ucTpl = tplList.find((t) => t.type === 'use-case')!;
		const tplMd = formatTemplateForGit(ucTpl);
		expect(isManagedGitTemplatePath(`cms-templates/${ucTpl.slug}.md`)).toBe(true);
		const parsedTpl = parseGitTemplateFile(`cms-templates/${ucTpl.slug}.md`, tplMd);
		expect(parsedTpl.name).toBe(ucTpl.name);
		expect(parsedTpl.type).toBe('use-case');
		expect(parsedTpl.meta.severity).toBe(ucTpl.meta.severity);

		const pushChanges = extractPushChanges(
			{
				ref: 'refs/heads/main',
				repository: { full_name: 'Nyxta-dev/nyxta-blog-content' },
				commits: [
					{
						message: 'Add custom rule template and hide use-cases',
						added: ['cms-templates/custom-sigma.md'],
						modified: ['sections.json'],
						removed: []
					}
				]
			},
			'Nyxta-dev/nyxta-blog-content',
			'main'
		);
		expect(pushChanges.sectionsChanged).toBe(true);
		expect(pushChanges.upsertTemplatePaths).toEqual(['cms-templates/custom-sigma.md']);

		// Full rebuild from mocked Git repo restores section visibility & custom templates
		const files = new Map<string, string>([
			['sections.json', secJson],
			[
				'cms-templates/custom-sigma.md',
				[
					'---',
					'name: "Custom Sigma"',
					'type: "regel"',
					'topic: "Detection Engineering"',
					'format: "Sigma"',
					'license: "Apache-2.0"',
					'---',
					'',
					'## Custom Regel'
				].join('\n')
			]
		]);

		const cfg: GitSyncConfig = {
			repo: 'Nyxta-dev/nyxta-blog-content',
			branch: 'main',
			token: 'test-token'
		};

		const mockFetch = (async (input: RequestInfo | URL) => {
			const url = String(input);
			if (url.includes('/git/trees/')) {
				return new Response(
					JSON.stringify({
						tree: [...files.keys()].map((p) => ({ path: p, type: 'blob' }))
					}),
					{ status: 200 }
				);
			}
			const marker = '/contents/';
			const idx = url.indexOf(marker);
			const filePath = decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
			const content = files.get(filePath);
			if (content === undefined) return new Response('{}', { status: 404 });
			return new Response(
				JSON.stringify({
					sha: 'sha-1',
					encoding: 'base64',
					content: Buffer.from(content, 'utf-8').toString('base64')
				}),
				{ status: 200 }
			);
		}) as typeof fetch;

		const rebuildRes = await rebuildAllFromGit({ config: cfg, fetchImpl: mockFetch });
		expect(rebuildRes.errors).toEqual([]);
		expect(await isSectionVisible('use-case')).toBe(false);
		expect(await isSectionVisible('beitrag')).toBe(true);
		const rebuiltTemplates = await listCmsTemplates();
		expect(rebuiltTemplates.some((t) => t.slug === 'custom-sigma' && t.meta.format === 'Sigma')).toBe(
			true
		);
	});
});
