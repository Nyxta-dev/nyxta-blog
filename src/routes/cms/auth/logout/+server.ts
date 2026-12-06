import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { clearSession } from '$lib/server/auth';

export const POST: RequestHandler = async ({ cookies }) => {
	await clearSession(cookies);
	redirect(302, '/cms/login');
};
