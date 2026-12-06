import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { completeOidcFlow } from '#lib/server/auth';

export const GET: RequestHandler = async ({ cookies, url }) => {
	const err = url.searchParams.get('error');
	if (err) {
		redirect(302, `/cms/login?error=${encodeURIComponent(err)}`);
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
