import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { startOidcFlow } from '#lib/server/auth';

export const GET: RequestHandler = async ({ cookies, url }) => {
	let target: string;
	try {
		target = await startOidcFlow(cookies, url);
	} catch {
		redirect(302, '/cms/login?error=oidc_unavailable');
	}
	redirect(302, target, { external: true });
};
