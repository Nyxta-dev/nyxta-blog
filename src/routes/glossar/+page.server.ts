import type { PageServerLoad } from './$types';
import { loadGlossaryOverview } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) =>
	loadGlossaryOverview(url, { includeHidden: Boolean(locals.session), setHeaders });
