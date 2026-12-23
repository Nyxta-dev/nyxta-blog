import crypto from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import {
	createApiToken,
	createSession,
	deleteSession,
	getApiTokenByHash,
	getSession,
	type ApiTokenRecord,
	type ApiTokenScope,
	type SessionRecord
} from './db';
import { hasAllowedOidcGroup } from './security';

const SESSION_COOKIE = 'nyxta_blog_session';
const OIDC_STATE_COOKIE = 'nyxta_blog_oidc';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const API_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const OIDC_CLOCK_SKEW_SECONDS = 60;

export interface PublicSession {
	author_name: string;
	author_handle: string;
}

export function toPublicSession(session: SessionRecord | null): PublicSession | null {
	if (!session) return null;
	return {
		author_name: session.author_name,
		author_handle: session.author_handle
	};
}

export interface AuthConfig {
	oidcEnabled: boolean;
	oidcIssuer: string;
	oidcClientId: string;
	oidcClientSecret: string;
	oidcProviderName: string;
	oidcAllowedGroups: string[];
	publicSiteUrl: string;
}

export function getAuthConfig(): AuthConfig {
	const oidcIssuer = (process.env.OIDC_ISSUER || '').replace(/\/+$/, '');
	const oidcClientId = process.env.OIDC_CLIENT_ID || '';
	const oidcClientSecret = process.env.OIDC_CLIENT_SECRET || '';
	const oidcEnabled = Boolean(oidcIssuer && oidcClientId && oidcClientSecret);
	const allowedRaw = process.env.OIDC_ALLOWED_GROUPS || 'nyxta-blog,cozystack-cluster-admin';
	const oidcAllowedGroups = allowedRaw
		.split(',')
		.map((g) => g.trim())
		.filter(Boolean);

	return {
		oidcEnabled,
		oidcIssuer,
		oidcClientId,
		oidcClientSecret,
		oidcProviderName: process.env.OIDC_PROVIDER_NAME || 'Nyxta',
		oidcAllowedGroups,
		publicSiteUrl: (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || 'http://localhost:5173').replace(
			/\/+$/,
			''
		)
	};
}

function getSessionSecret(): string {
	const secret = process.env.SESSION_SECRET;
	if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
		throw new Error('SESSION_SECRET must be set to at least 32 characters in production');
	}
	return secret || 'dev-session-secret';
}

function hashToken(token: string): string {
	return crypto.createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

function isSecureCookie(url: URL): boolean {
	return url.protocol === 'https:' || process.env.NODE_ENV === 'production';
}

export async function issueSession(
	cookies: Cookies,
	url: URL,
	author: { name: string; handle: string; email: string; source: 'oidc' }
): Promise<SessionRecord> {
	const rawToken = crypto.randomBytes(32).toString('base64url');
	const hashed = hashToken(rawToken);
	const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
	const record: SessionRecord = {
		id: hashed,
		author_name: author.name,
		author_handle: author.handle,
		author_email: author.email,
		auth_source: author.source,
		expires_at: expiresAt
	};
	await createSession(record);

	cookies.set(SESSION_COOKIE, rawToken, {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureCookie(url),
		maxAge: Math.floor(SESSION_TTL_MS / 1000)
	});
	return record;
}

export async function resolveSession(cookies: Cookies): Promise<SessionRecord | null> {
	const raw = cookies.get(SESSION_COOKIE);
	if (!raw) return null;
	return getSession(hashToken(raw));
}

export async function clearSession(cookies: Cookies): Promise<void> {
	const raw = cookies.get(SESSION_COOKIE);
	if (raw) {
		await deleteSession(hashToken(raw));
	}
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

/** Creates a personal access token for `/mcp`. The raw token is returned once and never stored. */
export async function issueApiToken(
	owner: PublicSession,
	name: string,
	scope: ApiTokenScope = 'comments'
): Promise<{ token: string; record: ApiTokenRecord }> {
	const token = `nyxta_${crypto.randomBytes(32).toString('base64url')}`;
	const now = Date.now();
	const record: ApiTokenRecord = {
		id: crypto.randomBytes(8).toString('hex'),
		scope,
		token_hash: hashToken(token),
		name,
		author_name: owner.author_name,
		author_handle: owner.author_handle,
		created_at: new Date(now).toISOString(),
		expires_at: new Date(now + API_TOKEN_TTL_MS).toISOString()
	};
	await createApiToken(record);
	return { token, record };
}

export async function resolveApiToken(request: Request): Promise<ApiTokenRecord | null> {
	const match = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '');
	return match ? getApiTokenByHash(hashToken(match[1])) : null;
}

function constantTimeEquals(a: string, b: string): boolean {
	const ab = Buffer.from(a, 'utf-8');
	const bb = Buffer.from(b, 'utf-8');
	if (ab.length !== bb.length) return false;
	return crypto.timingSafeEqual(ab, bb);
}

export interface OidcStatePayload {
	state: string;
	verifier: string;
	nonce: string;
}

export function signOidcState(payload: OidcStatePayload): string {
	const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
	const sig = crypto
		.createHmac('sha256', getSessionSecret())
		.update(`oidc-state:${encoded}`)
		.digest('base64url');
	return `${encoded}.${sig}`;
}

export function verifyOidcState(raw: string): OidcStatePayload | null {
	const dot = raw.indexOf('.');
	if (dot <= 0 || dot !== raw.lastIndexOf('.')) return null;
	const encoded = raw.slice(0, dot);
	const sig = raw.slice(dot + 1);
	if (!encoded || !sig) return null;

	const expected = crypto
		.createHmac('sha256', getSessionSecret())
		.update(`oidc-state:${encoded}`)
		.digest('base64url');
	if (!constantTimeEquals(expected, sig)) return null;

	try {
		const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as unknown;
		if (!parsed || typeof parsed !== 'object') return null;
		const rec = parsed as Record<string, unknown>;
		if (
			typeof rec.state !== 'string' ||
			typeof rec.verifier !== 'string' ||
			typeof rec.nonce !== 'string' ||
			!rec.state ||
			!rec.verifier ||
			!rec.nonce
		) {
			return null;
		}
		return { state: rec.state, verifier: rec.verifier, nonce: rec.nonce };
	} catch {
		return null;
	}
}

interface OidcDiscovery {
	authorization_endpoint: string;
	token_endpoint: string;
	userinfo_endpoint?: string;
}

function isAllowedOidcEndpoint(raw: unknown): raw is string {
	if (typeof raw !== 'string' || !raw.trim()) return false;
	try {
		const parsed = new URL(raw);
		if (parsed.protocol === 'https:') return true;
		if (
			process.env.NODE_ENV !== 'production' &&
			parsed.protocol === 'http:' &&
			(parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
		) {
			return true;
		}
	} catch {}
	return false;
}

let cachedDiscovery: { issuer: string; data: OidcDiscovery; fetchedAt: number } | null = null;

async function fetchOidcDiscovery(issuer: string): Promise<OidcDiscovery> {
	if (!isAllowedOidcEndpoint(issuer)) {
		throw new Error('OIDC issuer must use HTTPS');
	}
	if (
		cachedDiscovery &&
		cachedDiscovery.issuer === issuer &&
		Date.now() - cachedDiscovery.fetchedAt < 5 * 60_000
	) {
		return cachedDiscovery.data;
	}
	const res = await fetch(`${issuer}/.well-known/openid-configuration`, {
		redirect: 'error',
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) {
		throw new Error(`OIDC discovery failed (${res.status})`);
	}
	const data = (await res.json()) as OidcDiscovery;
	if (
		!isAllowedOidcEndpoint(data.authorization_endpoint) ||
		!isAllowedOidcEndpoint(data.token_endpoint) ||
		(data.userinfo_endpoint !== undefined && !isAllowedOidcEndpoint(data.userinfo_endpoint))
	) {
		throw new Error('OIDC discovery returned invalid endpoints');
	}
	cachedDiscovery = { issuer, data, fetchedAt: Date.now() };
	return data;
}

function base64urlSha256(input: string): string {
	return crypto.createHash('sha256').update(input).digest('base64url');
}

function decodeJwtPayload(jwt: string): Record<string, unknown> | null {
	const parts = jwt.split('.');
	if (parts.length !== 3 || !parts[1]) return null;
	try {
		const json = Buffer.from(parts[1], 'base64url').toString('utf-8');
		const parsed = JSON.parse(json) as unknown;
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null;
	} catch {
		return null;
	}
}

export function validateIdTokenClaims(
	claims: Record<string, unknown>,
	expected: { issuer: string; clientId: string; nonce: string; nowMs?: number }
): { ok: true } | { ok: false; code: string } {
	const iss = typeof claims.iss === 'string' ? claims.iss.replace(/\/+$/, '') : '';
	if (!iss || iss !== expected.issuer.replace(/\/+$/, '')) {
		return { ok: false, code: 'issuer_mismatch' };
	}

	const aud = Array.isArray(claims.aud)
		? claims.aud.map(String)
		: typeof claims.aud === 'string' && claims.aud
			? [claims.aud]
			: [];
	if (aud.length === 0 || !aud.includes(expected.clientId)) {
		return { ok: false, code: 'audience_mismatch' };
	}

	if (typeof claims.nonce !== 'string' || !constantTimeEquals(claims.nonce, expected.nonce)) {
		return { ok: false, code: 'nonce_mismatch' };
	}

	const exp = typeof claims.exp === 'number' ? claims.exp : Number.NaN;
	const nowSec = Math.floor((expected.nowMs ?? Date.now()) / 1000);
	if (!Number.isFinite(exp) || exp + OIDC_CLOCK_SKEW_SECONDS <= nowSec) {
		return { ok: false, code: 'token_expired' };
	}

	return { ok: true };
}

export async function startOidcFlow(cookies: Cookies, url: URL): Promise<string> {
	const cfg = getAuthConfig();
	if (!cfg.oidcEnabled) {
		throw new Error('OIDC is not configured');
	}
	const discovery = await fetchOidcDiscovery(cfg.oidcIssuer);
	const state = crypto.randomBytes(24).toString('base64url');
	const verifier = crypto.randomBytes(32).toString('base64url');
	const nonce = crypto.randomBytes(16).toString('base64url');
	const redirectUri = `${cfg.publicSiteUrl}/cms/auth/callback`;

	cookies.set(OIDC_STATE_COOKIE, signOidcState({ state, verifier, nonce }), {
		path: '/cms/auth',
		httpOnly: true,
		sameSite: 'lax',
		secure: isSecureCookie(url),
		maxAge: 600
	});

	const params = new URLSearchParams({
		response_type: 'code',
		client_id: cfg.oidcClientId,
		redirect_uri: redirectUri,
		scope: 'openid profile email groups',
		state,
		nonce,
		code_challenge: base64urlSha256(verifier),
		code_challenge_method: 'S256'
	});
	return `${discovery.authorization_endpoint}?${params.toString()}`;
}

export async function completeOidcFlow(
	cookies: Cookies,
	url: URL,
	code: string,
	state: string
): Promise<{ ok: true; session: SessionRecord } | { ok: false; error: string }> {
	const cfg = getAuthConfig();
	if (!cfg.oidcEnabled) return { ok: false, error: 'oidc_unavailable' };

	const savedRaw = cookies.get(OIDC_STATE_COOKIE);
	cookies.delete(OIDC_STATE_COOKIE, { path: '/cms/auth' });
	if (!savedRaw) return { ok: false, error: 'state_expired' };

	const saved = verifyOidcState(savedRaw);
	if (!saved) {
		return { ok: false, error: 'invalid_state' };
	}

	if (!constantTimeEquals(saved.state, state)) {
		return { ok: false, error: 'state_mismatch' };
	}

	let discovery: OidcDiscovery;
	try {
		discovery = await fetchOidcDiscovery(cfg.oidcIssuer);
	} catch {
		return { ok: false, error: 'oidc_unavailable' };
	}
	const redirectUri = `${cfg.publicSiteUrl}/cms/auth/callback`;

	let tokenRes: Response;
	try {
		tokenRes = await fetch(discovery.token_endpoint, {
			method: 'POST',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
			redirect: 'error',
			signal: AbortSignal.timeout(10_000),
			body: new URLSearchParams({
				grant_type: 'authorization_code',
				code,
				redirect_uri: redirectUri,
				client_id: cfg.oidcClientId,
				client_secret: cfg.oidcClientSecret,
				code_verifier: saved.verifier
			})
		});
	} catch {
		return { ok: false, error: 'token_exchange_failed' };
	}

	if (!tokenRes.ok) {
		return { ok: false, error: 'token_exchange_failed' };
	}

	const tokenData = (await tokenRes.json().catch(() => ({}))) as {
		access_token?: string;
		id_token?: string;
	};
	if (typeof tokenData.id_token !== 'string' || !tokenData.id_token) {
		return { ok: false, error: 'invalid_id_token' };
	}

	const idClaims = decodeJwtPayload(tokenData.id_token);
	if (!idClaims) {
		return { ok: false, error: 'invalid_id_token' };
	}

	const claimCheck = validateIdTokenClaims(idClaims, {
		issuer: cfg.oidcIssuer,
		clientId: cfg.oidcClientId,
		nonce: saved.nonce
	});
	if (!claimCheck.ok) {
		return { ok: false, error: claimCheck.code };
	}

	let userInfo: Record<string, unknown> = {};
	if (tokenData.access_token && discovery.userinfo_endpoint) {
		try {
			const uiRes = await fetch(discovery.userinfo_endpoint, {
				headers: { Authorization: `Bearer ${tokenData.access_token}` },
				redirect: 'error',
				signal: AbortSignal.timeout(10_000)
			});
			if (uiRes.ok) {
				const parsedUi = (await uiRes.json().catch(() => null)) as unknown;
				if (parsedUi && typeof parsedUi === 'object' && !Array.isArray(parsedUi)) {
					userInfo = parsedUi as Record<string, unknown>;
				}
			}
		} catch {}
	}

	const merged = { ...idClaims, ...userInfo };
	const rawGroups = Array.isArray(merged.groups) ? merged.groups.map(String) : [];

	if (!hasAllowedOidcGroup(rawGroups, cfg.oidcAllowedGroups)) {
		return { ok: false, error: 'group_denied' };
	}

	const email = String(merged.email || merged.preferred_username || 'autor@nyxta.dev');
	const name = String(merged.name || merged.preferred_username || email.split('@')[0]);
	const handle = String(merged.preferred_username || email.split('@')[0]);

	const session = await issueSession(cookies, url, {
		name,
		handle,
		email,
		source: 'oidc'
	});
	return { ok: true, session };
}
