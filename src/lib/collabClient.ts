import * as Y from 'yjs';
import {
	Awareness,
	applyAwarenessUpdate,
	encodeAwarenessUpdate,
	removeAwarenessStates
} from 'y-protocols/awareness';
import type { Post, PostComment } from '#lib/server/db';
import { normalizeTags, tagsEqual } from '#lib/tags';

export interface CollabPeerInfo {
	clientId: number;
	name: string;
	handle: string;
	color: string;
}

export interface CollabSeedPost {
	title: string;
	slug: string;
	excerpt: string;
	topic: string;
	tags: string[];
	folder_id: number | null;
	cover_image: string | null;
	cover_caption: string | null;
	body_md: string;
}

export interface CollabMetaFields {
	title: string;
	slug: string;
	excerpt: string;
	topic: string;
	tags: string[];
	folderId: number | null;
	coverImage: string;
	coverCaption: string;
}

/** Fields the MCP connector can change while the post is open in an editor. */
export type ConnectorField = 'topic' | 'tags' | 'related' | 'meta';

export type CollabConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

const PEER_COLORS = ['#0040C1', '#157347', '#B45309', '#7C3AED', '#BE123C', '#0F766E'];

export function collabColorForHandle(handle: string): string {
	const clean = handle.trim().toLowerCase() || 'editor';
	let hash = 0;
	for (let i = 0; i < clean.length; i++) {
		hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
	}
	return PEER_COLORS[hash % PEER_COLORS.length];
}

/** Awareness field `view`: what a peer looks at. `pos: null` means "use my caret". */
export interface CollabViewState {
	pos: unknown;
	time: number;
}

/** Relative Yjs position of the most recently active tab among `clientIds`, or null if none shares one. */
export function latestPeerPosition(
	states: Map<number, Record<string, unknown>>,
	clientIds: number[]
): unknown {
	let latest: { pos: unknown; time: number } | null = null;
	for (const id of clientIds) {
		const state = states.get(id);
		const view = state?.view as CollabViewState | undefined;
		const cursor = state?.cursor as { head?: unknown } | null | undefined;
		const pos = view?.pos ?? cursor?.head;
		const time = view?.time ?? 0;
		if (pos && (!latest || time > latest.time)) latest = { pos, time };
	}
	return latest?.pos ?? null;
}

function uint8ToBase64(bytes: Uint8Array): string {
	const chunkSize = 0x8000;
	const parts: string[] = [];
	for (let i = 0; i < bytes.length; i += chunkSize) {
		parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
	}
	return btoa(parts.join(''));
}

function base64ToUint8(b64: string): Uint8Array {
	const binary = atob(b64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
}

export interface PostCollabCallbacks {
	onStatusChange: (status: CollabConnectionStatus) => void;
	onPeersChange: (peers: CollabPeerInfo[]) => void;
	onSeedRequested: (post: CollabSeedPost) => void;
	onSynced: () => void;
	onFallbackLocal?: () => void;
	onMetaChange: (changes: Partial<CollabMetaFields>, isRemote: boolean) => void;
	onSaved: (payload: { post: Post; savedBy: string; connectorFields?: ConnectorField[] }) => void;
	onCommentsChange?: (comments: PostComment[]) => void;
	onExternalReset: (reason: string) => void;
}

/**
 * Lightweight Yjs + Awareness provider over authenticated SvelteKit SSE + POST.
 * Satisfies Tiptap's CollaborationCaret `{ awareness }` provider contract.
 */
export class PostCollabSession {
	readonly postId: number;
	readonly ydoc: Y.Doc;
	readonly awareness: Awareness;
	readonly metaMap: Y.Map<unknown>;

	private callbacks: PostCollabCallbacks;
	private es: EventSource | null = null;
	private destroyed = false;
	private synced = false;
	private seeding = false;
	private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
	private fallbackTriggered = false;

	private pendingDocUpdates: Uint8Array[] = [];
	private docFlushTimer: ReturnType<typeof setTimeout> | null = null;
	private docFlushing = false;

	private pendingAwarenessClients = new Set<number>();
	private awarenessFlushTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(postId: number, callbacks: PostCollabCallbacks) {
		this.postId = postId;
		this.callbacks = callbacks;
		this.ydoc = new Y.Doc();
		this.awareness = new Awareness(this.ydoc);
		this.metaMap = this.ydoc.getMap('meta');

		this.ydoc.on('update', this.handleDocUpdate);
		this.awareness.on('update', this.handleAwarenessUpdate);
		this.metaMap.observe(this.handleMetaObserve);

		this.connect();
	}

	get clientId(): number {
		return this.ydoc.clientID;
	}

	get isSynced(): boolean {
		return this.synced;
	}

	private clearFallbackTimer() {
		if (this.fallbackTimer !== null) {
			clearTimeout(this.fallbackTimer);
			this.fallbackTimer = null;
		}
	}

	private scheduleFallback(delayMs: number, faster = false) {
		if (this.destroyed || this.synced || this.fallbackTriggered || !this.callbacks.onFallbackLocal) {
			return;
		}
		if (this.fallbackTimer !== null) {
			if (!faster) return;
			clearTimeout(this.fallbackTimer);
			this.fallbackTimer = null;
		}
		this.fallbackTimer = setTimeout(() => {
			this.fallbackTimer = null;
			if (this.destroyed || this.synced || this.fallbackTriggered) return;
			this.fallbackTriggered = true;
			this.callbacks.onFallbackLocal?.();
		}, delayMs);
	}

	private connect() {
		if (this.destroyed || typeof EventSource === 'undefined') {
			this.scheduleFallback(0);
			return;
		}
		this.callbacks.onStatusChange('connecting');
		this.scheduleFallback(3500);

		const url = `/api/posts/${this.postId}/collab?clientId=${this.ydoc.clientID}`;
		const es = new EventSource(url);
		this.es = es;

		es.onopen = () => {
			if (this.destroyed) return;
			this.callbacks.onStatusChange('connected');
			// Broadcast our awareness right after connecting/reconnecting
			this.scheduleAwarenessSend([this.ydoc.clientID]);
		};

		es.onerror = () => {
			if (this.destroyed) return;
			this.callbacks.onStatusChange(
				es.readyState === EventSource.CLOSED ? 'offline' : 'reconnecting'
			);
			if (!this.synced) {
				this.scheduleFallback(1200, true);
			}
		};

		es.addEventListener('peers', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as { peers?: CollabPeerInfo[] };
				if (Array.isArray(parsed.peers)) {
					this.callbacks.onPeersChange(parsed.peers);
				}
			} catch {}
		});

		es.addEventListener('init', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as {
					role?: 'seed' | 'wait';
					post?: CollabSeedPost;
				};
				if (parsed.role === 'seed' && parsed.post && !this.synced && !this.seeding) {
					this.seeding = true;
					this.callbacks.onSeedRequested(parsed.post);
				}
			} catch {}
		});

		es.addEventListener('sync', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as { update?: string };
				if (!parsed.update) return;
				const bytes = base64ToUint8(parsed.update);
				Y.applyUpdate(this.ydoc, bytes, 'remote');
				const meta = this.readAllMeta();
				if (Object.keys(meta).length > 0) {
					this.callbacks.onMetaChange(meta, true);
				}
				if (!this.synced) {
					this.synced = true;
					this.seeding = false;
					this.clearFallbackTimer();
					this.callbacks.onSynced();
				}
				this.scheduleAwarenessSend([this.ydoc.clientID]);
			} catch {}
		});

		es.addEventListener('update', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as {
					from?: number;
					update?: string;
				};
				if (!parsed.update || parsed.from === this.ydoc.clientID) return;
				const bytes = base64ToUint8(parsed.update);
				Y.applyUpdate(this.ydoc, bytes, 'remote');
			} catch {}
		});

		es.addEventListener('awareness', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as {
					from?: number;
					update?: string;
				};
				if (!parsed.update || parsed.from === this.ydoc.clientID) return;
				const bytes = base64ToUint8(parsed.update);
				applyAwarenessUpdate(this.awareness, bytes, 'remote');
			} catch {}
		});

		es.addEventListener('peer-left', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as { clientId?: number };
				if (typeof parsed.clientId === 'number') {
					removeAwarenessStates(this.awareness, [parsed.clientId], 'remote');
				}
			} catch {}
		});

		es.addEventListener('saved', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as {
					post?: Post;
					savedBy?: string;
					connectorFields?: ConnectorField[];
				};
				if (parsed.post) {
					this.callbacks.onSaved({
						post: parsed.post,
						savedBy: parsed.savedBy || 'Redaktion',
						connectorFields: parsed.connectorFields
					});
				}
			} catch {}
		});

		es.addEventListener('comments', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as {
					comments?: PostComment[];
				};
				if (Array.isArray(parsed.comments)) {
					this.callbacks.onCommentsChange?.(parsed.comments);
				}
			} catch {}
		});

		es.addEventListener('reset', (ev) => {
			if (this.destroyed) return;
			try {
				const parsed = JSON.parse((ev as MessageEvent).data) as { reason?: string };
				this.callbacks.onExternalReset(parsed.reason || 'external_update');
			} catch {}
		});
	}

	/**
	 * Called once by the elected seeder after populating the Yjs editor & meta map.
	 */
	async commitSeed(meta: CollabMetaFields): Promise<void> {
		if (this.destroyed || this.synced) return;
		this.ydoc.transact(() => {
			this.metaMap.set('title', meta.title);
			this.metaMap.set('slug', meta.slug);
			this.metaMap.set('excerpt', meta.excerpt);
			this.metaMap.set('topic', meta.topic);
			this.metaMap.set('tags', JSON.stringify(normalizeTags(meta.tags)));
			this.metaMap.set('folderId', meta.folderId);
			this.metaMap.set('coverImage', meta.coverImage);
			this.metaMap.set('coverCaption', meta.coverCaption);
		}, 'seed-init');

		// Drop any pre-seed incremental queue; full state covers everything
		this.pendingDocUpdates = [];
		const fullUpdate = uint8ToBase64(Y.encodeStateAsUpdate(this.ydoc));
		try {
			const res = await fetch(`/api/posts/${this.postId}/collab`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kind: 'seed',
					clientId: this.ydoc.clientID,
					update: fullUpdate
				})
			});
			if (res.ok && !this.destroyed) {
				this.synced = true;
				this.seeding = false;
				this.clearFallbackTimer();
				this.callbacks.onSynced();
				this.scheduleAwarenessSend([this.ydoc.clientID]);
			} else if (!this.destroyed) {
				this.seeding = false;
				this.scheduleFallback(1200, true);
			}
		} catch {
			// If transient failure, fall back to local editing so content stays accessible
			this.seeding = false;
			this.scheduleFallback(1200, true);
		}
	}

	setMetaField<K extends keyof CollabMetaFields>(key: K, value: CollabMetaFields[K]) {
		if (this.destroyed || !this.synced) return;
		if (key === 'tags') {
			const next = normalizeTags(value);
			const prev = normalizeTags(this.metaMap.get('tags'));
			if (tagsEqual(prev, next)) return;
			this.ydoc.transact(() => {
				this.metaMap.set('tags', JSON.stringify(next));
			}, 'local-meta');
			return;
		}
		if (this.metaMap.get(key) === value) return;
		this.ydoc.transact(() => {
			this.metaMap.set(key, value);
		}, 'local-meta');
	}

	private readAllMeta(): Partial<CollabMetaFields> {
		const out: Partial<CollabMetaFields> = {};
		const title = this.metaMap.get('title');
		if (typeof title === 'string') out.title = title;
		const slug = this.metaMap.get('slug');
		if (typeof slug === 'string') out.slug = slug;
		const excerpt = this.metaMap.get('excerpt');
		if (typeof excerpt === 'string') out.excerpt = excerpt;
		const topic = this.metaMap.get('topic');
		if (typeof topic === 'string') out.topic = topic;
		const rawTags = this.metaMap.get('tags');
		if (rawTags !== undefined) out.tags = normalizeTags(rawTags);
		const folderId = this.metaMap.get('folderId');
		if (folderId === null || typeof folderId === 'number') out.folderId = folderId;
		const coverImage = this.metaMap.get('coverImage');
		if (typeof coverImage === 'string') out.coverImage = coverImage;
		const coverCaption = this.metaMap.get('coverCaption');
		if (typeof coverCaption === 'string') out.coverCaption = coverCaption;
		return out;
	}

	private handleMetaObserve = (event: Y.YMapEvent<unknown>, transaction: Y.Transaction) => {
		if (this.destroyed) return;
		if (transaction.origin === 'local-meta' || transaction.origin === 'seed-init') return;
		const changes: Partial<CollabMetaFields> = {};
		for (const key of event.keysChanged) {
			const val = this.metaMap.get(key);
			if (key === 'title' && typeof val === 'string') changes.title = val;
			else if (key === 'slug' && typeof val === 'string') changes.slug = val;
			else if (key === 'excerpt' && typeof val === 'string') changes.excerpt = val;
			else if (key === 'topic' && typeof val === 'string') changes.topic = val;
			else if (key === 'tags') changes.tags = normalizeTags(val);
			else if (key === 'folderId' && (val === null || typeof val === 'number')) {
				changes.folderId = val;
			} else if (key === 'coverImage' && typeof val === 'string') changes.coverImage = val;
			else if (key === 'coverCaption' && typeof val === 'string') changes.coverCaption = val;
		}
		if (Object.keys(changes).length > 0) {
			this.callbacks.onMetaChange(changes, true);
		}
	};

	private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
		if (this.destroyed) return;
		if (origin === 'remote' || origin === 'seed-init') return;
		if (!this.synced) return;
		this.pendingDocUpdates.push(update);
		this.scheduleDocFlush();
	};

	private scheduleDocFlush() {
		if (this.docFlushTimer !== null) return;
		this.docFlushTimer = setTimeout(() => {
			this.docFlushTimer = null;
			void this.flushDocUpdates();
		}, 60);
	}

	private async flushDocUpdates() {
		if (this.destroyed || this.docFlushing || this.pendingDocUpdates.length === 0) return;
		this.docFlushing = true;
		const batch = this.pendingDocUpdates;
		this.pendingDocUpdates = [];
		const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);
		try {
			const res = await fetch(`/api/posts/${this.postId}/collab`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kind: 'update',
					clientId: this.ydoc.clientID,
					update: uint8ToBase64(merged)
				})
			});
			if (!res.ok && res.status >= 500 && !this.destroyed) {
				this.pendingDocUpdates.unshift(merged);
			}
		} catch {
			if (!this.destroyed) {
				this.pendingDocUpdates.unshift(merged);
			}
		} finally {
			this.docFlushing = false;
			if (this.pendingDocUpdates.length > 0 && !this.destroyed) {
				this.scheduleDocFlush();
			}
		}
	}

	private handleAwarenessUpdate = (
		{ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
		origin: unknown
	) => {
		if (this.destroyed || origin === 'remote') return;
		this.scheduleAwarenessSend([...added, ...updated, ...removed]);
	};

	private scheduleAwarenessSend(clients: number[]) {
		for (const id of clients) this.pendingAwarenessClients.add(id);
		if (this.awarenessFlushTimer !== null) return;
		this.awarenessFlushTimer = setTimeout(() => {
			this.awarenessFlushTimer = null;
			void this.flushAwareness();
		}, 90);
	}

	private async flushAwareness() {
		if (this.destroyed || this.pendingAwarenessClients.size === 0) return;
		const ids = Array.from(this.pendingAwarenessClients);
		this.pendingAwarenessClients.clear();
		try {
			const bytes = encodeAwarenessUpdate(this.awareness, ids);
			await fetch(`/api/posts/${this.postId}/collab`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					kind: 'awareness',
					clientId: this.ydoc.clientID,
					update: uint8ToBase64(bytes)
				})
			});
		} catch {}
	}

	destroy() {
		if (this.destroyed) return;
		this.destroyed = true;
		this.clearFallbackTimer();
		if (this.docFlushTimer !== null) clearTimeout(this.docFlushTimer);
		if (this.awarenessFlushTimer !== null) clearTimeout(this.awarenessFlushTimer);
		this.es?.close();
		this.es = null;
		this.ydoc.off('update', this.handleDocUpdate);
		this.awareness.off('update', this.handleAwarenessUpdate);
		this.metaMap.unobserve(this.handleMetaObserve);
		this.awareness.destroy();
		this.ydoc.destroy();
	}
}
