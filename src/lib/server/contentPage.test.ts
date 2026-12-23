import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createFolder,
	createPost,
	resetDbInitForTests,
	saveRepoAsset,
	saveUpload,
	unlinkDrawingUpload
} from './db';
import { loadContentDetail, loadSectionOverview, serveMarkdownPost } from './contentPage';
import { formatLlmsFull } from './agentMarkdown';
import { buildFolderBreadcrumb } from '#lib/folders';
import { load as loadFront } from '../../routes/+page.server';
import { GET as getDownload } from '../../routes/downloads/[...path]/+server';
import { GET as getRule } from '../../routes/rules/[...path]/+server';

describe('contentPage, section routes, guides, licenses, downloads, and markdown endpoints (#4, #5, #6, #7, #9, #10, #11)', () => {
	let tempDir = '';
	const prevDbUrl = process.env.DATABASE_URL;
	const prevLocalPath = process.env.LOCAL_DATA_PATH;
	const prevDisableSeed = process.env.DISABLE_SEED;

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-contentpage-test-'));
		delete process.env.DATABASE_URL;
		process.env.LOCAL_DATA_PATH = path.join(tempDir, 'store.json');
		process.env.DISABLE_SEED = 'true';
		resetDbInitForTests();
	});

	afterEach(() => {
		if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
		else process.env.DATABASE_URL = prevDbUrl;
		if (prevLocalPath === undefined) delete process.env.LOCAL_DATA_PATH;
		else process.env.LOCAL_DATA_PATH = prevLocalPath;
		if (prevDisableSeed === undefined) delete process.env.DISABLE_SEED;
		else process.env.DISABLE_SEED = prevDisableSeed;
		resetDbInitForTests();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('frames only Draw covers, including unlinked snapshots and filtered front pages', async () => {
		const front = (query = '') => loadFront({
			url: new URL('https://nyxta.dev/' + query)
		} as Parameters<typeof loadFront>[0]);
		expect(await front()).toMatchObject({ lead: null });
		const data = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
		const snapshot = await saveUpload('diagram.svg', 'image/svg+xml', data, 'test', {
			draw_drawing_id: 'drawing-id',
			draw_drawing_name: 'Internal name'
		});
		const regular = await saveUpload('image.svg', 'image/svg+xml', data, 'test');
		const common = {
			title: 'Beispiel', body_md: 'Text', excerpt: 'Kurztext',
			author_name: 'Test', author_handle: 'test', status: 'published' as const
		};
		await createPost({ ...common, topic: 'SOC', slug: 'diagramm', cover_image: `/uploads/${snapshot}` });
		const initial = await front();
		expect(initial).toMatchObject({ lead: { slug: 'diagramm', coverIsDrawing: true } });
		expect(JSON.stringify(initial)).not.toContain('Internal name');

		await unlinkDrawingUpload(snapshot);
		await createPost({ ...common, topic: 'Netzwerk', slug: 'foto', cover_image: `/uploads/${regular}` });
		expect(await front()).toMatchObject({ lead: { slug: 'foto', coverIsDrawing: false } });
		expect(await front('?topic=SOC')).toMatchObject({ lead: { slug: 'diagramm', coverIsDrawing: true } });
	});

	it('loads section overviews with filters, empty states, license info, and redirects /posts/<slug> for non-beitrag items (#4, #9, #10)', async () => {
		const folder = await createFolder({ name: 'Vorlagen' });
		await createPost({
			slug: 'ir-checkliste',
			title: 'IR Checkliste',
			type: 'vorlage',
			excerpt: 'Checkliste für den Ernstfall.',
			body_md: 'Schrittweise Prüfung für Vorfälle.',
			topic: 'Incident Response',
			tags: ['IR', 'Checkliste'],
			folder_id: folder.id,
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			meta: {
				download: '/downloads/ir-checkliste.md',
				audience: 'SOC-Analysten'
			}
		});
		await createPost({
			slug: 'ir-checkliste-review',
			title: 'Noch in Prüfung',
			type: 'vorlage',
			excerpt: 'Nicht öffentlich',
			body_md: 'Intern',
			topic: 'Incident Response',
			folder_id: folder.id,
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'review',
			meta: { download: '/downloads/secret.md', audience: 'Intern' }
		});

		const vorlagen = await loadSectionOverview(
			'vorlage',
			new URL('https://nyxta.dev/vorlagen?topic=Incident+Response&folder=vorlagen&tag=IR')
		);
		expect(vorlagen.items).toHaveLength(1);
		expect(vorlagen.items[0].slug).toBe('ir-checkliste');
		expect(vorlagen.items[0].meta.download).toBe('/downloads/ir-checkliste.md');
		expect(vorlagen.items[0].meta.audience).toBe('SOC-Analysten');
		expect(vorlagen.items[0].licenseInfo.id).toBe('CC-BY-SA-4.0');
		expect(vorlagen.items[0].licenseInfo.url).toContain('creativecommons.org');

		// Empty section returns clean zero items and empty-state copy
		const emptyRules = await loadSectionOverview('regel', new URL('https://nyxta.dev/regeln'));
		expect(emptyRules.items).toEqual([]);
		expect(emptyRules.section.emptyHeadline).toBeTruthy();

		// Legacy /posts/<slug> redirects 301 to canonical /vorlagen/<slug>
		let thrown: unknown = null;
		try {
			await loadContentDetail({
				slug: 'ir-checkliste',
				expectedType: 'beitrag',
				includeDrafts: false,
				url: new URL('https://nyxta.dev/posts/ir-checkliste')
			});
		} catch (e) {
			thrown = e;
		}
		expect(thrown).toMatchObject({ status: 301, location: '/vorlagen/ir-checkliste' });

		// Review items are hidden publicly (404)
		let hiddenErr: unknown = null;
		try {
			await loadContentDetail({
				slug: 'ir-checkliste-review',
				expectedType: 'vorlage',
				includeDrafts: false,
				url: new URL('https://nyxta.dev/vorlagen/ir-checkliste-review')
			});
		} catch (e) {
			hiddenErr = e;
		}
		expect(hiddenErr).toMatchObject({ status: 404 });
	});

	it('resolves glossary auto-links, backlinks, compliance notice, overdue flag, and guided leitfaden steps (#5, #6, #7)', async () => {
		await createPost({
			slug: 'siem',
			title: 'SIEM',
			type: 'glossar',
			excerpt: '',
			body_md: 'Ein SIEM korreliert Sicherheitsereignisse.',
			topic: 'SOC',
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			meta: { short: 'Security Information and Event Management', en_term: 'SIEM' }
		});
		await createPost({
			slug: 'nis2-meldepflicht',
			title: 'NIS2 Meldepflichten im Überblick',
			type: 'beitrag',
			excerpt: 'Fristen und Prozesse für Meldungen.',
			body_md: 'Ein SIEM hilft bei der fristgerechten Erkennung. Ein weiteres SIEM wird nicht doppelt verlinkt.',
			topic: 'Compliance und Governance',
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2024-01-01',
			review_interval: '6m',
			license: 'CC-BY-SA-4.0',
			related: ['siem']
		});
		await createPost({
			slug: 'entwurf-schritt',
			title: 'Geheimer Schritt',
			type: 'beitrag',
			excerpt: 'Entwurf',
			body_md: 'Geheim',
			topic: 'SOC',
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'draft'
		});
		await createPost({
			slug: 'soc-einstieg',
			title: 'SOC Einstieg',
			type: 'leitfaden',
			excerpt: 'Geführter Aufbau eines SOC.',
			body_md: 'Übersicht über die wichtigsten Schritte.',
			topic: 'SOC',
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0',
			meta: {
				steps: ['siem', 'entwurf-schritt', 'unbekannt', 'nis2-meldepflicht'],
				estimated_time: '30 Min.'
			}
		});

		// Detail page for Compliance post: complianceNotice=true, reviewOverdue=true, glossary auto-linked once
		const complianceDetail = await loadContentDetail({
			slug: 'nis2-meldepflicht',
			expectedType: 'beitrag',
			includeDrafts: false,
			url: new URL('https://nyxta.dev/posts/nis2-meldepflicht')
		});
		expect(complianceDetail.complianceNotice).toBe(true);
		expect(complianceDetail.reviewOverdue).toBe(true);
		expect(complianceDetail.relatedPosts.map((r) => r.slug)).toEqual(['siem']);
		expect(complianceDetail.post.bodyHtml.match(/glossary-autolink/g)).toHaveLength(1);

		// Glossary target shows backlinks from both the related post and the leitfaden
		const siemDetail = await loadContentDetail({
			slug: 'siem',
			expectedType: 'glossar',
			includeDrafts: false,
			url: new URL('https://nyxta.dev/glossar/siem')
		});
		expect(siemDetail.backlinks.map((b) => b.slug).sort()).toEqual(['nis2-meldepflicht', 'soc-einstieg']);

		// Leitfaden step 2 skips draft and unknown slugs and wires prev/next/overview URLs
		const guideStep2 = await loadContentDetail({
			slug: 'soc-einstieg',
			expectedType: 'leitfaden',
			includeDrafts: false,
			url: new URL('https://nyxta.dev/leitfaden/soc-einstieg?schritt=2')
		});
		expect(guideStep2.guideSteps.map((s) => s.slug)).toEqual(['siem', 'nis2-meldepflicht']);
		expect(guideStep2.activeStep?.stepNumber).toBe(2);
		expect(guideStep2.activeStep?.totalSteps).toBe(2);
		expect(guideStep2.activeStep?.post.slug).toBe('nis2-meldepflicht');
		expect(guideStep2.activeStep?.prevUrl).toBe('/leitfaden/soc-einstieg?schritt=1');
		expect(guideStep2.activeStep?.nextUrl).toBeNull();
		expect(guideStep2.activeStep?.overviewUrl).toBe('/leitfaden/soc-einstieg');
	});

	it('serves synced /downloads and /rules assets with attachment headers and rejects path traversal (#10)', async () => {
		await saveRepoAsset(
			'downloads/ir-checkliste.md',
			'text/markdown; charset=utf-8',
			Buffer.from('# Checkliste\n- [ ] Isolieren\n', 'utf-8')
		);
		await saveRepoAsset(
			'rules/sigma/ps.yml',
			'application/yaml; charset=utf-8',
			Buffer.from('title: PowerShell Encoded\n', 'utf-8')
		);

		const dlRes = await getDownload({ params: { path: 'ir-checkliste.md' } } as never);
		expect(dlRes.status).toBe(200);
		expect(dlRes.headers.get('content-disposition')).toContain('attachment');
		expect(dlRes.headers.get('content-disposition')).toContain('ir-checkliste.md');
		expect(await dlRes.text()).toContain('# Checkliste');

		const ruleRes = await getRule({ params: { path: 'sigma/ps.yml' } } as never);
		expect(ruleRes.status).toBe(200);
		expect(ruleRes.headers.get('content-disposition')).toContain('ps.yml');
		expect(await ruleRes.text()).toContain('PowerShell Encoded');

		let traversalErr: unknown = null;
		try {
			await getDownload({ params: { path: '../secret.txt' } } as never);
		} catch (e) {
			traversalErr = e;
		}
		expect(traversalErr).toMatchObject({ status: 400 });

		let missingErr: unknown = null;
		try {
			await getRule({ params: { path: 'sigma/does-not-exist.yml' } } as never);
		} catch (e) {
			missingErr = e;
		}
		expect(missingErr).toMatchObject({ status: 404 });
	});

	it('includes folder and full type-specific frontmatter in Markdown endpoints and llms-full (#11)', async () => {
		const folder = await createFolder({ name: 'Detection' });
		const rule = await createPost({
			slug: 'sigma-ps-encoded',
			title: 'Encoded PowerShell',
			type: 'regel',
			excerpt: 'Erkennt Base64 PowerShell.',
			body_md: '```yaml\ntitle: test\n```',
			topic: 'Detection Engineering',
			folder_id: folder.id,
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '6m',
			license: 'Apache-2.0',
			meta: {
				format: 'Sigma',
				rule_file: '/rules/sigma/ps.yml',
				tested_with: ['Elastic 8.15'],
				mitre_attack: ['T1059.001']
			}
		});

		const mdRes = await serveMarkdownPost('sigma-ps-encoded', false);
		expect(mdRes.status).toBe(200);
		expect(mdRes.headers.get('content-type')).toContain('text/markdown');
		const md = await mdRes.text();
		expect(md).toContain('type: "regel"');
		expect(md).toContain('folder: "Detection"');
		expect(md).toContain('license: "Apache-2.0"');
		expect(md).toContain('rule_file: "/rules/sigma/ps.yml"');

		const full = formatLlmsFull([rule], 'https://nyxta.dev', (fid) =>
			buildFolderBreadcrumb(fid, [folder]) || null
		);
		expect(full).toContain('folder: "Detection"');
		expect(full).toContain('type: "regel"');
	});
});
