import Negotiator from 'negotiator';

const compressible = /^(?:text\/(?:html|markdown|plain)|application\/(?:rss\+)?xml|image\/svg\+xml)(?:;|$)/i;

// Called only for public, anonymous page requests and public file endpoints.
export function compressPublicResponse(request: Request, response: Response): Response {
	const { headers } = response;
	if (
		!['GET', 'HEAD'].includes(request.method) ||
		response.status !== 200 ||
		!compressible.test(headers.get('content-type') ?? '') ||
		/\b(?:private|no-store|no-transform)\b/i.test(headers.get('cache-control') ?? '') ||
		headers.has('set-cookie') || headers.has('content-disposition') ||
		headers.has('content-range') || headers.has('content-encoding') ||
		request.headers.has('authorization') || request.headers.has('range')
	) return response;

	headers.append('Vary', 'Accept-Encoding');
	const accepted = request.headers.get('accept-encoding');
	if (!accepted) return response;
	const negotiator = new Negotiator({ headers: { 'accept-encoding': accepted } });
	if (negotiator.encoding(['gzip', 'identity']) !== 'gzip') return response;

	// Stream the body so large Markdown exports and SSR do not have to be buffered.
	headers.set('Content-Encoding', 'gzip');
	headers.delete('Content-Length');
	const etag = headers.get('ETag');
	if (etag && !etag.startsWith('W/')) headers.set('ETag', 'W/' + etag);
	const body = request.method === 'HEAD' ? null : response.body?.pipeThrough(new CompressionStream('gzip'));
	return new Response(body, { status: response.status, headers });
}
