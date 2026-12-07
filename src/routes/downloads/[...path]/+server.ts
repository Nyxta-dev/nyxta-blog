import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getRepoAsset } from '#lib/server/db';
import { isManagedGitAssetPath } from '#lib/server/gitMarkdown';

export const GET: RequestHandler = async ({ params }) => {
	const relPath = `downloads/${params.path}`;
	if (!isManagedGitAssetPath(relPath)) {
		error(400, 'Ungültiger Download-Pfad');
	}
	const asset = await getRepoAsset(relPath);
	if (!asset) {
		error(404, 'Download-Datei nicht gefunden');
	}
	const filename = relPath.split('/').pop() || 'download';
	return new Response(new Uint8Array(asset.data), {
		headers: {
			'Content-Type': asset.mime_type,
			'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
			'Cache-Control': 'public, max-age=3600',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'; sandbox"
		}
	});
};
