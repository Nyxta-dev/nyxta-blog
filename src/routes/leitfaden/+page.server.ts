import type { PageServerLoad } from './$types';
import { loadSectionOverview } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) =>
	loadSectionOverview('leitfaden', url, { includeHidden: Boolean(locals.session), setHeaders });
