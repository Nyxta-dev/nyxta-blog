import crypto from 'node:crypto';
import type { Cookies } from '@sveltejs/kit';
import { createSession, deleteSession, getSession, type SessionRecord } from './db';
import { hasAllowedOidcGroup } from './security';

const SESSION_COOKIE = 'nyxta_blog_session';
const OIDC_STATE_COOKIE = 'nyxta_blog_oidc';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export interface AuthConfig {
	oidcEnabled: boolean;
	oidcOnly: boolean;
	oidcIssuer: string;
	oidcClientId: string;
	oidcClientSecret: string;
	oidcProviderName: string;
	oidcAllowedGroups: string[];
	localEnabled: boolean;
	publicSiteUrl: string;
}

export function getAuthConfig(): AuthConfig {
	const oidcIssuer = (process.env.OIDC_ISSUER || '').replace(/\/+$/, '');
	const oidcClientId = process.env.OIDC_CLIENT_ID || '';
	const oidcClientSecret = process.env.OIDC_CLIENT_SECRET || '';
	const oidcEnabled = Boolean(oidcIssuer && oidcClientId && oidcClientSecret);
	const oidcOnly = process.env.OIDC_ONLY === 'true' && oidcEnabled;
	const localEnabled =
		!oidcOnly && Boolean(process.env.LOCAL_ADMIN_PASSWORD || process.env.NODE_ENV !== 'production');
	const allowedRaw = process.env.OIDC_ALLOWED_GROUPS || 'nyxta-blog,cozystack-cluster-admin';
	const oidcAllowedGroups = allowedRaw
		.split(',')
		.map((g) => g.trim())
		.filter(Boolean);

	return {
		oidcEnabled,
		oidcOnly,
		oidcIssuer,
		oidcClientId,
		oidcClientSecret,
		oidcProviderName: process.env.OIDC_PROVIDER_NAME || 'Nyxta',
		oidcAllowedGroups,
		localEnabled,
		publicSiteUrl: (process.env.PUBLIC_SITE_URL || process.env.ORIGIN || 'http://localhost:5173').replace(
			/\/+$/,
			''
		)
	};
}

function hashToken(token: string): string {
	const secret = process.env.SESSION_SECRET;
	if (process.env.NODE_ENV === 'production' && (!secret || secret.length < 32)) {
		throw new Error('SESSION_SECRET must be set to at least 32 characters in production');
	}
	return crypto.createHmac('sha256', secret || 'dev-session-secret').update(token).digest('hex');
}

function isSecureCookie(url: URL): boolean {
	return url.protocol === 'https:' || process.env.NODE_ENV === 'production';
}

export async function issueSession(
	cookies: Cookies,
	url: URL,
	author: { name: string; handle: string; email: string; source: 'oidc' | 'local' }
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

function constantTimeEquals(a: string, b: string): boolean {
	const ab = Buffer.from(a, 'utf-8');
	const bb = Buffer.from(b, 'utf-8');
	if (ab.length !== bb.length) return false;
	return crypto.timingSafeEqual(ab, bb);
}

export function verifyLocalLogin(
	email: string,
	password: string
): { name: string; handle: string; email: string } | null {
	const cfg = getAuthConfig();
	if (!cfg.localEnabled) return null;
	const expectedPassword =
		process.env.LOCAL_ADMIN_PASSWORD || (process.env.NODE_ENV === 'production' ? '' : 'changeme-dev');
	if (!expectedPassword) return null;
	const expectedEmail = (process.env.LOCAL_ADMIN_EMAIL || 'cedric@nyxta.dev').trim().toLowerCase();
	const expectedName = process.env.LOCAL_ADMIN_NAME || 'Cedric Selkmann';
	const expectedHandle = process.env.LOCAL_ADMIN_HANDLE || expectedEmail.split('@')[0] || 'autor';

	if (
		constantTimeEquals(email.trim().toLowerCase(), expectedEmail) &&
		constantTimeEquals(password, expectedPassword)
	) {
		return { name: expectedName, handle: expectedHandle, email: expectedEmail };
	}
	return null;
}

interface OidcDiscovery {
	authorization_endpoint: string;
	token_endpoint: string;
	userinfo_endpoint?: string;
}

let cachedDiscovery: { issuer: string; data: OidcDiscovery; fetchedAt: number } | null = null;

async function fetchOidcDiscovery(issuer: string): Promise<OidcDiscovery> {
	if (
		cachedDiscovery &&
		cachedDiscovery.issuer === issuer &&
		Date.now() - cachedDiscovery.fetchedAt < 5 * 60_000
	) {
		return cachedDiscovery.data;
	}
	const res = await fetch(`${issuer}/.well-known/openid-configuration`);
	if (!res.ok) {
		throw new Error(`OIDC discovery failed (${res.status})`);
	}
	const data = (await res.json()) as OidcDiscovery;
	cachedDiscovery = { issuer, data, fetchedAt: Date.now() };
	return data;
}

function base64urlSha256(input: string): string {
	return crypto.createHash('sha256').update(input).digest('base64url');
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
	const parts = jwt.split('.');
	if (parts.length < 2) return {};
	const json = Buffer.from(parts[1], 'base64url').toString('utf-8');
	return JSON.parse(json) as Record<string, unknown>;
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

	cookies.set(OIDC_STATE_COOKIE, JSON.stringify({ state, verifier, nonce }), {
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
	if (!cfg.oidcEnabled) return { ok: false, error: 'OIDC ist nicht eingerichtet.' };

	const savedRaw = cookies.get(OIDC_STATE_COOKIE);
	cookies.delete(OIDC_STATE_COOKIE, { path: '/cms/auth' });
	if (!savedRaw) return { ok: false, error: 'Anmelde-Sitzung abgelaufen. Bitte erneut starten.' };

	let saved: { state: string; verifier: string; nonce: string };
	try {
		saved = JSON.parse(savedRaw);
	} catch {
		return { ok: false, error: 'Ungültiger OIDC-Status.' };
	}

	if (!constantTimeEquals(saved.state, state)) {
		return { ok: false, error: 'OIDC-State stimmt nicht überein.' };
	}

	const discovery = await fetchOidcDiscovery(cfg.oidcIssuer);
	const redirectUri = `${cfg.publicSiteUrl}/cms/auth/callback`;

	const tokenRes = await fetch(discovery.token_endpoint, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'authorization_code',
			code,
			redirect_uri: redirectUri,
			client_id: cfg.oidcClientId,
			client_secret: cfg.oidcClientSecret,
			code_verifier: saved.verifier
		})
	});

	if (!tokenRes.ok) {
		return { ok: false, error: `Token-Austausch fehlgeschlagen (${tokenRes.status}).` };
	}

	const tokenData = (await tokenRes.json()) as { access_token?: string; id_token?: string };
	const idClaims = tokenData.id_token ? decodeJwtPayload(tokenData.id_token) : {};
	if (tokenData.id_token) {
		if (idClaims.iss && String(idClaims.iss).replace(/\/+$/, '') !== cfg.oidcIssuer) {
			return { ok: false, error: 'OIDC-Issuer stimmt nicht überein.' };
		}
		const aud = Array.isArray(idClaims.aud) ? idClaims.aud.map(String) : idClaims.aud ? [String(idClaims.aud)] : [];
		if (aud.length > 0 && !aud.includes(cfg.oidcClientId)) {
			return { ok: false, error: 'OIDC-Audience stimmt nicht überein.' };
		}
		if (!idClaims.nonce || !constantTimeEquals(String(idClaims.nonce), saved.nonce)) {
			return { ok: false, error: 'OIDC-Nonce stimmt nicht überein.' };
		}
	}

	let userInfo: Record<string, unknown> = {};
	if (tokenData.access_token && discovery.userinfo_endpoint) {
		const uiRes = await fetch(discovery.userinfo_endpoint, {
			headers: { Authorization: `Bearer ${tokenData.access_token}` }
		});
		if (uiRes.ok) {
			userInfo = (await uiRes.json()) as Record<string, unknown>;
		}
	}

	const merged = { ...idClaims, ...userInfo };
	const rawGroups = Array.isArray(merged.groups) ? merged.groups.map(String) : [];

	if (!hasAllowedOidcGroup(rawGroups, cfg.oidcAllowedGroups)) {
		return {
			ok: false,
			error: 'Dein Konto gehört nicht zur berechtigten Redaktions-Gruppe.'
		};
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
