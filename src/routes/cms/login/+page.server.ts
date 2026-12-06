import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getAuthConfig } from '#lib/server/auth';

const KNOWN_ERROR_MESSAGES: Record<string, string> = {
	oidc_unavailable: 'Die Anmeldung über Nyxta ist aktuell nicht erreichbar. Bitte später erneut versuchen.',
	missing_code: 'Anmeldung abgebrochen oder unvollständig. Bitte erneut versuchen.',
	access_denied: 'Die Anmeldung wurde abgebrochen.'
};

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.session) {
		redirect(302, '/cms');
	}
	const cfg = getAuthConfig();
	const rawError = url.searchParams.get('error')?.trim() || '';
	const errorMessage = rawError ? KNOWN_ERROR_MESSAGES[rawError] || rawError : '';
	return {
		oidcEnabled: cfg.oidcEnabled,
		oidcProviderName: cfg.oidcProviderName,
		errorMessage
	};
};
