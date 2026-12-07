import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { completeOidcFlow } from '#lib/server/auth';

export const GET: RequestHandler = async ({ cookies, url }) => {
	const err = url.searchParams.get('error');
	if (err) {
		const safeCode = err === 'access_denied' ? 'access_denied' : 'oidc_unavailable';
		redirect(302, `/cms/login?error=${safeCode}`);
	}
	const code = url.searchParams.get('code') || '';
	const state = url.searchParams.get('state') || '';
	if (!code || !state) {
		redirect(302, '/cms/login?error=missing_code');
	}

	const result = await completeOidcFlow(cookies, url, code, state);
	if (!result.ok) {
		redirect(302, `/cms/login?error=${encodeURIComponent(result.error)}`);
	}
	redirect(302, '/cms');
};
