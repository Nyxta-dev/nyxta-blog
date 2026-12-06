import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getAuthConfig, issueSession, verifyLocalLogin } from '$lib/server/auth';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.session) {
		redirect(302, '/cms');
	}
	const cfg = getAuthConfig();
	return {
		oidcEnabled: cfg.oidcEnabled,
		oidcProviderName: cfg.oidcProviderName,
		localEnabled: cfg.localEnabled,
		errorParam: url.searchParams.get('error') || ''
	};
};

export const actions: Actions = {
	local: async ({ request, cookies, url }) => {
		const data = await request.formData();
		const email = String(data.get('email') || '');
		const password = String(data.get('password') || '');

		const verified = verifyLocalLogin(email, password);
		if (!verified) {
			return fail(401, {
				error: 'Anmeldedaten stimmen nicht.',
				email
			});
		}

		await issueSession(cookies, url, {
			name: verified.name,
			handle: verified.handle,
			email: verified.email,
			source: 'local'
		});
		redirect(302, '/cms');
	}
};
