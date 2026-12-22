import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { RequestHandler } from './$types';
import { resolveApiToken } from '#lib/server/auth';
import { createMcpServer } from '#lib/server/mcp';

/** Only a personal access token in the `Authorization` header counts here, never the CMS session. */
export const fallback: RequestHandler = async ({ request }) => {
	const token = await resolveApiToken(request);
	if (!token) {
		return new Response('Gültiges Zugriffstoken erforderlich', {
			status: 401,
			headers: { 'WWW-Authenticate': 'Bearer', 'Cache-Control': 'no-store' }
		});
	}
	// Stateless: there is no server-initiated stream (GET) and no session to end (DELETE).
	if (request.method !== 'POST') {
		return new Response(null, { status: 405, headers: { Allow: 'POST' } });
	}
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	await createMcpServer(token).connect(transport);
	const response = await transport.handleRequest(request);
	response.headers.set('Cache-Control', 'no-store');
	return response;
};
