import type { PageServerLoad } from './$types';
import { getContactConfig } from '#lib/server/legal';

export const load: PageServerLoad = async () => {
	return {
		contact: getContactConfig()
	};
};
