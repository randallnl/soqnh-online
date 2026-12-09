import { useEffect, useRef, useState } from "react";
import { Form, Link, redirect, useActionData, useFetcher, useNavigation } from "react-router";
import { z } from "zod";

import type { Route } from "./+types/post-detail";
import { Icon } from "~/components/icon";
import { CommentThread } from "~/components/comment-thread";
import { IdentityAvatar } from "~/components/identity-avatar";
import { MentionText, MentionTextarea, type MentionTarget } from "~/components/mention-textarea";
import { SupportButton } from "~/components/support-button";
import { requireAuthenticatedUser } from "~/lib/auth.server";
import { requireSameOrigin } from "~/lib/http.server";
import { routeSectionForDatabase, sectionDefinitions } from "~/lib/content";
import { eventPostIdSchema } from "~/lib/event-review";
import { formatEventDateTime } from "~/lib/events";
import { imageUploadAccept, mediaUrl } from "~/lib/media";
import { deleteContentImage, ImageUploadError, requireUploadRequestSize, uploadIdentityImage } from "~/lib/media.server";
import { sendMentionNotificationEmails, sendSupportNotificationEmail } from "~/lib/notification-email.server";
import { ensureSubmissionId } from "~/lib/submission.client";
import { archivePost, deleteCommunityUpdate, getPostById, PostMutationError } from "~/models/posts.server";
import { EventMutationError, removeEvent } from "~/models/events.server";
import { archiveComment, CommentMutationError, createComment, listPostComments, updateComment } from "~/models/comments.server";
import { InteractionMutationError, listMentionableMembers, togglePostSupport } from "~/models/interactions.server";
import { listVisibleMembers } from "~/models/profiles.server";
import { listVisibleOrganizations } from "~/models/organizations.server";
import { SubmissionInProgressError } from "~/models/submissions.server";

const optionalSubmissionId = z.preprocess((value) => typeof value === "string" && value.trim() ? value.trim() : null, z.string().uuid().nullable());

const actionSchema = z.discriminatedUnion("intent", [
	z.object({ intent: z.literal("event-boost"), postId: eventPostIdSchema, boosted: z.enum(["0", "1"]) }),
	z.object({ intent: z.literal("event-cover"), postId: eventPostIdSchema, imageUrl: z.string().trim().pipe(z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(2048)])) }),
	z.object({ intent: z.literal("archive-post"), postId: z.string().uuid() }),
	z.object({ intent: z.literal("delete-update"), postId: z.string().uuid() }),
	z.object({ intent: z.literal("remove-event"), postId: eventPostIdSchema }),
	z.object({ intent: z.literal("toggle-support"), postId: z.string().uuid() }),
	z.object({ intent: z.literal("create-comment"), postId: z.string().uuid(), parentCommentId: z.preprocess((value) => typeof value === "string" && value ? value : null, z.string().uuid().nullable()), body: z.string().trim().min(2).max(4000), submissionId: optionalSubmissionId }),
	z.object({ intent: z.literal("update-comment"), postId: z.string().uuid(), commentId: z.string().uuid(), body: z.string().trim().min(2).max(4000) }),
	z.object({ intent: z.literal("archive-comment"), postId: z.string().uuid(), commentId: z.string().uuid() }),
]);

async function canChangeCover(env: Env, userId: string, post: NonNullable<Awaited<ReturnType<typeof getPostById>>>) {
	return post.section === "event" && post.status !== "archived" && (post.canModerateEvent || Boolean(post.organizationId && await env.DB.prepare(
		"SELECT 1 FROM organization_memberships WHERE organization_id = ? AND user_id = ? AND role = 'contributor'",
	).bind(post.organizationId, userId).first()));
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
	const user = await requireAuthenticatedUser(request, context.cloudflare.env);
	const url = new URL(request.url);
	const post = await getPostById(context.cloudflare.env, user, params.postId);
	if (!post) throw new Response("Post not found", { status: 404 });
	const [comments, mentionableMembers, visibleMembers, visibleOrganizations] = await Promise.all([
		listPostComments(context.cloudflare.env, user, post.id),
		post.status === "published" ? listMentionableMembers(context.cloudflare.env, user, post.id) : Promise.resolve([]),
		listVisibleMembers(context.cloudflare.env, user),
		listVisibleOrganizations(context.cloudflare.env, user),
	]);
	const composerMentionTargets: MentionTarget[] = [
		...mentionableMembers.map((member) => ({ id: member.id, type: "person" as const, label: member.name || "Member", detail: member.profileTitle || member.organizationNames, href: `/members/${member.id}` })),
		...visibleOrganizations.map((organization) => ({ id: organization.id, type: "organization" as const, label: organization.name, detail: organization.summary, href: `/organizations/${organization.slug}` })),
	];
	const mentionTargets: MentionTarget[] = [
		...visibleMembers.map((member) => ({ id: member.id, type: "person" as const, label: member.name || "Member", detail: member.profileTitle || member.organizationNames, href: `/members/${member.id}` })),
		...visibleOrganizations.map((organization) => ({ id: organization.id, type: "organization" as const, label: organization.name, detail: organization.summary, href: `/organizations/${organization.slug}` })),
	];
	return {
		post,
		homepageBoosted: user.siteRole === "site_admin" && post.section === "event" && post.status !== "archived"
			? await context.cloudflare.env.DB.prepare("SELECT homepage_boosted FROM events WHERE post_id = ?").bind(post.id).first<number>("homepage_boosted")
			: null,
		canChangeCover: await canChangeCover(context.cloudflare.env, user.id, post),
		comments,
		mentionableMembers,
		mentionTargets,
		composerMentionTargets,
		visibleMemberIds: visibleMembers.map((member) => member.id),
		section: routeSectionForDatabase(post.section),
		canRemoveEvent: post.section === "event" && (post.authorUserId === user.id || post.canModerateEvent),
		canArchiveProject: post.section === "project" && user.siteRole === "site_admin",
		canDeleteUpdate: post.section === "update" && user.siteRole === "site_admin",
		creationMessage: url.searchParams.has("created")
			? url.searchParams.has("duplicate")
				? "This submission had already been received, so the existing item is shown below."
				: post.section === "event" ? "Event submitted for moderation." : post.section === "project" ? "Project created." : "Community update posted."
			: null,
	};
}

export async function action({ request, context, params }: Route.ActionArgs) {
	requireSameOrigin(request);
	const user = await requireAuthenticatedUser(request, context.cloudflare.env);
	try { requireUploadRequestSize(request); } catch { return { ok: false as const, error: "Choose a cover photo no larger than 10 MB." }; }
	const formData = await request.formData();
	const mentionUserIds = [...new Set(formData.getAll("mentionUserId").filter((value): value is string => typeof value === "string" && value.length > 0))];
	const result = actionSchema.safeParse(Object.fromEntries(formData));
	if (!result.success) return { ok: false as const, error: "That request is invalid." };
	if (result.data.postId !== params.postId) return { ok: false as const, error: "That request is invalid." };
	try {
		if (result.data.intent === "event-boost") {
			if (user.siteRole !== "site_admin") throw new Response("Forbidden", { status: 403 });
			const saved = await context.cloudflare.env.DB.prepare(
				"UPDATE events SET homepage_boosted = ? WHERE post_id = ? AND post_id IN (SELECT id FROM posts WHERE id = ? AND section = 'event' AND status != 'archived')",
			).bind(Number(result.data.boosted), params.postId, params.postId).run();
			if (!saved.meta.changes) return { ok: false as const, error: "That event is no longer available." };
			return { ok: true as const, intent: "event-boost" as const };
		}
		if (result.data.intent === "event-cover") {
			const post = await getPostById(context.cloudflare.env, user, params.postId);
			if (!post) throw new Response("Not found", { status: 404 });
			const env = context.cloudflare.env;
			if (!await canChangeCover(env, user.id, post)) throw new Response("Forbidden", { status: 403 });
			const key = await uploadIdentityImage(env, formData.get("coverPhoto"), "event-covers", post.id);
			const imageUrl = key ? new URL("/" + key, env.APP_ORIGIN).href : result.data.imageUrl || null;
			try {
				const saved = await env.DB.prepare(
				`UPDATE events SET image_url = ?1 WHERE post_id = ?2 AND EXISTS (
					SELECT 1 FROM posts p WHERE p.id = ?2 AND p.section = 'event' AND p.status != 'archived'
					AND (?3 = 1 OR EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id = p.organization_id
					AND m.user_id = ?4 AND m.role IN ('org_admin', 'contributor'))))`,
				).bind(imageUrl, post.id, user.siteRole === "site_admin" ? 1 : 0, user.id).run();
				if (!saved.meta.changes) throw new Response("Forbidden", { status: 403 });
			} catch (error) {
				if (key) await env.ASSETS.delete(key);
				throw error;
			}
			const old = post.eventImageUrl;
			const prefix = new URL("/event-covers/" + post.id + "-", env.APP_ORIGIN).href;
			if (old && old !== imageUrl && old.startsWith(prefix) && /^[a-f0-9-]{36}\.(png|jpg|webp|gif)$/.test(old.slice(prefix.length))) {
				context.cloudflare.ctx.waitUntil(env.ASSETS.delete(new URL(old).pathname.slice(1)));
			}
			return { ok: true as const, intent: "event-cover" as const };
		}
		if (result.data.intent === "delete-update") {
			const objectKeys = await deleteCommunityUpdate(context.cloudflare.env, user, result.data.postId);
			if (objectKeys.length > 0) context.cloudflare.ctx.waitUntil(Promise.all(objectKeys.map((key) => deleteContentImage(context.cloudflare.env, key))).then(() => undefined));
			throw redirect("/updates");
		}
		if (result.data.intent === "remove-event") {
			await removeEvent(context.cloudflare.env, user, result.data.postId);
			throw redirect("/events");
		}
		if (result.data.intent === "archive-post") {
			await archivePost(context.cloudflare.env, user, result.data.postId);
			const post = await getPostById(context.cloudflare.env, user, result.data.postId);
			throw redirect(`/${post ? routeSectionForDatabase(post.section) : "updates"}`);
		}
		if (result.data.intent === "toggle-support") {
			const toggled = await togglePostSupport(context.cloudflare.env, user, result.data.postId);
			if (toggled.notifiedUserId) context.cloudflare.ctx.waitUntil(sendSupportNotificationEmail(context.cloudflare.env, {
				recipientId: toggled.notifiedUserId,
				actorName: user.name || "A member",
				postId: result.data.postId,
				postTitle: toggled.postTitle,
				postKind: toggled.postKind,
			}));
			return { ok: true as const, intent: "toggle-support" as const, postId: result.data.postId, supported: toggled.supported, supportCount: toggled.supportCount };
		}
		if (result.data.intent === "create-comment") {
			const created = await createComment(context.cloudflare.env, user, { ...result.data, mentionUserIds });
			context.cloudflare.ctx.waitUntil(sendMentionNotificationEmails(context.cloudflare.env, {
				recipientIds: created.mentionedUserIds,
				actorName: user.name || "A member",
				kind: "comment",
				postId: result.data.postId,
				commentId: created.id,
			}));
			return { ok: true as const, intent: "create-comment" as const, postId: result.data.postId, commentId: created.id, duplicate: created.duplicate };
		}
		if (result.data.intent === "update-comment") {
			await updateComment(context.cloudflare.env, user, result.data);
			throw redirect(`/posts/${result.data.postId}#comment-${result.data.commentId}`);
		}
		const objectKeys = await archiveComment(context.cloudflare.env, user, result.data);
		if (objectKeys.length > 0) context.cloudflare.ctx.waitUntil(Promise.all(objectKeys.map((key) => deleteContentImage(context.cloudflare.env, key))).then(() => undefined));
		throw redirect(`/posts/${result.data.postId}#conversation`);
	} catch (error) {
		if (error instanceof Response) throw error;
		if (error instanceof ImageUploadError) return { ok: false as const, error: error.reason === "too-large" ? "Choose a cover photo no larger than 10 MB." : "Choose a valid JPG, PNG, WebP, or GIF image." };
		if (error instanceof EventMutationError) return { ok: false as const, error: error.reason === "forbidden" ? "You cannot remove this event." : "That event is no longer available." };
		if (error instanceof SubmissionInProgressError) return { ok: false as const, error: "That comment is already being posted. Please wait a moment." };
		if (error instanceof PostMutationError) return { ok: false as const, error: error.reason === "forbidden" ? result.data.intent === "delete-update" ? "Only site administrators can delete community updates." : "You cannot archive this post." : "That post is no longer available." };
		if (error instanceof CommentMutationError) {
			const messages = { "not-found": "That comment is no longer available.", forbidden: "You cannot change that comment.", "post-unavailable": "Comments are only available on published posts you can view.", "invalid-parent": "That conversation can no longer accept replies." };
			return { ok: false as const, error: messages[error.reason] };
		}
		if (error instanceof InteractionMutationError) return { ok: false as const, error: error.reason === "member-unavailable" ? "That member cannot be mentioned in this conversation." : "Interactions are only available on published posts you can view." };
		return { ok: false as const, error: "That request could not be completed." };
	}
}

export function meta({ data }: Route.MetaArgs) {
	return [{ title: `${data?.post.title ?? "Post"} · NH Connect` }];
}

function formatDate(value: string) {
	return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short" }).format(new Date(value));
}

function CommentComposer({ postId, targets }: { postId: string; targets: MentionTarget[] }) {
	const fetcher = useFetcher<typeof action>();
	const formRef = useRef<HTMLFormElement>(null);
	const handledCommentId = useRef<string | null>(null);
	const [composerKey, setComposerKey] = useState(0);
	const data = fetcher.data;

	useEffect(() => {
		if (fetcher.state !== "idle" || !data?.ok || data.intent !== "create-comment" || data.commentId === handledCommentId.current) return;
		handledCommentId.current = data.commentId;
		formRef.current?.reset();
		setComposerKey((key) => key + 1);
		requestAnimationFrame(() => document.getElementById(`comment-${data.commentId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
	}, [data, fetcher.state]);

	return <fetcher.Form className="comment-compose-form" method="post" onSubmit={(event) => ensureSubmissionId(event.currentTarget)} ref={formRef}>
		<input name="intent" type="hidden" value="create-comment" />
		<input name="postId" type="hidden" value={postId} />
		<input name="submissionId" type="hidden" />
		<label htmlFor="new-comment">Add to the conversation</label>
		<MentionTextarea id="new-comment" key={composerKey} maxLength={4000} minLength={2} placeholder="Share context, a question, or a next step… Type @ to tag." required rows={4} targets={targets} />
		<div><span>Type @ to tag a person or organization. Tagged people are notified.</span><button className="button button--primary" disabled={fetcher.state !== "idle"} type="submit">{fetcher.state === "submitting" ? "Posting…" : "Post comment"}</button></div>
		{data && !data.ok && <p className="form-message form-message--error" role="alert">{data.error}</p>}
		{data?.ok && fetcher.state === "idle" && <p className="form-message form-message--success" role="status">{data.duplicate ? "Comment was already posted." : "Comment posted."}</p>}
	</fetcher.Form>;
}

export default function PostDetail({ loaderData }: Route.ComponentProps) {
	const { post, comments, mentionTargets, composerMentionTargets, section } = loaderData;
	const actionData = useActionData<typeof action>();
	const navigation = useNavigation();
	return (
		<div className="post-detail-page">
			{loaderData.creationMessage && <p className="form-message form-message--success post-creation-message" role="status">{loaderData.creationMessage}</p>}
			<div className="organization-detail-actions"><Link className="back-link" to={`/${section}`}>← {sectionDefinitions[section].title}</Link><div>{post.canModerateEvent && <Link className="button button--secondary button--compact" to="/events/moderation"><Icon name="settings" size={16} /> Moderation queue</Link>}{post.canEdit && <Link className="button button--secondary button--compact" to={`/posts/${post.id}/edit`}><Icon name="settings" size={16} /> Edit {post.section === "event" ? "event" : "post"}</Link>}{loaderData.canArchiveProject && post.status !== "archived" && <Form method="post" onSubmit={(event) => { if (!window.confirm("Archive this project? It will leave project and affiliation feeds, but its history will be retained.")) event.preventDefault(); }}><input name="intent" type="hidden" value="archive-post" /><input name="postId" type="hidden" value={post.id} /><button className="member-action-button member-action-button--suspend" disabled={navigation.state === "submitting"} type="submit">Archive project</button></Form>}{loaderData.canRemoveEvent && post.status !== "archived" && <Form method="post" onSubmit={(event) => { if (!window.confirm("Remove this event? It will leave the event feed and moderation queue.")) event.preventDefault(); }}><input name="intent" type="hidden" value="remove-event" /><input name="postId" type="hidden" value={post.id} /><button className="member-action-button member-action-button--suspend" disabled={navigation.state === "submitting"} type="submit">Remove event</button></Form>}{loaderData.canDeleteUpdate && <Form method="post" onSubmit={(event) => { if (!window.confirm("Permanently delete this community update and all of its comments? This cannot be undone.")) event.preventDefault(); }}><input name="intent" type="hidden" value="delete-update" /><input name="postId" type="hidden" value={post.id} /><button className="member-action-button member-action-button--delete" disabled={navigation.state === "submitting"} type="submit">Delete update</button></Form>}</div></div>
			{post.section === "event" && post.eventModerationStatus !== "approved" && <div className={`event-review-banner event-review-banner--${post.eventModerationStatus}`}><strong>{post.eventModerationStatus === "rejected" ? "Changes requested" : "Pending approval"}</strong><span>{post.eventModerationStatus === "rejected" ? post.eventRejectionReason || "Edit the event and resubmit it for review." : "This event is visible only to its author and moderators until approved."}</span></div>}
			<article className="panel post-detail-card">
				{loaderData.homepageBoosted !== null && <Form method="post" preventScrollReset>
					<input type="hidden" name="intent" value="event-boost" />
					<input type="hidden" name="postId" value={post.id} />
					<input type="hidden" name="boosted" value={loaderData.homepageBoosted ? "0" : "1"} />
					<button className="button button--secondary button--compact" type="submit" aria-label="Boost Event" aria-pressed={Boolean(loaderData.homepageBoosted)} disabled={navigation.state !== "idle"}>
						Boost Event: {loaderData.homepageBoosted ? "On" : "Off"}
					</button>
					<p className="field-help">Give this event priority in the public homepage preview. Only events eligible for the public calendar can appear.</p>
				</Form>}
				{loaderData.canChangeCover && <details><summary>Edit event cover photo</summary><Form key={post.eventImageUrl} method="post" encType="multipart/form-data">
					<input type="hidden" name="intent" value="event-cover" /><input type="hidden" name="postId" value={post.id} />
					<label>Upload cover photo <input type="file" name="coverPhoto" accept={imageUploadAccept} /></label>
					<p>Choose a JPG, PNG, WebP, or GIF up to 10 MB. An uploaded photo takes priority over the link below.</p>
					<label>Or use an image URL <input type="url" name="imageUrl" maxLength={2048} defaultValue={post.eventImageUrl ?? ""} placeholder="https://…" /></label>
					<p>To remove the current cover, clear the URL and save without choosing a file.</p>
					<button className="button button--secondary" disabled={navigation.state !== "idle"}>Save cover</button>
				</Form></details>}
				{actionData?.ok && actionData.intent === "event-cover" && <p role="status">Event cover updated.</p>}
				{post.eventImageUrl && <img alt="" className="event-detail-image" referrerPolicy="no-referrer" src={post.eventImageUrl} />}
				<header><div className="content-card-meta"><IdentityAvatar name={post.authorName || "Member"} objectKey={post.authorAvatarObjectKey} /><div>{loaderData.visibleMemberIds.includes(post.authorUserId) ? <Link className="identity-name-link" to={`/members/${post.authorUserId}`}><strong>{post.authorName || "Member"}</strong></Link> : <strong>{post.authorName || "Member"}</strong>}<p>{post.organizationName ? <Link to={`/organizations/${post.organizationSlug}`}>{post.organizationName}</Link> : "General workspace"} · {formatDate(post.createdAt)}</p></div></div>{post.section !== "update" && <div className="post-detail-pills"><span className={`status-pill status-pill--${post.status}`}>{post.status}</span><span className="visibility-pill">{post.visibility === "organization" ? "Organization only" : "Shared network"}</span></div>}</header>
				{post.section !== "update" && <h1>{post.title}</h1>}
				{post.eventStartsAt && <section className="event-detail-facts" aria-label="Event details"><div><Icon name="calendar" size={19} /><span><strong>{formatEventDateTime(post.eventStartsAt)}</strong>{post.eventEndsAt && <small>Ends {formatEventDateTime(post.eventEndsAt)}</small>}</span></div>{post.eventLocationName && <div><Icon name="building" size={19} /><span><strong>{post.eventLocationName}</strong>{post.eventLocationUrl && <a href={post.eventLocationUrl} rel="noreferrer" target="_blank">View location</a>}</span></div>}<div className="event-detail-links">{post.eventRegistrationUrl && <a className="button button--primary button--compact" href={post.eventRegistrationUrl} rel="noreferrer" target="_blank">Register</a>}{post.eventSourceUrl && <a className="button button--secondary button--compact" href={post.eventSourceUrl} rel="noreferrer" target="_blank">Original event</a>}</div></section>}
				{post.section === "project" && post.projectTaskEmail && <section aria-label="Monday task email" className="project-task-email"><span><Icon name="message" size={19} /></span><div><small>Send a task to Monday</small><a href={`mailto:${post.projectTaskEmail}`}><strong>{post.projectTaskEmail}</strong></a><p>Email this address to add an item to the project’s Monday board.</p></div></section>}
				<div className="post-body"><MentionText targets={mentionTargets} text={post.body} /></div>
				{post.imageAttachments.length > 0 && <div className="content-image-gallery content-image-gallery--detail">{post.imageAttachments.map((image) => <img alt={image.filename} key={image.id} src={mediaUrl(image.objectKey) ?? undefined} />)}</div>}
				{post.affiliations.length > 0 && <div className="content-affiliation-row" aria-label="Affiliations">{post.affiliations.map((affiliation) => <span key={affiliation.id}>{affiliation.name}</span>)}</div>}
				{post.tags.length > 0 && <div className="content-tag-row">{post.tags.map((tag) => <Link key={tag} to={`/${section}?tag=${encodeURIComponent(tag)}`}>#{tag}</Link>)}</div>}
				<footer><span><Icon name="message" size={16} /> {post.commentCount} comments</span>{post.status === "published" ? <SupportButton initialCount={post.supportCount} initialSupported={post.viewerSupported} postId={post.id} size={16} /> : <span><Icon name="heart" size={16} /> {post.supportCount} supports</span>}</footer>
			</article>
			<section className="panel conversation-panel" id="conversation">
				<div className="conversation-heading"><div><p className="eyebrow">Conversation</p><h2>{post.commentCount} {post.commentCount === 1 ? "comment" : "comments"}</h2></div><Icon name="message" size={22} /></div>
				{post.status === "published" && <CommentComposer postId={post.id} targets={composerMentionTargets} />}
				{comments.length > 0 ? <CommentThread comments={comments} composerMentionTargets={composerMentionTargets} interactive={post.status === "published"} mentionTargets={mentionTargets} postId={post.id} submitting={navigation.state === "submitting"} visibleMemberIds={loaderData.visibleMemberIds} /> : <div className="conversation-empty"><strong>No comments yet</strong><p>Start the conversation with a question, resource, or next step.</p></div>}
			</section>
			{actionData && !actionData.ok && <p className="form-message form-message--error">{actionData.error}</p>}
			{post.section !== "event" && post.canEdit && !loaderData.canArchiveProject && post.status !== "archived" && <Form className="post-archive-form" method="post" onSubmit={(event) => { if (!window.confirm("Archive this post? It will leave the section feed.")) event.preventDefault(); }}><input name="intent" type="hidden" value="archive-post" /><input name="postId" type="hidden" value={post.id} /><button className="member-action-button member-action-button--suspend" disabled={navigation.state === "submitting"} type="submit">Archive post</button></Form>}
		</div>
	);
}
