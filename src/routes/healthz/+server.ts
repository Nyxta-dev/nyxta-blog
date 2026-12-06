import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { checkDatabaseHealth, getDbMode } from '$lib/server/db';

export const GET: RequestHandler = async () => {
	try {
		await checkDatabaseHealth();
		return json({ status: 'ok', db: getDbMode() });
	} catch {
		return json({ status: 'error', db: getDbMode() }, { status: 503 });
	}
};
