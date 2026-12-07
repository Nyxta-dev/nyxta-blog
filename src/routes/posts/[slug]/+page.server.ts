import type { PageServerLoad } from './$types';
import { loadContentDetail } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ params, locals, url, setHeaders }) =>
	loadContentDetail({
		slug: params.slug,
		expectedType: 'beitrag',
		includeDrafts: Boolean(locals.session),
		url,
		setHeaders
	});
