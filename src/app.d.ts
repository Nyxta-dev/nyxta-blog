import type { SessionRecord } from '$lib/server/db';

declare global {
	namespace App {
		interface Locals {
			session: SessionRecord | null;
		}
	}
}

export {};
