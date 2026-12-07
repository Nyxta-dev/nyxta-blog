import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
	createFolder,
	createPost,
	createTopic,
	deleteTopic,
	exportUploadsBackup,
	getRepoAsset,
	getUpload,
	listAllPosts,
	listConfiguredTopics,
	listPublishedPosts,
	reorderTopics,
	resetDbInitForTests,
	restoreUploadsBackup,
	saveUpload,
	updateTopic
} from './db';
import { rebuildAllFromGit, resetGitSyncStateForTests, type GitSyncConfig } from './gitSync';
import { DEFAULT_TOPICS } from '#lib/contentModel';

describe('library storage, configurable topics, combined search, and full Git rebuild (#3, #8, #9, #10, #13)', () => {
	let tempDir = '';
	let tempStore = '';
	const prevDbUrl = process.env.DATABASE_URL;
	const prevLocalPath = process.env.LOCAL_DATA_PATH;
	const prevDisableSeed = process.env.DISABLE_SEED;

	beforeEach(() => {
		tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nyxta-library-test-'));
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
		resetDbInitForTests();
		fs.rmSync(tempDir, { recursive: true, force: true });
	});

	it('seeds the 5 default Fachgebiete, supports create/rename-migration/reorder/guarded-delete, and preserves legacy topics (#8)', async () => {
		const initial = await listConfiguredTopics();
		expect(initial.map((t) => t.name)).toEqual([...DEFAULT_TOPICS]);

		const custom = await createTopic('Cloud Security');
		expect(custom.name).toBe('Cloud Security');

		const post = await createPost({
			slug: 'aws-guardduty',
			title: 'GuardDuty Setup',
			type: 'beitrag',
			excerpt: 'Kurzfassung',
			body_md: 'Inhalt',
			topic: 'Cloud Security',
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'CC-BY-SA-4.0'
		});

		// Cannot delete topic while referenced by a post
		await expect(deleteTopic(custom.id)).rejects.toThrow(/verwendet/);

		// Renaming migrates existing posts automatically
		const renamed = await updateTopic(custom.id, { name: 'Cloud & Container' });
		expect(renamed?.name).toBe('Cloud & Container');
		const allPosts = await listAllPosts();
		expect(allPosts.find((p) => p.id === post.id)?.topic).toBe('Cloud & Container');

		// Reordering updates sort order
		const beforeOrder = await listConfiguredTopics();
		const reversedIds = [...beforeOrder].reverse().map((t) => t.id);
		const afterOrder = await reorderTopics(reversedIds);
		expect(afterOrder[0].id).toBe(reversedIds[0]);

		// Deleting an unused topic succeeds
		const unused = await createTopic('Temporär');
		expect(await deleteTopic(unused.id)).toBe(true);

		// Legacy store without `topics` array migrates seamlessly without losing legacy post topics
		const rawStore = JSON.parse(fs.readFileSync(tempStore, 'utf-8'));
		delete rawStore.topics;
		rawStore.posts[0].topic = 'Altes-Thema';
		fs.writeFileSync(tempStore, JSON.stringify(rawStore, null, 2), 'utf-8');
		resetDbInitForTests();

		const migratedTopics = await listConfiguredTopics();
		expect(migratedTopics.map((t) => t.name)).toContain('SOC');
		expect(migratedTopics.map((t) => t.name)).toContain('Altes-Thema');
	});

	it('filters published content by any combination of type, topic, folder, tag, MITRE technique, and query (#9)', async () => {
		const socFolder = await createFolder({ name: 'Windows' });
		await createPost({
			slug: 'uc-powershell',
			title: 'Verdächtige PowerShell-Ausführung',
			type: 'use-case',
			excerpt: 'Erkennung kodierter PowerShell-Befehle.',
			body_md: 'Nutzt Sysmon Event ID 1.',
			topic: 'Detection Engineering',
			tags: ['PowerShell', 'Windows'],
			folder_id: socFolder.id,
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '6m',
			license: 'CC-BY-SA-4.0',
			meta: {
				data_sources: ['Sysmon'],
				mitre_attack: ['T1059.001'],
				severity: 'high',
				maturity: 'produktiv'
			}
		});
		await createPost({
			slug: 'uc-draft-secret',
			title: 'Entwurf PowerShell',
			type: 'use-case',
			excerpt: 'Unveröffentlicht',
			body_md: 'T1059.001',
			topic: 'Detection Engineering',
			tags: ['PowerShell'],
			folder_id: socFolder.id,
			author_name: 'Tom',
			author_handle: 'tom',
			status: 'draft',
			meta: { mitre_attack: ['T1059.001'] }
		});
		await createPost({
			slug: 'regel-ps-sigma',
			title: 'Sigma PowerShell Regel',
			type: 'regel',
			excerpt: 'Sigma-Regel',
			body_md: 'selection: Image|endswith: powershell.exe',
			topic: 'Detection Engineering',
			tags: ['Sigma', 'PowerShell'],
			folder_id: socFolder.id,
			author_name: 'Cedric',
			author_handle: 'c3dn',
			status: 'published',
			reviewed_at: '2026-12-06',
			review_interval: '12m',
			license: 'Apache-2.0',
			meta: {
				format: 'Sigma',
				rule_file: '/rules/sigma/ps.yml',
				tested_with: ['Elastic 8.15'],
				mitre_attack: ['T1059.001']
			}
		});

		// MITRE parent ID T1059 matches sub-technique T1059.001, excluding draft
		const byMitre = await listPublishedPosts({ mitre: 'T1059' });
		expect(byMitre.map((p) => p.slug).sort()).toEqual(['regel-ps-sigma', 'uc-powershell']);

		// Combined filter: type + topic + folder + tag + mitre + q
		const combined = await listPublishedPosts({
			type: 'use-case',
			topic: 'Detection Engineering',
			folder: 'windows',
			tag: 'powershell',
			mitre: 'T1059.001',
			q: 'Sysmon'
		});
		expect(combined.map((p) => p.slug)).toEqual(['uc-powershell']);
	});

	it('performs full disaster-recovery rebuild from Git (topics, all 6 types, downloads, invalid-file isolation) and upload backup/restore (#3, #10, #13)', async () => {
		const repoFiles = new Map<string, string | Buffer>([
			[
				'topics.json',
				JSON.stringify({
					topics: ['SOC', 'Detection Engineering', 'Netzwerk', 'Incident Response', 'Compliance und Governance']
				})
			],
			[
				'posts/soc/siem.md',
				[
					'---',
					'title: "SIEM"',
					'type: "glossar"',
					'topic: "SOC"',
					'author: "Cedric"',
					'reviewed_at: "2026-12-06"',
					'review_interval: "12m"',
					'license: "CC-BY-SA-4.0"',
					'short: "Zentrale Sammlung und Korrelation von Sicherheitslogs."',
					'en_term: "Security Information and Event Management"',
					'---',
					'',
					'Ein SIEM korreliert Ereignisse aus Servern und Netzwerken.'
				].join('\n')
			],
			[
				'posts/vorlagen/ir-checkliste.md',
				[
					'---',
					'title: "Incident-Response-Checkliste"',
					'type: "vorlage"',
					'topic: "Incident Response"',
					'author: "Tom"',
					'reviewed_at: "2026-12-06"',
					'review_interval: "6m"',
					'license: "CC-BY-SA-4.0"',
					'download: "/downloads/ir-checkliste.md"',
					'audience: "SOC-Analysten & IR-Teams"',
					'related: ["siem"]',
					'---',
					'',
					'Sofortmaßnahmen bei Sicherheitsvorfällen.'
				].join('\n')
			],
			[
				'posts/kaputt/ungueltig.md',
				[
					'---',
					'title: "Unvollständige Regel"',
					'type: "regel"',
					'topic: "Detection Engineering"',
					'author: "Tom"',
					'reviewed_at: "2026-12-06"',
					'review_interval: "12m"',
					'license: "Apache-2.0"',
					'---',
					'',
					'Fehlende Pflichtfelder format, rule_file, tested_with.'
				].join('\n')
			],
			['downloads/ir-checkliste.md', '# IR Checkliste\n\n- [ ] Isolieren\n- [ ] Sichern\n']
		]);

		const cfg: GitSyncConfig = {
			repo: 'Nyxta-dev/nyxta-blog-content',
			branch: 'main',
			token: 'test-token'
		};

		const mockFetch: typeof fetch = async (input) => {
			const url = String(input);
			if (url.includes('/git/trees/')) {
				return new Response(
					JSON.stringify({
						tree: [...repoFiles.keys()].map((p) => ({ path: p, type: 'blob' }))
					}),
					{ status: 200 }
				);
			}
			const match = url.match(/\/contents\/([^?]+)/);
			const filePath = match ? decodeURIComponent(match[1]) : '';
			const content = repoFiles.get(filePath);
			if (content === undefined) return new Response('Not Found', { status: 404 });
			const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf-8');
			return new Response(
				JSON.stringify({
					sha: `sha-${filePath}`,
					encoding: 'base64',
					content: buf.toString('base64')
				}),
				{ status: 200 }
			);
		};

		// Save a drawing snapshot upload and back it up before simulating total DB loss
		const drawId = await saveUpload(
			'architektur.svg',
			'image/svg+xml',
			Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
			'cedric',
			{ source_kind: 'draw_snapshot', draw_drawing_id: 'draw-42', draw_drawing_name: 'Architektur' }
		);
		const uploadBackup = await exportUploadsBackup();
		expect(uploadBackup).toHaveLength(1);

		// Simulate total local store loss
		fs.rmSync(tempStore, { force: true });
		resetDbInitForTests();

		// 1. Rebuild all content from Git into the fresh empty store
		const res = await rebuildAllFromGit({ config: cfg, fetchImpl: mockFetch });
		expect(res.createdCount).toBe(2); // 2 valid files imported; 1 invalid file did NOT block them!
		expect(res.assetsSyncedCount).toBe(1);
		expect(res.errors.some((e) => e.includes('posts/kaputt/ungueltig.md') && e.includes('format'))).toBe(true);

		const rebuiltPosts = await listPublishedPosts();
		expect(rebuiltPosts.map((p) => p.slug).sort()).toEqual(['ir-checkliste', 'siem']);
		const checklistAsset = await getRepoAsset('downloads/ir-checkliste.md');
		expect(checklistAsset?.data.toString('utf-8')).toContain('# IR Checkliste');

		// 2. Restore uploads backup into the fresh store
		const restoredCount = await restoreUploadsBackup(uploadBackup);
		expect(restoredCount).toBe(1);
		const restoredUpload = await getUpload(drawId);
		expect(restoredUpload?.source_kind).toBe('draw_snapshot');
		expect(restoredUpload?.draw_drawing_id).toBe('draw-42');
	});
});
