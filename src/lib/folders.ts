export interface Folder {
	id: number;
	name: string;
	slug: string;
	parent_id: number | null;
	created_at: string;
	updated_at: string;
}

export interface FolderTreeNode {
	folder: Folder;
	depth: number;
	children: FolderTreeNode[];
	directCount: number;
	totalCount: number;
}

export interface FolderOption {
	id: number;
	label: string;
	pathLabel: string;
	depth: number;
}

/**
 * Returns the ordered chain of ancestor folders from root down to `folderId`.
 * Guards against cycles defensively.
 */
export function getFolderChain(folderId: number | null | undefined, folders: Folder[]): Folder[] {
	if (folderId === null || folderId === undefined) return [];
	const byId = new Map<number, Folder>();
	for (const folder of folders) byId.set(folder.id, folder);

	const chain: Folder[] = [];
	const visited = new Set<number>();
	let currentId: number | null = folderId;

	while (currentId !== null && !visited.has(currentId)) {
		const folder = byId.get(currentId);
		if (!folder) break;
		visited.add(currentId);
		chain.unshift(folder);
		currentId = folder.parent_id;
	}
	return chain;
}

export function buildFolderPathSegments(folderId: number | null | undefined, folders: Folder[]): string[] {
	return getFolderChain(folderId, folders)
		.map((f) => f.slug)
		.filter((seg) => seg.length > 0 && !seg.includes('..') && !seg.includes('/'));
}

export function buildFolderBreadcrumb(folderId: number | null | undefined, folders: Folder[]): string {
	return getFolderChain(folderId, folders)
		.map((f) => f.name)
		.join(' / ');
}

/**
 * Checks whether setting `folderId`'s parent to `candidateParentId` would create a cycle.
 */
export function wouldCreateFolderCycle(
	folderId: number,
	candidateParentId: number | null,
	folders: Folder[]
): boolean {
	if (candidateParentId === null) return false;
	if (candidateParentId === folderId) return true;
	const byId = new Map<number, Folder>();
	for (const folder of folders) byId.set(folder.id, folder);

	const visited = new Set<number>([folderId]);
	let current: number | null = candidateParentId;
	while (current !== null) {
		if (visited.has(current)) return true;
		visited.add(current);
		current = byId.get(current)?.parent_id ?? null;
	}
	return false;
}

/**
 * Collects `folderId` and all descendant folder IDs.
 */
export function getFolderDescendantIds(folderId: number, folders: Folder[]): Set<number> {
	const result = new Set<number>([folderId]);
	let changed = true;
	while (changed) {
		changed = false;
		for (const f of folders) {
			if (f.parent_id !== null && result.has(f.parent_id) && !result.has(f.id)) {
				result.add(f.id);
				changed = true;
			}
		}
	}
	return result;
}

export function buildFolderTree(
	folders: Folder[],
	postFolderIds: Array<number | null>
): FolderTreeNode[] {
	const directCounts = new Map<number, number>();
	for (const fid of postFolderIds) {
		if (fid !== null) {
			directCounts.set(fid, (directCounts.get(fid) || 0) + 1);
		}
	}

	const byParent = new Map<number | null, Folder[]>();
	const validIds = new Set(folders.map((f) => f.id));

	for (const folder of folders) {
		const parentKey =
			folder.parent_id !== null && validIds.has(folder.parent_id) && folder.parent_id !== folder.id
				? folder.parent_id
				: null;
		const bucket = byParent.get(parentKey) ?? [];
		bucket.push(folder);
		byParent.set(parentKey, bucket);
	}

	for (const list of byParent.values()) {
		list.sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
	}

	const visited = new Set<number>();

	function buildChildren(parentId: number | null, depth: number): FolderTreeNode[] {
		const list = byParent.get(parentId) ?? [];
		const nodes: FolderTreeNode[] = [];
		for (const folder of list) {
			if (visited.has(folder.id)) continue;
			visited.add(folder.id);
			const children = buildChildren(folder.id, depth + 1);
			const directCount = directCounts.get(folder.id) ?? 0;
			const childTotal = children.reduce((sum, child) => sum + child.totalCount, 0);
			nodes.push({
				folder,
				depth,
				children,
				directCount,
				totalCount: directCount + childTotal
			});
		}
		return nodes;
	}

	return buildChildren(null, 0);
}

export function flattenFolderOptions(folders: Folder[]): FolderOption[] {
	const tree = buildFolderTree(folders, []);
	const options: FolderOption[] = [];

	function walk(nodes: FolderTreeNode[], prefixNames: string[]) {
		for (const node of nodes) {
			const chainNames = [...prefixNames, node.folder.name];
			const indent = node.depth > 0 ? `${'— '.repeat(node.depth)}` : '';
			options.push({
				id: node.folder.id,
				label: `${indent}${node.folder.name}`,
				pathLabel: chainNames.join(' / '),
				depth: node.depth
			});
			walk(node.children, chainNames);
		}
	}

	walk(tree, []);
	return options;
}
