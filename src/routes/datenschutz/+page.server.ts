import type { PageServerLoad } from './$types';
import { getLegalConfig } from '#lib/server/legal';

export const load: PageServerLoad = async () => {
	return {
		legal: getLegalConfig()
	};
};
