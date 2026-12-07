import type { RequestHandler } from './$types';
import {
	fetchUmamiScript,
	getUmamiConfig,
	requestDeclinesTracking
} from '#lib/server/analytics';

export const GET: RequestHandler = async ({ request }) => {
	const config = getUmamiConfig();
	if (!config) {
		return new Response('Not Found', { status: 404 });
	}

	if (requestDeclinesTracking(request.headers)) {
		return new Response(null, {
			status: 204,
			headers: {
				'Cache-Control': 'private, no-store',
				Vary: 'DNT, Sec-GPC'
			}
		});
	}

	const result = await fetchUmamiScript(config);
	if (!result.ok) {
		return new Response('// analytics temporarily unavailable', {
			status: result.status,
			headers: {
				'Content-Type': 'application/javascript; charset=utf-8',
				'Cache-Control': 'no-store'
			}
		});
	}

	return new Response(result.body, {
		status: 200,
		headers: {
			'Content-Type': 'application/javascript; charset=utf-8',
			'Cache-Control': 'public, max-age=3600',
			Vary: 'DNT, Sec-GPC'
		}
	});
};
