import type { AuthenticatedUser } from "../lib/auth.server";
import type {
	DatabaseSection,
	EditablePostStatus,
	EventTiming,
	PostVisibility,
} from "../lib/content";
import type { ContentImageAttachment } from "../lib/media";
import { uploadIdentityImage } from "../lib/media.server";
import { claimSubmission, completeSubmissionStatement, releaseSubmission } from "./submissions.server";

const PAGE_SIZE = 10;
const EVENT_PAGE_SIZE = 12;

function todayInNewHampshire() {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: "America/New_York",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(new Date());
	const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
	return `${value("year")}-${value("month")}-${value("day")}`;
}

export type PostOrganizationOption = {
	id: string;
	name: string;
	slug: string;
	role: "contributor" | "org_admin" | null;
	directoryStatus: "not_listed" | "pending" | "published" | "rejected" | "opted_out";
};

export type PostAffiliationOption = {
	id: string;
	name: string;
	slug: string;
};

export type PostRecord = {
	id: string;
	organizationId: string | null;
	organizationName: string | null;
	organizationSlug: string | null;
	organizationLogoObjectKey: string | null;
	authorUserId: string;
	authorName: string | null;
	authorAvatarObjectKey: string | null;
	section: DatabaseSection;
	title: string;
	body: string;
	visibility: PostVisibility;
	status: "draft" | "published" | "archived";
	createdAt: string;
	updatedAt: string;
	commentCount: number;
	supportCount: number;
	viewerSupported: boolean;
	tags: string[];
	affiliations: PostAffiliationOption[];
	imageAttachments: ContentImageAttachment[];
	canEdit: boolean;
	canModerateEvent: boolean;
	eventStartsAt: string | null;
	eventEndsAt: string | null;
	eventLocationName: string | null;
	eventLocationUrl: string | null;
	eventRegistrationUrl: string | null;
	eventSourceUrl: string | null;
	eventImageUrl: string | null;
	eventModerationStatus: "pending" | "approved" | "rejected" | null;
	eventRejectionReason: string | null;
	projectTaskEmail: string | null;
};

export type EventDetailsInput = {
	startsAt: string;
	endsAt: string | null;
	locationName: string | null;
	locationUrl: string | null;
	registrationUrl: string | null;
	sourceUrl: string | null;
	imageUrl: string | null;
};

export type OrganizationProfilePost = {
	id: string;
	section: "event" | "project" | "update";
	title: string;
	body: string;
	createdAt: string;
	commentCount: number;
	supportCount: number;
	thumbnailObjectKey: string | null;
	thumbnailUrl: string | null;
	eventStartsAt: string | null;
	eventLocationName: string | null;
	sectionTotal: number;
};

export type OrganizationProfileContent = {
	events: OrganizationProfilePost[];
	projects: OrganizationProfilePost[];
	updates: OrganizationProfilePost[];
	totals: { events: number; projects: number; updates: number };
};

type PostRow = Omit<PostRecord, "tags" | "affiliations" | "imageAttachments" | "canEdit" | "canModerateEvent" | "viewerSupported"> & {
	tagList: string | null;
	affiliationJson: string;
	attachmentJson: string;
	canEdit: number;
	canModerateEvent: number;
	viewerSupported: number;
};

export class PostMutationError extends Error {
	constructor(
		public readonly reason:
			| "not-found"
			| "forbidden"
			| "organization-required"
			| "organization-unavailable"
			| "affiliation-required"
			| "affiliation-unavailable"
			| "event-details-required",
	) {
		super(reason);
		this.name = "PostMutationError";
	}
}

function mapPost(row: PostRow): PostRecord {
	const affiliations = JSON.parse(row.affiliationJson) as PostAffiliationOption[];
	return {
		...row,
		tags: row.tagList ? row.tagList.split(",") : [],
		affiliations,
		imageAttachments: JSON.parse(row.attachmentJson) as ContentImageAttachment[],
		canEdit: row.canEdit === 1,
		canModerateEvent: row.canModerateEvent === 1,
		viewerSupported: row.viewerSupported === 1,
	};
}

export async function listAvailablePostAffiliations(env: Env, actor: AuthenticatedUser) {
	const result = await env.DB.prepare(
		`WITH actor_affiliations AS (
		   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
		   UNION
		   SELECT oa.affiliation_id
		   FROM organization_memberships AS membership
		   JOIN organizations AS member_organization
		     ON member_organization.id = membership.organization_id
		    AND member_organization.status != 'archived'
		   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
		   WHERE membership.user_id = ?1
		 )
		 SELECT a.id, a.name, a.slug
		 FROM affiliations AS a
		 WHERE ?2 = 1 OR EXISTS (
		   SELECT 1 FROM actor_affiliations WHERE affiliation_id = a.id
		 )
		 ORDER BY a.name COLLATE NOCASE`,
	)
		.bind(actor.id, actor.siteRole === "site_admin" ? 1 : 0)
		.all<PostAffiliationOption>();
	return result.results;
}

export async function listMemberAffiliations(env: Env, actor: AuthenticatedUser) {
	const result = await env.DB.prepare(
		`SELECT a.id, a.name, a.slug, a.logo_object_key AS logoObjectKey
		 FROM affiliations AS a
		 WHERE EXISTS (SELECT 1 FROM user_affiliations AS ua WHERE ua.affiliation_id = a.id AND ua.user_id = ?1)
		    OR EXISTS (
		      SELECT 1 FROM organization_memberships AS om
		      JOIN organizations AS o ON o.id = om.organization_id AND o.status != 'archived'
		      JOIN organization_affiliations AS oa ON oa.organization_id = o.id
		      WHERE om.user_id = ?1 AND oa.affiliation_id = a.id
		    )
		 ORDER BY a.name COLLATE NOCASE`,
	).bind(actor.id).all<PostAffiliationOption & { logoObjectKey: string | null }>();
	return result.results;
}

export async function listAffiliationFeedPosts(
	env: Env,
	viewer: AuthenticatedUser,
	affiliationId: string,
	page: number,
) {
	const pageSize = 12;
	const visiblePosts = `FROM posts AS p
		 JOIN post_affiliations AS pa ON pa.post_id = p.id AND pa.affiliation_id = ?2
		 LEFT JOIN organizations AS o ON o.id = p.organization_id
		 LEFT JOIN events AS e ON e.post_id = p.id
		 WHERE p.section IN ('event', 'project', 'update')
		   AND p.status = 'published'
		   AND (p.section != 'event' OR e.moderation_status = 'approved')
		   AND (
		     EXISTS (SELECT 1 FROM user_affiliations AS ua WHERE ua.user_id = ?1 AND ua.affiliation_id = ?2)
		     OR EXISTS (
		       SELECT 1 FROM organization_memberships AS affiliation_membership
		       JOIN organizations AS member_organization
		         ON member_organization.id = affiliation_membership.organization_id
		        AND member_organization.status != 'archived'
		       JOIN organization_affiliations AS oa ON oa.organization_id = member_organization.id
		       WHERE affiliation_membership.user_id = ?1 AND oa.affiliation_id = ?2
		     )
		   )
		   AND (
		     (p.visibility = 'members' AND (p.organization_id IS NULL OR o.status = 'active'))
		     OR (p.visibility = 'organization' AND EXISTS (
		       SELECT 1 FROM organization_memberships AS om
		       WHERE om.organization_id = p.organization_id AND om.user_id = ?1
		     ))
		   )`;
	const [ids, count] = await Promise.all([
		env.DB.prepare(
			`SELECT p.id ${visiblePosts}
			 ORDER BY p.created_at DESC, p.id DESC
			 LIMIT ?3 OFFSET ?4`,
		).bind(viewer.id, affiliationId, pageSize, (page - 1) * pageSize).all<{ id: string }>(),
		env.DB.prepare(`SELECT count(*) AS count ${visiblePosts}`)
			.bind(viewer.id, affiliationId).first<{ count: number }>(),
	]);
	// getPostById reapplies the normal post visibility rules and hides inaccessible affiliation labels.
	const posts = await Promise.all(ids.results.map((row) => getPostById(env, viewer, row.id)));
	const total = count?.count ?? 0;
	return { posts: posts.filter((post): post is PostRecord => post !== null), page, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

async function requirePostAffiliations(
	env: Env,
	actor: AuthenticatedUser,
	visibility: PostVisibility,
	affiliationIds: string[] | undefined,
) {
	if (visibility === "organization") return [];
	// Older internal callers and pre-migration records retain their prior visibility;
	// every user-facing create/edit route supplies this field explicitly.
	if (affiliationIds === undefined) return [];
	const uniqueIds = [...new Set(affiliationIds)];
	if (uniqueIds.length === 0) return [];
	if (uniqueIds.length > 20) throw new PostMutationError("affiliation-unavailable");
	const placeholders = uniqueIds.map((_, index) => `?${index + 3}`).join(", ");
	const result = await env.DB.prepare(
		`WITH actor_affiliations AS (
		   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
		   UNION
		   SELECT oa.affiliation_id
		   FROM organization_memberships AS membership
		   JOIN organizations AS member_organization
		     ON member_organization.id = membership.organization_id
		    AND member_organization.status != 'archived'
		   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
		   WHERE membership.user_id = ?1
		 )
		 SELECT a.id
		 FROM affiliations AS a
		 WHERE a.id IN (${placeholders})
		   AND (?2 = 1 OR EXISTS (
		     SELECT 1 FROM actor_affiliations WHERE affiliation_id = a.id
		   ))`,
	)
		.bind(actor.id, actor.siteRole === "site_admin" ? 1 : 0, ...uniqueIds)
		.all<{ id: string }>();
	if (result.results.length !== uniqueIds.length) throw new PostMutationError("affiliation-unavailable");
	return uniqueIds;
}

export async function listPostOrganizations(env: Env, actor: AuthenticatedUser) {
	const result = await env.DB.prepare(
		`SELECT o.id, o.name, o.slug, o.directory_status AS directoryStatus,
		        CASE WHEN ?2 = 1 THEN NULL ELSE om.role END AS role
		 FROM organizations AS o
		 LEFT JOIN organization_memberships AS om
		   ON om.organization_id = o.id AND om.user_id = ?1
		 WHERE o.status = 'active'
		   AND (?2 = 1 OR om.role IN ('contributor', 'org_admin'))
		 ORDER BY o.name COLLATE NOCASE`,
	)
		.bind(actor.id, actor.siteRole === "site_admin" ? 1 : 0)
		.all<PostOrganizationOption>();
	return result.results;
}

async function requirePostOrganization(
	env: Env,
	actor: AuthenticatedUser,
	organizationId: string | null,
) {
	if (!organizationId) return;
	const available = await env.DB.prepare(
		`SELECT 1
		 FROM organizations AS o
		 LEFT JOIN organization_memberships AS om
		   ON om.organization_id = o.id AND om.user_id = ?1
		 WHERE o.id = ?2 AND o.status = 'active'
		   AND (?3 = 1 OR om.role IN ('contributor', 'org_admin'))`,
	)
		.bind(actor.id, organizationId, actor.siteRole === "site_admin" ? 1 : 0)
		.first<number>("1");
	if (available === null) throw new PostMutationError("organization-unavailable");
}

export async function listSectionPosts(
	env: Env,
	viewer: AuthenticatedUser,
	input: {
		section: DatabaseSection;
		tag: string | null;
		organizationId: string | null;
		affiliationIds?: string[] | null;
		generalOnly?: boolean;
		eventTiming?: EventTiming;
		page: number;
	},
) {
	const pageSize = input.section === "event" ? EVENT_PAGE_SIZE : PAGE_SIZE;
	const offset = (input.page - 1) * pageSize;
	const eventTiming = input.section === "event" ? input.eventTiming ?? "upcoming" : "all";
	const today = todayInNewHampshire();
	const affiliationIds = input.affiliationIds ?? null;
	const affiliationFilter = input.generalOnly
		? " AND NOT EXISTS (SELECT 1 FROM post_affiliations AS workspace_affiliation WHERE workspace_affiliation.post_id = p.id)"
		: affiliationIds === null
			? ""
		: affiliationIds.length === 0
			? " AND 0"
			: ` AND EXISTS (
			     SELECT 1 FROM post_affiliations AS selected_affiliation
			     WHERE selected_affiliation.post_id = p.id
			       AND selected_affiliation.affiliation_id IN (${affiliationIds.map((_, index) => `?${index + 8}`).join(", ")})
			   )`;
	const viewerCte = `viewer_affiliations AS (
		   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
		   UNION
		   SELECT oa.affiliation_id
		   FROM organization_memberships AS membership
		   JOIN organizations AS member_organization
		     ON member_organization.id = membership.organization_id
		    AND member_organization.status != 'archived'
		   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
		   WHERE membership.user_id = ?1
		 )`;
	const visibleFrom = `FROM posts AS p
		 LEFT JOIN organizations AS o ON o.id = p.organization_id
		 LEFT JOIN events AS e ON e.post_id = p.id
		 WHERE p.section = ?2
		   AND p.status = 'published'
		   AND (p.section != 'event' OR e.moderation_status = 'approved')
		   AND (?3 IS NULL OR p.organization_id = ?3)
		   AND (?4 IS NULL OR EXISTS (
		     SELECT 1 FROM post_tags WHERE post_id = p.id AND tag = ?4
		   ))
		   AND (p.section != 'event' OR ?6 = 'all'
		     OR (?6 = 'upcoming' AND substr(e.starts_at, 1, 10) >= ?7)
		     OR (?6 = 'past' AND substr(e.starts_at, 1, 10) < ?7))${affiliationFilter}
		   AND (
		     ?5 = 1
		     OR p.author_user_id = ?1
		     OR EXISTS (
		       SELECT 1 FROM organization_memberships
		       WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
		     )
		     OR (p.visibility = 'organization' AND EXISTS (
		       SELECT 1 FROM organization_memberships
		       WHERE organization_id = p.organization_id AND user_id = ?1
		     ))
		     OR (p.visibility = 'members'
		       AND (p.organization_id IS NULL OR o.status = 'active')
		       AND (EXISTS (
		         SELECT 1 FROM post_affiliations AS post_affiliation
		         JOIN viewer_affiliations ON viewer_affiliations.affiliation_id = post_affiliation.affiliation_id
		         WHERE post_affiliation.post_id = p.id
		       ) OR NOT EXISTS (SELECT 1 FROM post_affiliations WHERE post_id = p.id)))
			   )`;

	const bindings = [
		viewer.id,
		input.section,
		input.organizationId,
		input.tag,
		viewer.siteRole === "site_admin" ? 1 : 0,
		eventTiming,
		today,
		...(affiliationIds ?? []),
	];
	const [postResult, countResult, tagResult] = await Promise.all([
		env.DB.prepare(
			`WITH viewer_affiliations AS (
			   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
			   UNION
			   SELECT oa.affiliation_id
			   FROM organization_memberships AS membership
			   JOIN organizations AS member_organization
			     ON member_organization.id = membership.organization_id
			    AND member_organization.status != 'archived'
			   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
			   WHERE membership.user_id = ?1
			 )
			 SELECT p.id, p.organization_id AS organizationId,
			        o.name AS organizationName, o.slug AS organizationSlug,
			        o.logo_object_key AS organizationLogoObjectKey,
			        p.author_user_id AS authorUserId, u.name AS authorName,
			        u.avatar_object_key AS authorAvatarObjectKey,
			        p.section, p.title, p.body, p.visibility, p.status,
			        p.created_at AS createdAt, p.updated_at AS updatedAt,
			        e.starts_at AS eventStartsAt, e.ends_at AS eventEndsAt,
			        e.location_name AS eventLocationName, e.location_url AS eventLocationUrl,
			        e.registration_url AS eventRegistrationUrl, e.source_url AS eventSourceUrl,
			        e.image_url AS eventImageUrl, e.moderation_status AS eventModerationStatus,
			        e.rejection_reason AS eventRejectionReason,
			        project.task_email AS projectTaskEmail,
			        (SELECT count(*) FROM comments WHERE post_id = p.id AND status = 'published') AS commentCount,
			        (SELECT count(*) FROM post_reactions WHERE post_id = p.id AND reaction = 'support') AS supportCount,
			        EXISTS (SELECT 1 FROM post_reactions WHERE post_id = p.id AND user_id = ?1 AND reaction = 'support') AS viewerSupported,
			        (SELECT group_concat(tag, ',') FROM (SELECT tag FROM post_tags WHERE post_id = p.id ORDER BY tag)) AS tagList,
			        coalesce((SELECT json_group_array(json_object('id', a.id, 'name', a.name, 'slug', a.slug))
			          FROM post_affiliations AS pa
			          JOIN affiliations AS a ON a.id = pa.affiliation_id
			          WHERE pa.post_id = p.id AND (?5 = 1 OR EXISTS (
			            SELECT 1 FROM viewer_affiliations
			            WHERE viewer_affiliations.affiliation_id = pa.affiliation_id
			          ))), '[]') AS affiliationJson,
			        coalesce((SELECT json_group_array(json_object(
			          'id', attachment.id, 'objectKey', attachment.object_key,
			          'filename', attachment.filename, 'contentType', attachment.content_type,
			          'byteSize', attachment.byte_size
			        )) FROM attachments AS attachment WHERE attachment.post_id = p.id), '[]') AS attachmentJson,
			        CASE WHEN ?5 = 1 OR EXISTS (
			          SELECT 1 FROM organization_memberships
			          WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
			        ) OR (p.author_user_id = ?1 AND (
			          p.organization_id IS NULL
			          OR EXISTS (
			            SELECT 1 FROM organization_memberships
			            WHERE organization_id = p.organization_id AND user_id = ?1 AND role IN ('contributor', 'org_admin')
			          )
			        )) THEN 1 ELSE 0 END AS canEdit,
			        CASE WHEN p.section = 'event' AND (?5 = 1 OR EXISTS (
			          SELECT 1 FROM organization_memberships
			          WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
			        )) THEN 1 ELSE 0 END AS canModerateEvent
			 FROM posts AS p
			 JOIN users AS u ON u.id = p.author_user_id
			 LEFT JOIN organizations AS o ON o.id = p.organization_id
			 LEFT JOIN events AS e ON e.post_id = p.id
			 LEFT JOIN projects AS project ON project.post_id = p.id
			 WHERE p.section = ?2 AND p.status = 'published'
			   AND (p.section != 'event' OR e.moderation_status = 'approved')
			   AND (?3 IS NULL OR p.organization_id = ?3)
			   AND (?4 IS NULL OR EXISTS (SELECT 1 FROM post_tags WHERE post_id = p.id AND tag = ?4))
			   AND (p.section != 'event' OR ?6 = 'all'
			     OR (?6 = 'upcoming' AND substr(e.starts_at, 1, 10) >= ?7)
			     OR (?6 = 'past' AND substr(e.starts_at, 1, 10) < ?7))${affiliationFilter}
			   AND (
			     ?5 = 1 OR p.author_user_id = ?1
			     OR EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin')
			     OR (p.visibility = 'organization' AND EXISTS (
			       SELECT 1 FROM organization_memberships WHERE organization_id = p.organization_id AND user_id = ?1
			     ))
			     OR (p.visibility = 'members' AND (p.organization_id IS NULL OR o.status = 'active') AND (EXISTS (
			       SELECT 1 FROM post_affiliations AS post_affiliation
			       JOIN viewer_affiliations ON viewer_affiliations.affiliation_id = post_affiliation.affiliation_id
			       WHERE post_affiliation.post_id = p.id
			     ) OR NOT EXISTS (SELECT 1 FROM post_affiliations WHERE post_id = p.id)))
			   )
			 ORDER BY CASE WHEN p.section = 'event' THEN e.starts_at END ASC,
			          p.created_at DESC, p.id DESC
			 LIMIT ?${8 + (affiliationIds?.length ?? 0)} OFFSET ?${9 + (affiliationIds?.length ?? 0)}`,
		)
			.bind(...bindings, pageSize, offset)
			.all<PostRow>(),
		env.DB.prepare(`WITH ${viewerCte}, visible_posts AS (SELECT p.id ${visibleFrom}) SELECT count(*) AS count FROM visible_posts`)
			.bind(...bindings)
			.first<number>("count"),
		env.DB.prepare(`WITH ${viewerCte}, visible_posts AS (SELECT p.id ${visibleFrom}) SELECT pt.tag, count(*) AS count FROM post_tags AS pt JOIN visible_posts ON visible_posts.id = pt.post_id GROUP BY pt.tag ORDER BY count DESC, pt.tag LIMIT 20`)
			.bind(...bindings)
			.all<{ tag: string; count: number }>(),
	]);

	const total = countResult ?? 0;
	return {
		posts: postResult.results.map(mapPost),
		tags: tagResult.results,
		page: input.page,
		total,
		totalPages: Math.max(1, Math.ceil(total / pageSize)),
	};
}

export async function listOrganizationProfileContent(
	env: Env,
	viewer: AuthenticatedUser,
	organizationId: string,
): Promise<OrganizationProfileContent> {
	const result = await env.DB.prepare(
		`WITH viewer_affiliations AS (
		   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
		   UNION
		   SELECT oa.affiliation_id
		   FROM organization_memberships AS membership
		   JOIN organizations AS member_organization
		     ON member_organization.id = membership.organization_id
		    AND member_organization.status != 'archived'
		   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
		   WHERE membership.user_id = ?1
		 ), visible_content AS (
		   SELECT p.id, p.section, p.title, p.body,
		          p.created_at AS createdAt,
		          e.starts_at AS eventStartsAt,
		          e.location_name AS eventLocationName,
		          CASE WHEN p.section = 'event' THEN e.image_url ELSE NULL END AS thumbnailUrl,
		          (SELECT attachment.object_key
		           FROM attachments AS attachment
		           WHERE attachment.post_id = p.id
		           ORDER BY attachment.created_at ASC, attachment.id ASC
		           LIMIT 1) AS thumbnailObjectKey,
		          (SELECT count(*) FROM comments
		           WHERE post_id = p.id AND status = 'published') AS commentCount,
		          (SELECT count(*) FROM post_reactions
		           WHERE post_id = p.id AND reaction = 'support') AS supportCount,
		          row_number() OVER (
		            PARTITION BY p.section
		            ORDER BY CASE WHEN p.section = 'event' THEN e.starts_at END ASC,
		                     p.created_at DESC, p.id DESC
		          ) AS sectionRank,
		          count(*) OVER (PARTITION BY p.section) AS sectionTotal
		   FROM posts AS p
		   JOIN organizations AS o ON o.id = p.organization_id
		   LEFT JOIN events AS e ON e.post_id = p.id
		   WHERE p.organization_id = ?2
		     AND p.section IN ('event', 'project', 'update')
		     AND p.status = 'published'
		     AND (p.section != 'event' OR (e.moderation_status = 'approved' AND substr(e.starts_at, 1, 10) >= ?4))
		     AND (
		       ?3 = 1
		       OR p.author_user_id = ?1
		       OR EXISTS (
		         SELECT 1 FROM organization_memberships
		         WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
		       )
		       OR (p.visibility = 'organization' AND EXISTS (
		         SELECT 1 FROM organization_memberships
		         WHERE organization_id = p.organization_id AND user_id = ?1
		       ))
		       OR (p.visibility = 'members' AND o.status = 'active' AND (
		         EXISTS (
		           SELECT 1
		           FROM post_affiliations AS post_affiliation
		           JOIN viewer_affiliations
		             ON viewer_affiliations.affiliation_id = post_affiliation.affiliation_id
		           WHERE post_affiliation.post_id = p.id
		         )
		         OR NOT EXISTS (SELECT 1 FROM post_affiliations WHERE post_id = p.id)
		       ))
		     )
		 )
		 SELECT id, section, title, body, createdAt, commentCount, supportCount,
		        thumbnailObjectKey, thumbnailUrl, eventStartsAt, eventLocationName, sectionTotal
		 FROM visible_content
		 WHERE sectionRank <= 3
		 ORDER BY CASE section WHEN 'event' THEN 0 WHEN 'project' THEN 1 ELSE 2 END,
		          sectionRank`,
	)
		.bind(viewer.id, organizationId, viewer.siteRole === "site_admin" ? 1 : 0, todayInNewHampshire())
		.all<OrganizationProfilePost>();
	const events = result.results.filter((post) => post.section === "event");
	const projects = result.results.filter((post) => post.section === "project");
	const updates = result.results.filter((post) => post.section === "update");
	return {
		events,
		projects,
		updates,
		totals: {
			events: events[0]?.sectionTotal ?? 0,
			projects: projects[0]?.sectionTotal ?? 0,
			updates: updates[0]?.sectionTotal ?? 0,
		},
	};
}

export async function getPostById(env: Env, viewer: AuthenticatedUser, postId: string) {
	const row = await env.DB.prepare(
		`WITH viewer_affiliations AS (
		   SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1
		   UNION
		   SELECT oa.affiliation_id
		   FROM organization_memberships AS membership
		   JOIN organizations AS member_organization
		     ON member_organization.id = membership.organization_id AND member_organization.status != 'archived'
		   JOIN organization_affiliations AS oa ON oa.organization_id = membership.organization_id
		   WHERE membership.user_id = ?1
		 )
		 SELECT p.id, p.organization_id AS organizationId,
		        o.name AS organizationName, o.slug AS organizationSlug,
		        o.logo_object_key AS organizationLogoObjectKey,
		        p.author_user_id AS authorUserId, u.name AS authorName,
		        u.avatar_object_key AS authorAvatarObjectKey,
		        p.section, p.title, p.body, p.visibility, p.status,
		        p.created_at AS createdAt, p.updated_at AS updatedAt,
		        e.starts_at AS eventStartsAt, e.ends_at AS eventEndsAt,
		        e.location_name AS eventLocationName, e.location_url AS eventLocationUrl,
		        e.registration_url AS eventRegistrationUrl, e.source_url AS eventSourceUrl,
		        e.image_url AS eventImageUrl, e.moderation_status AS eventModerationStatus,
		        e.rejection_reason AS eventRejectionReason,
		        project.task_email AS projectTaskEmail,
		        (SELECT count(*) FROM comments WHERE post_id = p.id AND status = 'published') AS commentCount,
		        (SELECT count(*) FROM post_reactions WHERE post_id = p.id AND reaction = 'support') AS supportCount,
			        EXISTS (SELECT 1 FROM post_reactions WHERE post_id = p.id AND user_id = ?1 AND reaction = 'support') AS viewerSupported,
			        (SELECT group_concat(tag, ',') FROM (SELECT tag FROM post_tags WHERE post_id = p.id ORDER BY tag)) AS tagList,
		        coalesce((SELECT json_group_array(json_object('id', a.id, 'name', a.name, 'slug', a.slug))
			          FROM post_affiliations AS pa
			          JOIN affiliations AS a ON a.id = pa.affiliation_id
			          WHERE pa.post_id = p.id AND (?3 = 1 OR EXISTS (
			            SELECT 1 FROM viewer_affiliations
			            WHERE viewer_affiliations.affiliation_id = pa.affiliation_id
		          ))), '[]') AS affiliationJson,
		        coalesce((SELECT json_group_array(json_object(
		          'id', attachment.id, 'objectKey', attachment.object_key,
		          'filename', attachment.filename, 'contentType', attachment.content_type,
		          'byteSize', attachment.byte_size
		        )) FROM attachments AS attachment WHERE attachment.post_id = p.id), '[]') AS attachmentJson,
		        CASE WHEN ?3 = 1 OR EXISTS (
		          SELECT 1 FROM organization_memberships
		          WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
		        ) OR (p.author_user_id = ?1 AND (
		          p.organization_id IS NULL
		          OR EXISTS (
		            SELECT 1 FROM organization_memberships
		            WHERE organization_id = p.organization_id AND user_id = ?1 AND role IN ('contributor', 'org_admin')
		          )
		        )) THEN 1 ELSE 0 END AS canEdit,
		        CASE WHEN p.section = 'event' AND (?3 = 1 OR EXISTS (
		          SELECT 1 FROM organization_memberships
		          WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin'
		        )) THEN 1 ELSE 0 END AS canModerateEvent
		 FROM posts AS p
		 JOIN users AS u ON u.id = p.author_user_id
		 LEFT JOIN organizations AS o ON o.id = p.organization_id
		 LEFT JOIN events AS e ON e.post_id = p.id
		 LEFT JOIN projects AS project ON project.post_id = p.id
		 WHERE p.id = ?2
			   AND (
			     ?3 = 1
			     OR p.author_user_id = ?1
			     OR EXISTS (SELECT 1 FROM organization_memberships WHERE organization_id = p.organization_id AND user_id = ?1 AND role = 'org_admin')
			     OR (p.status = 'published' AND p.visibility = 'organization' AND EXISTS (
			       SELECT 1 FROM organization_memberships WHERE organization_id = p.organization_id AND user_id = ?1
			     ))
			     OR (p.status = 'published' AND p.visibility = 'members'
			       AND (p.organization_id IS NULL OR o.status = 'active')
			       AND (EXISTS (
			         SELECT 1 FROM post_affiliations AS post_affiliation
			         JOIN viewer_affiliations ON viewer_affiliations.affiliation_id = post_affiliation.affiliation_id
			         WHERE post_affiliation.post_id = p.id
			       ) OR (NOT EXISTS (SELECT 1 FROM post_affiliations WHERE post_id = p.id)
			         AND (p.section != 'event' OR e.moderation_status = 'approved'))))
			   )
		 LIMIT 1`,
	)
		.bind(viewer.id, postId, viewer.siteRole === "site_admin" ? 1 : 0)
		.first<PostRow>();
	return row ? mapPost(row) : null;
}

export async function createPost(
	env: Env,
	actor: AuthenticatedUser,
	input: {
		organizationId: string | null;
		section: DatabaseSection;
		title: string;
		body: string;
		visibility: PostVisibility;
		status: EditablePostStatus;
		tags: string[];
		affiliationIds?: string[];
		event?: EventDetailsInput;
		eventCover?: FormDataEntryValue | null;
		projectTaskEmail?: string | null;
		attachment?: ContentImageAttachment | null;
		attachments?: ContentImageAttachment[];
		submissionId?: string | null;
	},
) {
	await requirePostOrganization(env, actor, input.organizationId);
	if (input.visibility === "organization" && !input.organizationId) {
		throw new PostMutationError("organization-required");
	}
	if (input.section === "event" && !input.event) {
		throw new PostMutationError("event-details-required");
	}
	const affiliationIds = await requirePostAffiliations(env, actor, input.visibility, input.affiliationIds);
	const submission = await claimSubmission(env, actor, input.submissionId, "post");
	if (submission.entityId) return { id: submission.entityId, duplicate: true as const };
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	const status = input.section === "event" ? "draft" : input.status;
	const completion = completeSubmissionStatement(env, actor, input.submissionId, "post", id);
	let coverKey: string | null = null;
	try {
		if (input.section === "event" && input.eventCover) {
			coverKey = await uploadIdentityImage(env, input.eventCover, "event-covers", id);
		}
		await env.DB.batch([
		env.DB.prepare(
			`INSERT INTO posts
			 (id, organization_id, author_user_id, section, title, body, visibility, status, created_at, updated_at, archived_at)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, NULL)`,
		).bind(id, input.organizationId, actor.id, input.section, input.title, input.body, input.visibility, status, now),
		...(input.event ? [env.DB.prepare(
			`INSERT INTO events
			 (post_id, starts_at, ends_at, location_name, location_url, registration_url, source_url, image_url,
			  moderation_status, reviewed_by_user_id, reviewed_at, rejection_reason)
			 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending', NULL, NULL, NULL)`,
		).bind(id, input.event.startsAt, input.event.endsAt, input.event.locationName, input.event.locationUrl, input.event.registrationUrl, input.event.sourceUrl, coverKey ? new URL("/" + coverKey, env.APP_ORIGIN).href : input.event.imageUrl)] : []),
		...(input.section === "project" ? [env.DB.prepare(
			"INSERT INTO projects (post_id, task_email) VALUES (?1, ?2)",
		).bind(id, input.projectTaskEmail ?? null)] : []),
		...input.tags.map((tag) => env.DB.prepare("INSERT INTO post_tags (post_id, tag) VALUES (?1, ?2)").bind(id, tag)),
		...affiliationIds.map((affiliationId) => env.DB.prepare(
			"INSERT INTO post_affiliations (post_id, affiliation_id, created_at) VALUES (?1, ?2, ?3)",
		).bind(id, affiliationId, now)),
		...(input.attachments ?? (input.attachment ? [input.attachment] : [])).map((attachment) => env.DB.prepare(
			`INSERT INTO attachments
			 (id, post_id, comment_id, uploaded_by_user_id, object_key, filename, content_type, byte_size, created_at)
			 VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8)`,
		).bind(attachment.id, id, actor.id, attachment.objectKey, attachment.filename, attachment.contentType, attachment.byteSize, now)),
		env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'post.created', 'post', ?3, ?4, ?5)`,
		).bind(crypto.randomUUID(), actor.id, id, JSON.stringify({ section: input.section, status, visibility: input.visibility, organizationId: input.organizationId, affiliationIds }), now),
		...(input.event ? [env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'event.submitted', 'event', ?3, NULL, ?4)`,
		).bind(crypto.randomUUID(), actor.id, id, now)] : []),
		...(completion ? [completion] : []),
		]);
	} catch (error) {
		if (submission.claimed) await releaseSubmission(env, actor, input.submissionId, "post").catch(() => undefined);
		if (coverKey) await env.ASSETS.delete(coverKey).catch(() => console.error("Event cover cleanup failed", coverKey));
		throw error;
	}
	return { id, duplicate: false as const };
}

export async function updatePost(
	env: Env,
	actor: AuthenticatedUser,
	input: {
		postId: string;
		organizationId: string | null;
		title: string;
		body: string;
		visibility: PostVisibility;
		status: EditablePostStatus;
		tags: string[];
		affiliationIds?: string[];
		event?: EventDetailsInput;
		projectTaskEmail?: string | null;
		attachment?: ContentImageAttachment | null;
	},
) {
	const existing = await getPostById(env, actor, input.postId);
	if (!existing) throw new PostMutationError("not-found");
	if (!existing.canEdit) throw new PostMutationError("forbidden");
	await requirePostOrganization(env, actor, input.organizationId);
	if (input.visibility === "organization" && !input.organizationId) {
		throw new PostMutationError("organization-required");
	}
	if (existing.section === "event" && !input.event) {
		throw new PostMutationError("event-details-required");
	}
	const affiliationIds = await requirePostAffiliations(env, actor, input.visibility, input.affiliationIds);
	const now = new Date().toISOString();
	const status = existing.section === "event" ? "draft" : input.status;
	const statements = [
		env.DB.prepare(
			`UPDATE posts SET organization_id = ?1, title = ?2, body = ?3,
			 visibility = ?4, status = ?5, updated_at = ?6, archived_at = NULL
			 WHERE id = ?7`,
		).bind(input.organizationId, input.title, input.body, input.visibility, status, now, input.postId),
		...(input.event ? [env.DB.prepare(
			`UPDATE events SET starts_at = ?1, ends_at = ?2, location_name = ?3,
			 location_url = ?4, registration_url = ?5, source_url = ?6, image_url = ?7,
			 moderation_status = 'pending', reviewed_by_user_id = NULL, reviewed_at = NULL, rejection_reason = NULL
			 WHERE post_id = ?8`,
		).bind(input.event.startsAt, input.event.endsAt, input.event.locationName, input.event.locationUrl, input.event.registrationUrl, input.event.sourceUrl, input.event.imageUrl, input.postId)] : []),
		...(existing.section === "project" ? [env.DB.prepare(
			`INSERT INTO projects (post_id, task_email) VALUES (?1, ?2)
			 ON CONFLICT(post_id) DO UPDATE SET task_email = excluded.task_email`,
		).bind(input.postId, input.projectTaskEmail ?? null)] : []),
		env.DB.prepare("DELETE FROM post_tags WHERE post_id = ?1").bind(input.postId),
		...input.tags.map((tag) => env.DB.prepare("INSERT INTO post_tags (post_id, tag) VALUES (?1, ?2)").bind(input.postId, tag)),
		env.DB.prepare("DELETE FROM post_affiliations WHERE post_id = ?1").bind(input.postId),
		...affiliationIds.map((affiliationId) => env.DB.prepare(
			"INSERT INTO post_affiliations (post_id, affiliation_id, created_at) VALUES (?1, ?2, ?3)",
		).bind(input.postId, affiliationId, now)),
		...(input.attachment ? [env.DB.prepare(
			`INSERT INTO attachments
			 (id, post_id, comment_id, uploaded_by_user_id, object_key, filename, content_type, byte_size, created_at)
			 VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8)`,
		).bind(input.attachment.id, input.postId, actor.id, input.attachment.objectKey, input.attachment.filename, input.attachment.contentType, input.attachment.byteSize, now)] : []),
		env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'post.updated', 'post', ?3, ?4, ?5)`,
		).bind(crypto.randomUUID(), actor.id, input.postId, JSON.stringify({ status, visibility: input.visibility, organizationId: input.organizationId, affiliationIds }), now),
		...(input.event ? [env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'event.submitted', 'event', ?3, NULL, ?4)`,
		).bind(crypto.randomUUID(), actor.id, input.postId, now)] : []),
	];
	await env.DB.batch(statements);
}

export async function archivePost(env: Env, actor: AuthenticatedUser, postId: string) {
	const existing = await getPostById(env, actor, postId);
	if (!existing) throw new PostMutationError("not-found");
	if (!existing.canEdit) throw new PostMutationError("forbidden");
	const now = new Date().toISOString();
	const results = await env.DB.batch([
		env.DB.prepare(
			`UPDATE posts SET status = 'archived', archived_at = ?1, updated_at = ?1 WHERE id = ?2`,
		).bind(now, postId),
		env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'post.archived', 'post', ?3, NULL, ?4)`,
		).bind(crypto.randomUUID(), actor.id, postId, now),
	]);
	if (results[0]?.meta.changes !== 1) throw new PostMutationError("not-found");
}

export async function deleteCommunityUpdate(env: Env, actor: AuthenticatedUser, postId: string) {
	if (actor.siteRole !== "site_admin") throw new PostMutationError("forbidden");
	const existing = await getPostById(env, actor, postId);
	if (!existing) throw new PostMutationError("not-found");
	if (existing.section !== "update") throw new PostMutationError("forbidden");
	const attachmentResult = await env.DB.prepare(
		`SELECT attachment.object_key AS objectKey
		 FROM attachments AS attachment
		 LEFT JOIN comments AS comment ON comment.id = attachment.comment_id
		 WHERE attachment.post_id = ?1 OR comment.post_id = ?1`,
	).bind(postId).all<{ objectKey: string }>();
	const now = new Date().toISOString();
	const results = await env.DB.batch([
		env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 VALUES (?1, ?2, 'post.deleted', 'post', ?3, ?4, ?5)`,
		).bind(crypto.randomUUID(), actor.id, postId, JSON.stringify({
			section: existing.section,
			title: existing.title,
			authorUserId: existing.authorUserId,
			organizationId: existing.organizationId,
		}), now),
		env.DB.prepare("DELETE FROM posts WHERE id = ?1 AND section = 'update'").bind(postId),
	]);
	if (!results[1]?.meta.changes) throw new PostMutationError("not-found");
	return attachmentResult.results.map((attachment) => attachment.objectKey);
}
