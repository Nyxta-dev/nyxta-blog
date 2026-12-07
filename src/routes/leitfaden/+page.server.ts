import type { PageServerLoad } from './$types';
import { loadSectionOverview } from '#lib/server/contentPage';

export const load: PageServerLoad = async ({ url }) => loadSectionOverview('leitfaden', url);
