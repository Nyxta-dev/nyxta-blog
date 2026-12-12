import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	deleteCmsTemplate,
	getCmsTemplateById,
	listCmsTemplates,
	updateCmsTemplate
} from '#lib/server/db';
import {
	buildGitTemplatePath,
	deleteTemplateFromGit,
	getGitSyncStatus,
	syncTemplateToGit
} from '#lib/server/gitSync';
import { normalizeTags } from '#lib/tags';
import {
	isValidLicense,
	normalizeContentMeta,
	normalizeContentType,
	parseReviewInterval
} from '#lib/contentModel';

function parseId(raw: string): number {
	const id = Number.parseInt(raw, 10);
	if (!Number.isFinite(id) || id < 1) error(400, 'Ungültige Vorlagen-ID');
	return id;
}

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	const existing = await getCmsTemplateById(id);
	if (!existing) error(404, 'Vorlage nicht gefunden');

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		error(400, 'Ungültiges JSON');
	}

	const license =
		typeof body.license === 'string' && body.license.trim() ? body.license.trim() : undefined;
	if (license && !isValidLicense(license)) {
		error(400, `Ungültige Lizenzkennung „${license}“.`);
	}

	const previousPath = buildGitTemplatePath(existing);
	try {
		const template = await updateCmsTemplate(id, {
			slug: typeof body.slug === 'string' ? body.slug : undefined,
			name: typeof body.name === 'string' ? body.name : undefined,
			description: typeof body.description === 'string' ? body.description : undefined,
			type: body.type !== undefined ? normalizeContentType(body.type) : undefined,
			topic: typeof body.topic === 'string' ? body.topic : undefined,
			tags: body.tags !== undefined ? normalizeTags(body.tags) : undefined,
			review_interval:
				body.review_interval !== undefined
					? parseReviewInterval(body.review_interval)?.normalized ?? null
					: undefined,
			license,
			meta: body.meta !== undefined ? normalizeContentMeta(body.meta) : undefined,
			body_md: typeof body.body_md === 'string' ? body.body_md : undefined
		});
		if (!template) error(404, 'Vorlage nicht gefunden');
		const templates = await listCmsTemplates();
		const gitSync = await syncTemplateToGit(template, {
			previousPath,
			actor: locals.session.author_handle
		});
		return json({ template, templates, gitSync, gitSyncStatus: getGitSyncStatus() });
	} catch (err) {
		if (err && typeof err === 'object' && 'status' in err) throw err;
		error(400, err instanceof Error ? err.message : 'Vorlage konnte nicht gespeichert werden');
	}
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
	if (!locals.session) error(401, 'Anmeldung erforderlich');
	const id = parseId(params.id);
	const existing = await getCmsTemplateById(id);
	if (!existing) error(404, 'Vorlage nicht gefunden');

	const deleted = await deleteCmsTemplate(id);
	if (!deleted) error(404, 'Vorlage nicht gefunden');

	const templates = await listCmsTemplates();
	const gitSync = await deleteTemplateFromGit(existing, {
		actor: locals.session.author_handle
	});
	return json({ deleted: true, templates, gitSync, gitSyncStatus: getGitSyncStatus() });
};
