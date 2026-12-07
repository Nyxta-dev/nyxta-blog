import type { PageServerLoad } from './$types';
import { getUmamiConfig } from '#lib/server/analytics';
import { getLegalConfig } from '#lib/server/legal';

export const load: PageServerLoad = async () => {
	return {
		legal: getLegalConfig(),
		analyticsConfigured: getUmamiConfig() !== null
	};
};
