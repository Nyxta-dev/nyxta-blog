import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getAuthConfig } from '#lib/server/auth';

const KNOWN_ERROR_MESSAGES: Record<string, string> = {
	oidc_unavailable: 'Die Anmeldung über Nyxta ist aktuell nicht erreichbar. Bitte später erneut versuchen.',
	missing_code: 'Anmeldung abgebrochen oder unvollständig. Bitte erneut versuchen.',
	access_denied: 'Die Anmeldung wurde abgebrochen.',
	state_expired: 'Anmelde-Sitzung abgelaufen. Bitte erneut starten.',
	invalid_state: 'Ungültiger OIDC-Status. Bitte erneut starten.',
	state_mismatch: 'OIDC-State stimmt nicht überein. Bitte erneut versuchen.',
	token_exchange_failed: 'Token-Austausch mit dem Anmeldedienst fehlgeschlagen.',
	invalid_id_token: 'Ungültige Anmeldeantwort vom Identitätsanbieter.',
	issuer_mismatch: 'OIDC-Issuer stimmt nicht überein.',
	audience_mismatch: 'OIDC-Audience stimmt nicht überein.',
	nonce_mismatch: 'OIDC-Nonce stimmt nicht überein. Bitte erneut versuchen.',
	token_expired: 'Anmelde-Token ist abgelaufen. Bitte erneut versuchen.',
	group_denied: 'Dein Konto gehört nicht zur berechtigten Redaktions-Gruppe.'
};

const GENERIC_ERROR_MESSAGE = 'Die Anmeldung ist fehlgeschlagen. Bitte erneut versuchen.';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.session) {
		redirect(302, '/cms');
	}
	const cfg = getAuthConfig();
	const rawError = url.searchParams.get('error')?.trim() || '';
	const errorMessage = rawError
		? Object.prototype.hasOwnProperty.call(KNOWN_ERROR_MESSAGES, rawError)
			? KNOWN_ERROR_MESSAGES[rawError]
			: GENERIC_ERROR_MESSAGE
		: '';
	return {
		oidcEnabled: cfg.oidcEnabled,
		oidcProviderName: cfg.oidcProviderName,
		errorMessage
	};
};
