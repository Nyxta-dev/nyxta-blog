import { describe, expect, it } from 'vitest';
import {
	buildFolderBreadcrumb,
	buildFolderPathSegments,
	buildFolderTree,
	flattenFolderOptions,
	getFolderDescendantIds,
	wouldCreateFolderCycle,
	type Folder
} from './folders';

const sampleFolders: Folder[] = [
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
		name: 'WAF & Proxy',
		slug: 'waf-proxy',
		parent_id: 1,
		created_at: '2026-12-06T10:00:00.000Z',
		updated_at: '2026-12-06T10:00:00.000Z'
	},
	{
		id: 3,
		name: 'CrowdSec',
		slug: 'crowdsec',
		parent_id: 2,
		created_at: '2026-12-06T10:00:00.000Z',
		updated_at: '2026-12-06T10:00:00.000Z'
	},
	{
		id: 4,
		name: 'Netzwerk',
		slug: 'netzwerk',
		parent_id: null,
		created_at: '2026-12-06T10:00:00.000Z',
		updated_at: '2026-12-06T10:00:00.000Z'
	}
];

describe('folder tree utilities', () => {
	it('builds nested slug path segments and human breadcrumbs', () => {
		expect(buildFolderPathSegments(3, sampleFolders)).toEqual(['sicherheit', 'waf-proxy', 'crowdsec']);
		expect(buildFolderBreadcrumb(3, sampleFolders)).toBe('Sicherheit / WAF & Proxy / CrowdSec');
		expect(buildFolderPathSegments(null, sampleFolders)).toEqual([]);
	});

	it('detects direct and indirect folder cycles', () => {
		expect(wouldCreateFolderCycle(1, 1, sampleFolders)).toBe(true);
		expect(wouldCreateFolderCycle(1, 3, sampleFolders)).toBe(true);
		expect(wouldCreateFolderCycle(2, 3, sampleFolders)).toBe(true);
		expect(wouldCreateFolderCycle(3, 4, sampleFolders)).toBe(false);
		expect(wouldCreateFolderCycle(3, null, sampleFolders)).toBe(false);
	});

	it('computes descendant sets and cumulative post counts in the tree', () => {
		expect([...getFolderDescendantIds(1, sampleFolders)].sort()).toEqual([1, 2, 3]);
		const tree = buildFolderTree(sampleFolders, [3, 3, 2, 4, null]);
		expect(tree.map((n) => n.folder.name)).toEqual(['Netzwerk', 'Sicherheit']);
		const sec = tree.find((n) => n.folder.id === 1)!;
		expect(sec.directCount).toBe(0);
		expect(sec.totalCount).toBe(3);
		expect(sec.children[0].directCount).toBe(1);
		expect(sec.children[0].totalCount).toBe(3);
	});

	it('flattens folder options with readable depth prefixes', () => {
		const options = flattenFolderOptions(sampleFolders);
		expect(options.map((o) => o.label)).toEqual([
			'Netzwerk',
			'Sicherheit',
			'— WAF & Proxy',
			'— — CrowdSec'
		]);
	});
});
