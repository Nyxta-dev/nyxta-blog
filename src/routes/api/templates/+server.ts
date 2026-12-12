import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createCmsTemplate, listCmsTemplates } from '#lib/server/db';
import { getGitSyncStatus, syncTemplateToGit } from '#lib/server/gitSync';
import { normalizeTags } from '#lib/tags';
import {
	DEFAULT_TOPICS,
	defaultLicenseForType,
	isValidLicense,
	normalizeContentMeta,
	normalizeContentType,
	parseReviewInterval
} from '#lib/contentModel';

export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const templates = await listCmsTemplates();
	return json({ templates });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const name = String(body.name ?? '').trim();
	if (!name) error(400, 'Vorlagenname darf nicht leer sein');

	const type = normalizeContentType(body.type);
	const description = String(body.description ?? '');
	const topic = String(body.topic ?? DEFAULT_TOPICS[0]).trim() || DEFAULT_TOPICS[0];
	const tags = normalizeTags(body.tags);
	const reviewInterval = parseReviewInterval(body.review_interval)?.normalized ?? null;
	const license =
		typeof body.license === 'string' && body.license.trim()
			? body.license.trim()
			: defaultLicenseForType(type);
	if (!isValidLicense(license)) {
		error(400, `Ungültige Lizenzkennung „${license}“.`);
	}
	const meta = normalizeContentMeta(body.meta);
	const bodyMd = String(body.body_md ?? '');

	try {
		const template = await createCmsTemplate({
			slug: typeof body.slug === 'string' ? body.slug : undefined,
			name,
			description,
			type,
			topic,
			tags,
			review_interval: reviewInterval,
			license,
			meta,
			body_md: bodyMd
		});
		const templates = await listCmsTemplates();
		const gitSync = await syncTemplateToGit(template, { actor: locals.session.author_handle });
		return json({ template, templates, gitSync, gitSyncStatus: getGitSyncStatus() }, { status: 201 });
	} catch (err) {
		error(400, err instanceof Error ? err.message : 'Vorlage konnte nicht angelegt werden');
	}
};
