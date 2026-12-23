import * as Y from 'yjs';
import type { Post, PostComment } from './db';
import { getEditablePostFields } from '#lib/contentModel';
import type { ConnectorField } from '#lib/collabClient';

export type { ConnectorField };

export interface CollabPeerSummary {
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

interface ConnectedPeer {
	clientId: number;
	sessionId: string;
	name: string;
	handle: string;
	color: string;
	send: (event: string, data: unknown) => void;
}

interface CollabRoom {
	postId: number;
	ydoc: Y.Doc;
	seeded: boolean;
	seederClientId: number | null;
	seedTimer: ReturnType<typeof setTimeout> | null;
	seedPost: CollabSeedPost;
	peers: Map<number, ConnectedPeer>;
	awarenessByClient: Map<number, string>;
	emptySince: number | null;
	lastActivity: number;
}

const PEER_COLORS = [
	'#0040C1', // Swiss ultramarine
	'#157347', // Forest green
	'#B45309', // Amber ink
	'#7C3AED', // Deep violet
	'#BE123C', // Crimson
	'#0F766E' // Teal
];

const EMPTY_ROOM_TTL_MS = 15 * 60 * 1000;
const SEED_TIMEOUT_MS = 5_000;
const MAX_UPDATE_BYTES = 512 * 1024;
const MAX_AWARENESS_BYTES = 16 * 1024;

function xmlNodeHasContent(node: unknown): boolean {
	if (node instanceof Y.XmlText) {
		return node.toString().trim().length > 0;
	}
	if (node instanceof Y.XmlElement) {
		if (node.nodeName === 'image' || node.nodeName === 'horizontalRule') {
			return true;
		}
		for (const child of node.toArray()) {
			if (xmlNodeHasContent(child)) return true;
		}
		return false;
	}
	if (node instanceof Y.XmlFragment) {
		for (const child of node.toArray()) {
			if (xmlNodeHasContent(child)) return true;
		}
		return false;
	}
	return false;
}

export function isYDocContentEmpty(ydoc: Y.Doc): boolean {
	if (ydoc.share.has('default')) {
		return !xmlNodeHasContent(ydoc.getXmlFragment('default'));
	}
	for (const [key, shared] of ydoc.share) {
		if (key === 'meta') continue;
		const internal = shared as unknown as {
			_length?: number;
			_map?: Map<string, unknown>;
			_start?: unknown;
		};
		if (
			(typeof internal._length === 'number' && internal._length > 0) ||
			(internal._map instanceof Map && internal._map.size > 0) ||
			Boolean(internal._start)
		) {
			return false;
		}
	}
	return true;
}

export function colorForHandle(handle: string): string {
	const clean = handle.trim().toLowerCase() || 'editor';
	let hash = 0;
	for (let i = 0; i < clean.length; i++) {
		hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
	}
	return PEER_COLORS[hash % PEER_COLORS.length];
}

export function isValidClientId(value: unknown): value is number {
	return (
		typeof value === 'number' &&
		Number.isInteger(value) &&
		value >= 0 &&
		value <= 0xffffffff
	);
}

function decodeBase64Bytes(raw: unknown, maxBytes: number): Uint8Array | null {
	if (typeof raw !== 'string' || raw.length === 0) return null;
	// Base64 expands 3 bytes into 4 chars
	if (raw.length > Math.ceil((maxBytes * 4) / 3) + 8) return null;
	if (!/^[A-Za-z0-9+/=_-]+$/.test(raw)) return null;
	try {
		const buf = Buffer.from(raw, 'base64');
		if (buf.length === 0 || buf.length > maxBytes) return null;
		return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
	} catch {
		return null;
	}
}

function encodeBase64(bytes: Uint8Array): string {
	return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

function toSeedPost(post: Post): CollabSeedPost {
	const editable = getEditablePostFields(post);
	return {
		title: editable.title,
		slug: editable.slug,
		excerpt: editable.excerpt,
		topic: editable.topic,
		tags: Array.isArray(editable.tags) ? [...editable.tags] : [],
		folder_id: editable.folder_id,
		cover_image: editable.cover_image,
		cover_caption: editable.cover_caption,
		body_md: editable.body_md
	};
}

class CollabHub {
	private rooms = new Map<number, CollabRoom>();

	private clearSeedTimer(room: CollabRoom) {
		if (room.seedTimer !== null) {
			clearTimeout(room.seedTimer);
			room.seedTimer = null;
		}
	}

	private electSeeder(room: CollabRoom, peer: ConnectedPeer) {
		this.clearSeedTimer(room);
		room.seederClientId = peer.clientId;
		const timer = setTimeout(() => {
			this.handleSeedTimeout(room.postId, peer.clientId);
		}, SEED_TIMEOUT_MS);
		if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
			(timer as { unref?: () => void }).unref?.();
		}
		room.seedTimer = timer;
		try {
			peer.send('init', { role: 'seed', post: room.seedPost });
		} catch {
			// Stale stream; timeout or disconnect handler will promote next peer
		}
	}

	private electNextSeeder(room: CollabRoom, excludeClientId?: number) {
		this.clearSeedTimer(room);
		room.seederClientId = null;
		for (const candidate of room.peers.values()) {
			if (excludeClientId !== undefined && candidate.clientId === excludeClientId) continue;
			this.electSeeder(room, candidate);
			return;
		}
	}

	private handleSeedTimeout(postId: number, timedOutClientId: number) {
		const room = this.rooms.get(postId);
		if (!room || room.seeded || room.seederClientId !== timedOutClientId) return;
		room.seedTimer = null;
		this.electNextSeeder(room, timedOutClientId);
	}

	private pruneExpiredRooms() {
		const now = Date.now();
		for (const [postId, room] of this.rooms) {
			if (
				room.peers.size === 0 &&
				room.emptySince !== null &&
				now - room.emptySince > EMPTY_ROOM_TTL_MS
			) {
				this.clearSeedTimer(room);
				room.ydoc.destroy();
				this.rooms.delete(postId);
			}
		}
	}

	private getOrCreateRoom(post: Post): CollabRoom {
		this.pruneExpiredRooms();
		const seed = toSeedPost(post);
		const existing = this.rooms.get(post.id);
		if (existing) {
			if (
				existing.peers.size === 0 &&
				existing.seeded &&
				seed.body_md.trim().length > 0 &&
				isYDocContentEmpty(existing.ydoc)
			) {
				this.clearSeedTimer(existing);
				existing.ydoc.destroy();
				this.rooms.delete(post.id);
			} else {
				if (!existing.seeded) {
					existing.seedPost = seed;
				}
				existing.emptySince = null;
				existing.lastActivity = Date.now();
				return existing;
			}
		}
		const room: CollabRoom = {
			postId: post.id,
			ydoc: new Y.Doc(),
			seeded: false,
			seederClientId: null,
			seedTimer: null,
			seedPost: seed,
			peers: new Map(),
			awarenessByClient: new Map(),
			emptySince: null,
			lastActivity: Date.now()
		};
		this.rooms.set(post.id, room);
		return room;
	}

	private peerSummaries(room: CollabRoom): CollabPeerSummary[] {
		return Array.from(room.peers.values()).map((p) => ({
			clientId: p.clientId,
			name: p.name,
			handle: p.handle,
			color: p.color
		}));
	}

	private broadcast(
		room: CollabRoom,
		event: string,
		data: unknown,
		excludeClientId?: number
	) {
		for (const peer of room.peers.values()) {
			if (excludeClientId !== undefined && peer.clientId === excludeClientId) continue;
			try {
				peer.send(event, data);
			} catch {
				// Stale stream; disconnect handler will clean up
			}
		}
	}

	join(
		post: Post,
		peerInput: {
			clientId: number;
			sessionId: string;
			name: string;
			handle: string;
			send: (event: string, data: unknown) => void;
		}
	): () => void {
		const room = this.getOrCreateRoom(post);
		const color = colorForHandle(peerInput.handle);
		const peer: ConnectedPeer = {
			clientId: peerInput.clientId,
			sessionId: peerInput.sessionId,
			name: peerInput.name,
			handle: peerInput.handle,
			color,
			send: peerInput.send
		};

		const existingPeer = room.peers.get(peer.clientId);
		if (existingPeer && existingPeer.sessionId !== peer.sessionId) {
			throw new Error('clientId already active for another session');
		}
		room.peers.set(peer.clientId, peer);
		room.emptySince = null;
		room.lastActivity = Date.now();

		// Send peer list to everyone (including self)
		const peersList = this.peerSummaries(room);
		this.broadcast(room, 'peers', { peers: peersList });

		// Send initial state or elect seeder
		if (room.seeded) {
			const update = encodeBase64(Y.encodeStateAsUpdate(room.ydoc));
			peer.send('sync', { update });
			for (const [fromId, aw] of room.awarenessByClient) {
				if (fromId !== peer.clientId) {
					peer.send('awareness', { from: fromId, update: aw });
				}
			}
		} else if (room.seederClientId === null) {
			this.electSeeder(room, peer);
		} else {
			peer.send('init', { role: 'wait' });
		}

		let left = false;
		return () => {
			if (left) return;
			left = true;
			const current = this.rooms.get(post.id);
			if (!current) return;
			const registered = current.peers.get(peer.clientId);
			if (registered !== peer) return;

			current.peers.delete(peer.clientId);
			current.awarenessByClient.delete(peer.clientId);
			current.lastActivity = Date.now();

			this.broadcast(current, 'peer-left', { clientId: peer.clientId });
			this.broadcast(current, 'peers', { peers: this.peerSummaries(current) });

			// If the seeder left before finishing seed, elect the next peer
			if (!current.seeded && current.seederClientId === peer.clientId) {
				this.electNextSeeder(current);
			}

			if (current.peers.size === 0) {
				if (!current.seeded) {
					this.clearSeedTimer(current);
					current.ydoc.destroy();
					this.rooms.delete(post.id);
				} else {
					current.emptySince = Date.now();
				}
			}
		};
	}

	applyClientMessage(
		postId: number,
		sessionId: string,
		payload: {
			kind: 'seed' | 'update' | 'awareness';
			clientId: number;
			update: string;
		}
	): { ok: true } | { ok: false; status: number; message: string } {
		const room = this.rooms.get(postId);
		if (!room) {
			return { ok: false, status: 404, message: 'Kollaborations-Sitzung nicht gefunden.' };
		}
		const peer = room.peers.get(payload.clientId);
		if (!peer || peer.sessionId !== sessionId) {
			return { ok: false, status: 403, message: 'Ungültige Client-Sitzung.' };
		}

		room.lastActivity = Date.now();

		if (payload.kind === 'awareness') {
			const bytes = decodeBase64Bytes(payload.update, MAX_AWARENESS_BYTES);
			if (!bytes) {
				return { ok: false, status: 400, message: 'Ungültige Awareness-Daten.' };
			}
			room.awarenessByClient.set(payload.clientId, payload.update);
			this.broadcast(
				room,
				'awareness',
				{ from: payload.clientId, update: payload.update },
				payload.clientId
			);
			return { ok: true };
		}

		const bytes = decodeBase64Bytes(payload.update, MAX_UPDATE_BYTES);
		if (!bytes) {
			return { ok: false, status: 400, message: 'Ungültiges Dokument-Update.' };
		}

		if (payload.kind === 'seed') {
			if (room.seeded) {
				// Already seeded; send authoritative state back to this client
				peer.send('sync', { update: encodeBase64(Y.encodeStateAsUpdate(room.ydoc)) });
				return { ok: true };
			}
			if (room.seederClientId !== payload.clientId) {
				return { ok: false, status: 409, message: 'Anderer Client initialisiert das Dokument.' };
			}
			const probe = new Y.Doc();
			try {
				Y.applyUpdate(probe, bytes, 'client-seed');
			} catch {
				probe.destroy();
				return { ok: false, status: 400, message: 'Fehlerhaftes Yjs-Update.' };
			}
			const emptySeedForNonEmptyPost =
				room.seedPost.body_md.trim().length > 0 && isYDocContentEmpty(probe);
			probe.destroy();
			if (emptySeedForNonEmptyPost) {
				this.electNextSeeder(room, payload.clientId);
				return {
					ok: false,
					status: 422,
					message: 'Leeres Initial-Dokument für nicht-leeren Beitrag abgelehnt.'
				};
			}
			try {
				Y.applyUpdate(room.ydoc, bytes, 'client-seed');
			} catch {
				return { ok: false, status: 400, message: 'Fehlerhaftes Yjs-Update.' };
			}
			this.clearSeedTimer(room);
			room.seeded = true;
			room.seederClientId = null;

			const fullState = encodeBase64(Y.encodeStateAsUpdate(room.ydoc));
			this.broadcast(room, 'sync', { update: fullState }, payload.clientId);
			return { ok: true };
		}

		// kind === 'update'
		if (!room.seeded) {
			return { ok: false, status: 409, message: 'Dokument wird noch initialisiert.' };
		}
		try {
			Y.applyUpdate(room.ydoc, bytes, 'client-update');
		} catch {
			return { ok: false, status: 400, message: 'Fehlerhaftes Yjs-Update.' };
		}
		this.broadcast(
			room,
			'update',
			{ from: payload.clientId, update: payload.update },
			payload.clientId
		);
		return { ok: true };
	}

	/** `connectorFields`: fields changed outside the editor, which open editors must take over. */
	notifySaved(post: Post, savedBy: string, connectorFields?: ConnectorField[]) {
		const room = this.rooms.get(post.id);
		if (!room) return;
		const seed = toSeedPost(post);
		room.seedPost = seed;
		if (room.peers.size === 0) {
			this.clearSeedTimer(room);
			room.ydoc.destroy();
			this.rooms.delete(post.id);
			return;
		}
		if (room.seeded && seed.body_md.trim().length > 0 && isYDocContentEmpty(room.ydoc)) {
			this.resetRoom(post.id, 'external_update');
			return;
		}
		if (room.seeded && connectorFields) this.writeSharedMeta(room, seed, connectorFields);
		this.broadcast(room, 'saved', { post, savedBy, connectorFields });
	}

	/** Topic and tags also live in the shared Yjs meta map, which would otherwise restore old values. */
	private writeSharedMeta(room: CollabRoom, seed: CollabSeedPost, fields: ConnectorField[]) {
		if (!fields.includes('topic') && !fields.includes('tags')) return;
		const before = Y.encodeStateVector(room.ydoc);
		const meta = room.ydoc.getMap('meta');
		room.ydoc.transact(() => {
			if (fields.includes('topic')) meta.set('topic', seed.topic);
			if (fields.includes('tags')) meta.set('tags', JSON.stringify(seed.tags));
		});
		this.broadcast(room, 'update', {
			update: encodeBase64(Y.encodeStateAsUpdate(room.ydoc, before))
		});
	}

	notifyCommentsChanged(postId: number, comments: PostComment[]) {
		const room = this.rooms.get(postId);
		if (!room || room.peers.size === 0) return;
		room.lastActivity = Date.now();
		this.broadcast(room, 'comments', { comments });
	}

	resetRoom(postId: number, reason: 'deleted' | 'external_update') {
		const room = this.rooms.get(postId);
		if (!room) return;
		this.clearSeedTimer(room);
		this.broadcast(room, 'reset', { reason });
		room.ydoc.destroy();
		this.rooms.delete(postId);
	}

	getRoomPeerCount(postId: number): number {
		return this.rooms.get(postId)?.peers.size ?? 0;
	}

	/** Test helper to clear all rooms between tests. */
	clearAll() {
		for (const room of this.rooms.values()) {
			this.clearSeedTimer(room);
			room.ydoc.destroy();
		}
		this.rooms.clear();
	}
}

const globalForCollab = globalThis as unknown as { __nyxtaCollabHub?: CollabHub };
export const collabHub = (globalForCollab.__nyxtaCollabHub ??= new CollabHub());
