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
	const server = createMcpServer(token);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined,
		enableJsonResponse: true
	});
	try {
		await server.connect(transport);
		const response = await transport.handleRequest(request);
		response.headers.set('Cache-Control', 'no-store');
		return response;
	} catch (err) {
		console.warn('MCP-Anfrage fehlgeschlagen:', err instanceof Error ? err.message : err);
		return Response.json(
			{ jsonrpc: '2.0', error: { code: -32603, message: 'Interner Serverfehler' }, id: null },
			{ status: 500, headers: { 'Cache-Control': 'no-store' } }
		);
	} finally {
		await transport.close().catch(() => {});
		await server.close().catch(() => {});
	}
};
