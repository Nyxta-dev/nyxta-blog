import type { PageServerLoad } from './$types';
import { loadSectionOverview } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) =>
	loadSectionOverview('vorlage', url, { includeHidden: Boolean(locals.session), setHeaders });
