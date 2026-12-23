import type { Folder } from '#lib/folders';
import { collabHub, type ConnectorField } from './collab';
import {
	publishPostDraftRevision,
	savePostDraftRevision,
	updatePost,
	type Post,
	type PostInput
} from './db';
import {
	buildGitDraftRevisionPath,
	buildGitPostPath,
	syncPostToGit,
	type GitSyncResult
} from './gitSync';

/**
 * Saves changes to a post for the CMS and the connector: picks live version or update draft,
 * syncs to Git and informs open editors. Returns null if the post no longer exists.
 */
export async function savePostChanges(
	before: Post,
	folders: Folder[],
	input: Partial<PostInput>,
	options: {
		actor: { author_name: string; author_handle: string };
		draftAction?: 'save' | 'publish';
		autosave?: boolean;
		direct?: boolean;
		connectorFields?: ConnectorField[];
	}
): Promise<{ post: Post; gitSync: GitSyncResult | { skipped: true; reason: string } } | null> {
	const { actor, draftAction } = options;
	const previousPath = buildGitPostPath(before, folders);
	const previousDraftPath = buildGitDraftRevisionPath(before, folders);
	const unpublishing =
		before.status === 'published' &&
		input.status !== undefined &&
		input.status !== 'published' &&
		draftAction !== 'save' &&
		draftAction !== 'publish';

	// Fail-safe: edits to a published post go into `draft_revision` unless explicitly published,
	// unpublished to draft/review, or marked as a direct structural update (e.g. sidebar folder drag).
	const asDraftRevision =
		before.status === 'published' &&
		draftAction !== 'publish' &&
		!unpublishing &&
		!options.direct &&
		(draftAction === 'save' || input.status === undefined || input.status === 'published');
	const publishing = draftAction === 'publish' && before.status === 'published';

	const post = asDraftRevision
		? await savePostDraftRevision(before.id, input, actor.author_handle)
		: publishing
			? await publishPostDraftRevision(before.id, input)
			: await updatePost(before.id, input);
	if (!post) return null;

	const gitSync =
		options.autosave && !publishing
			? { skipped: true as const, reason: 'autosave' }
			: await syncPostToGit(post, folders, {
					...(asDraftRevision ? { draftRevisionOnly: true } : { previousPath }),
					previousDraftPath,
					actor: actor.author_handle
				});
	collabHub.notifySaved(post, actor.author_name, options.connectorFields);
	return { post, gitSync };
}
