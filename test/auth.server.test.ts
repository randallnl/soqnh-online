import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import type { D1Migration } from "@cloudflare/vitest-pool-workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { sanitizeReturnTo } from "../app/lib/auth";
import { resolveWorkspaceContext, serializeWorkspaceContextCookie } from "../app/lib/workspace-context.server";
import { createInvitationEmailContent, createMagicLinkEmailContent, createMentionEmailContent, createSupportEmailContent, createWeeklyDigestEmailContent } from "../app/lib/email.server";
import {
	consumeLoginToken,
	createRandomSecret,
	createUserSession,
	getAuthenticatedUser,
	hashSecret,
	issueLoginToken,
	normalizeEmail,
	revokeUserSession,
} from "../app/lib/auth.server";
import {
	acceptInvitation,
	createInvitation,
	getInvitationByToken,
	invalidateInvitation,
	listPendingOrganizationInvitations,
} from "../app/models/invitations.server";
import {
	changeMemberStatus,
	deleteMember,
	listManagedMembers,
	listMemberAccessAudit,
} from "../app/models/members.server";
import { slugifyOrganizationName } from "../app/lib/organizations";
import { slugifyAffiliationName } from "../app/lib/affiliations";
import {
	addOrganizationAffiliation,
	addUserAffiliation,
	createAffiliation,
	getAffiliationAdministrationData,
	removeOrganizationAffiliation,
	removeUserAffiliation,
	updateAffiliation,
} from "../app/models/affiliations.server";
import {
	cancelAffiliationRequest,
	listOwnAffiliationRequests,
	listPendingAffiliationRequests,
	listRequestableAffiliations,
	reviewAffiliationRequest,
	submitAffiliationRequest,
} from "../app/models/affiliation-requests.server";
import {
	createOrganization,
	deleteOrganization,
	getOrganizationAdministrationData,
	getOrganizationBySlug,
	getOrganizationManagementData,
	listOrganizationAdministrationPage,
	listDirectoryReviewQueue,
	listManagedOrganizations,
	listVisibleOrganizations,
	removeOrganizationMembership,
	requestDirectoryParticipation,
	reviewDirectoryParticipation,
	setOrganizationMembership,
	updateOrganization,
	updateOrganizationImages,
	updateManagedOrganizationProfile,
	withdrawDirectoryParticipation,
} from "../app/models/organizations.server";
import {
	getPublishedOrganizationBySlug,
	getPublishedOrganizationMediaKey,
	listPublishedCalendarEvents,
	listPublishedRegions,
	listPublishedUpcomingCalendarEvents,
	listPublishedOrganizationUpcomingEvents,
	listPublishedOrganizations,
} from "../app/models/public-directory.server";
import {
	cancelOrganizationClaim,
	listClaimableOrganizations,
	listOwnOrganizationClaims,
	listReviewableOrganizationClaims,
	reviewOrganizationClaim,
	submitOrganizationClaim,
} from "../app/models/organization-claims.server";
import { normalizeTags } from "../app/lib/content";
import { uploadContentImage, uploadIdentityImage } from "../app/lib/media.server";
import { getContentImagePostId } from "../app/models/attachments.server";
import { filterMembers, filterOrganizations } from "../app/lib/directory-filters";
import { organizationCategoryLabel, parseOrganizationCategories, serializeOrganizationCategories } from "../app/lib/organization-categories";
import { parseOrganizationLeadership, serializeOrganizationLeadership } from "../app/lib/organization-leadership";
import { eventReviewSchema, eventScheduleSchema } from "../app/lib/event-review";
import { scraperParsers } from "../app/lib/scraper";
import {
	archivePost,
	createPost,
	deleteCommunityUpdate,
	getPostById,
	listAffiliationFeedPosts,
	listOrganizationProfileContent,
	listMemberAffiliations,
	listPostOrganizations,
	listSectionPosts,
	updatePost,
} from "../app/models/posts.server";
import {
	archiveComment,
	createComment,
	listFeedCommentPreviews,
	listPostComments,
	updateComment,
} from "../app/models/comments.server";
import {
	listMentionableMembers,
	togglePostSupport,
} from "../app/models/interactions.server";
import {
	countUnreadNotifications,
	listNotifications,
	markAllNotificationsRead,
	markNotificationRead,
} from "../app/models/notifications.server";
import {
	canModerateEvents,
	listPendingEvents,
	removeEvent,
	reviewEvent,
	updatePendingEventSchedule,
} from "../app/models/events.server";
import {
	canReadIdentityObject,
	getOwnProfileEditorData,
	getVisibleMemberProfile,
	listVisibleMembers,
	isOwnProfileComplete,
	updateOwnProfile,
} from "../app/models/profiles.server";
import { getSupportEmailRecipient, listMentionEmailRecipients, listWeeklyDigestRecipients } from "../app/models/notification-preferences.server";
import {
	getAdminOperationsData,
	listAuditEvents,
} from "../app/models/admin.server";
import {
	createManualScraperRun,
	getScraperAdministrationData,
	importScraperRecords,
	getScraperOrganizationSource,
	listScraperPartners,
	updateOrganizationScraperSettings,
} from "../app/models/scraper.server";
import { getDashboardData } from "../app/models/dashboard.server";
import { searchWorkspace } from "../app/models/search.server";
import {
	createPublicSpotlight,
	deletePublicSpotlight,
	getPublicSpotlightImageKey,
	listActivePublicSpotlights,
	listPublicSpotlightsForAdmin,
	updatePublicSpotlight,
} from "../app/models/public-spotlights.server";

declare global {
	namespace Cloudflare {
		interface Env {
			TEST_MIGRATIONS: D1Migration[];
		}
	}
}

const activeUser = {
	id: "user-active",
	email: "member@example.org",
	name: "Test Member",
	siteRole: "member" as const,
	status: "active" as const,
};

const siteAdmin = {
	id: "user-admin",
	email: "admin@example.org",
	name: "Site Admin",
	siteRole: "site_admin" as const,
	status: "active" as const,
};

const secondMember = {
	id: "user-second",
	email: "second@example.org",
	name: "Second Member",
	siteRole: "member" as const,
	status: "active" as const,
};

const thirdMember = {
	id: "user-third",
	email: "third@example.org",
	name: "Third Member",
	siteRole: "member" as const,
	status: "active" as const,
};

async function seedUser(status: "active" | "invited" | "suspended" = "active") {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES (?1, ?2, ?3, 'member', ?4, ?5, ?5, 'members')`,
	)
		.bind(
			activeUser.id,
			activeUser.email,
			activeUser.name,
			status,
			new Date().toISOString(),
		)
		.run();
}

async function seedSiteAdmin() {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES (?1, ?2, ?3, 'site_admin', 'active', ?4, ?4, 'members')`,
	)
		.bind(
			siteAdmin.id,
			siteAdmin.email,
			siteAdmin.name,
			new Date().toISOString(),
		)
		.run();
}

async function seedSecondMember(profileVisibility: "members" | "hidden" = "members") {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES (?1, ?2, ?3, 'member', 'active', ?4, ?4, ?5)`,
	)
		.bind(
			secondMember.id,
			secondMember.email,
			secondMember.name,
			new Date().toISOString(),
			profileVisibility,
		)
		.run();
}

async function seedThirdMember() {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES (?1, ?2, ?3, 'member', 'active', ?4, ?4, 'members')`,
	)
		.bind(thirdMember.id, thirdMember.email, thirdMember.name, new Date().toISOString())
		.run();
}

async function seedAdditionalSiteAdmin() {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES ('user-admin-two', 'admin-two@example.org', 'Second Admin', 'site_admin', 'active', ?1, ?1, 'members')`,
	)
		.bind(new Date().toISOString())
		.run();
}

async function seedOrganization() {
	await env.DB.prepare(
		`INSERT INTO organizations
		 (id, name, slug, status, created_at, updated_at, event_scraping_enabled)
		 VALUES ('org-one', 'Community Center', 'community-center', 'active', ?1, ?1, 0)`,
	)
		.bind(new Date().toISOString())
		.run();
}

async function seedSecondOrganization() {
	await env.DB.prepare(
		`INSERT INTO organizations
		 (id, name, slug, status, created_at, updated_at, event_scraping_enabled)
		 VALUES ('org-two', 'Shared Network Org', 'shared-network-org', 'active', ?1, ?1, 0)`,
	)
		.bind(new Date().toISOString())
		.run();
}

async function seedAffiliation(
	id = "aff-shared",
	name = "Shared Coalition",
	slug = "shared-coalition",
) {
	await env.DB.prepare(
		`INSERT INTO affiliations (id, name, slug, created_at)
		 VALUES (?1, ?2, ?3, ?4)`,
	)
		.bind(id, name, slug, new Date().toISOString())
		.run();
}

beforeAll(async () => {
	await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
	await env.DB.batch([
		env.DB.prepare("DELETE FROM submission_receipts"),
		env.DB.prepare("DELETE FROM audit_log"),
		env.DB.prepare("DELETE FROM public_spotlights"),
		env.DB.prepare("DELETE FROM scraper_imports"),
		env.DB.prepare("DELETE FROM scraper_runs"),
		env.DB.prepare("DELETE FROM notifications"),
		env.DB.prepare("DELETE FROM post_mentions"),
		env.DB.prepare("DELETE FROM attachments"),
		env.DB.prepare("DELETE FROM comments"),
		env.DB.prepare("DELETE FROM post_reactions"),
		env.DB.prepare("DELETE FROM post_tags"),
		env.DB.prepare("DELETE FROM post_affiliations"),
		env.DB.prepare("DELETE FROM events"),
		env.DB.prepare("DELETE FROM projects"),
		env.DB.prepare("DELETE FROM video_embeds"),
		env.DB.prepare("DELETE FROM posts"),
		env.DB.prepare("DELETE FROM sessions"),
		env.DB.prepare("DELETE FROM auth_tokens"),
		env.DB.prepare("DELETE FROM organization_affiliations"),
		env.DB.prepare("DELETE FROM user_affiliations"),
		env.DB.prepare("DELETE FROM affiliation_membership_requests"),
		env.DB.prepare("DELETE FROM organization_membership_claims"),
		env.DB.prepare("DELETE FROM organization_memberships"),
		env.DB.prepare("DELETE FROM invitations"),
		env.DB.prepare("DELETE FROM users"),
		env.DB.prepare("DELETE FROM organizations"),
		env.DB.prepare("DELETE FROM affiliations"),
	]);
});

describe("submission idempotency", () => {
	it("returns the original post and comment when a submission is repeated", async () => {
		await seedUser();
		const postSubmissionId = crypto.randomUUID();
		const postInput = {
			organizationId: null,
			section: "update" as const,
			title: "A single community update",
			body: "This update should only be stored once.",
			visibility: "members" as const,
			status: "published" as const,
			tags: [],
			affiliationIds: [],
			submissionId: postSubmissionId,
		};
		const firstPost = await createPost(env, activeUser, postInput);
		const repeatedPost = await createPost(env, activeUser, postInput);
		expect(firstPost).toMatchObject({ duplicate: false });
		expect(repeatedPost).toEqual({ id: firstPost.id, duplicate: true });
		expect(await env.DB.prepare("SELECT count(*) AS count FROM posts WHERE author_user_id = ?1").bind(activeUser.id).first<number>("count")).toBe(1);

		const commentSubmissionId = crypto.randomUUID();
		const commentInput = { postId: firstPost.id, parentCommentId: null, body: "This comment should also appear once.", submissionId: commentSubmissionId };
		const firstComment = await createComment(env, activeUser, commentInput);
		const repeatedComment = await createComment(env, activeUser, commentInput);
		expect(firstComment).toMatchObject({ duplicate: false });
		expect(repeatedComment).toEqual({ id: firstComment.id, mentionedUserIds: [], duplicate: true });
		expect(await env.DB.prepare("SELECT count(*) AS count FROM comments WHERE author_user_id = ?1").bind(activeUser.id).first<number>("count")).toBe(1);
	});
});

describe("public homepage spotlights", () => {
	it("lets site administrators create, order, publish, update, and delete homepage spotlights", async () => {
		await Promise.all([seedSiteAdmin(), seedUser()]);
		const firstId = crypto.randomUUID();
		const secondId = crypto.randomUUID();
		const base = {
			eyebrow: "Community spotlight",
			message: "A public feature with enough detail to explain why this work matters.",
			imageAlt: "Community members gathering outside",
			photoCredit: "Photo by Community Photographer",
			primaryButtonLabel: "Learn more",
			primaryButtonUrl: "/directory",
			secondaryButtonLabel: null,
			secondaryButtonUrl: null,
		};
		await createPublicSpotlight(env, siteAdmin, { ...base, id: firstId, headline: "Second feature", imageObjectKey: `spotlight-images/${firstId}.jpg`, sortOrder: 20, isActive: true });
		await createPublicSpotlight(env, siteAdmin, { ...base, id: secondId, headline: "First feature", imageObjectKey: `spotlight-images/${secondId}.jpg`, sortOrder: 10, isActive: false });

		expect((await listPublicSpotlightsForAdmin(env)).map((item) => item.headline)).toEqual(["First feature", "Second feature"]);
		expect((await listActivePublicSpotlights(env)).map((item) => item.headline)).toEqual(["Second feature"]);
		await expect(getPublicSpotlightImageKey(env, firstId)).resolves.toBe(`spotlight-images/${firstId}.jpg`);

		const images = await updatePublicSpotlight(env, siteAdmin, { ...base, spotlightId: secondId, headline: "Updated first feature", imageObjectKey: `spotlight-images/${secondId}-new.jpg`, sortOrder: 5, isActive: true });
		expect(images).toEqual({ previousImageObjectKey: `spotlight-images/${secondId}.jpg`, imageObjectKey: `spotlight-images/${secondId}-new.jpg` });
		expect((await listActivePublicSpotlights(env)).map((item) => item.headline)).toEqual(["Updated first feature", "Second feature"]);

		await expect(createPublicSpotlight(env, activeUser, { ...base, id: crypto.randomUUID(), headline: "Not allowed", imageObjectKey: "spotlight-images/no.jpg", sortOrder: 0, isActive: true })).rejects.toMatchObject({ reason: "forbidden" });
		await expect(deletePublicSpotlight(env, siteAdmin, firstId)).resolves.toBe(`spotlight-images/${firstId}.jpg`);
		await expect(getPublicSpotlightImageKey(env, firstId)).resolves.toBeNull();
		const actions = await env.DB.prepare("SELECT action FROM audit_log WHERE entity_type = 'public_spotlight' ORDER BY created_at, rowid").all<{ action: string }>();
		expect(actions.results.map((entry) => entry.action)).toEqual(["public_spotlight.created", "public_spotlight.created", "public_spotlight.updated", "public_spotlight.deleted"]);
	});
});

describe("directory filters", () => {
	it("searches and combines organization and member filters", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedOrganization();
		await seedSecondOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-two", userId: secondMember.id, role: "viewer" });
		await env.DB.prepare("UPDATE organizations SET summary = 'Peer support and community care', category = 'Community services\nHealth & Wellness', region = 'Capital Area' WHERE id = 'org-one'").run();
		await env.DB.prepare("UPDATE users SET profile_title = 'Community organizer', location = 'Concord' WHERE id = ?1").bind(activeUser.id).run();

		const organizations = await listVisibleOrganizations(env, activeUser);
		expect(filterOrganizations(organizations, { query: "peer support", category: "Community services", region: "Capital Area", affiliationId: "aff-shared" }).map((organization) => organization.id)).toEqual(["org-one"]);
		expect(filterOrganizations(organizations, { query: "", category: "Health & Wellness", region: "", affiliationId: "" }).map((organization) => organization.id)).toEqual(["org-one"]);
		expect(filterOrganizations(organizations, { query: "missing", category: "", region: "", affiliationId: "" })).toEqual([]);

		const members = await listVisibleMembers(env, siteAdmin);
		expect(filterMembers(members, { query: "organizer", organizationId: "org-one", location: "Concord" }).map((member) => member.id)).toEqual([activeUser.id]);
		expect(filterMembers(members, { query: "", organizationId: "org-two", location: "" }).map((member) => member.id)).toEqual([secondMember.id]);
	});
});

describe("member profiles", () => {
	it("shows opted-in member profiles across affiliations while keeping affiliation details private", async () => {
		await Promise.all([seedUser(), seedSecondMember(), seedThirdMember()]);
		await seedSiteAdmin();
		await seedAffiliation();
		await seedAffiliation("aff-other", "Other Coalition", "other-coalition");
		const now = new Date().toISOString();
		await env.DB.batch([
			env.DB.prepare("INSERT INTO user_affiliations (user_id, affiliation_id, created_at) VALUES (?1, ?2, ?3)").bind(activeUser.id, "aff-shared", now),
			env.DB.prepare("INSERT INTO user_affiliations (user_id, affiliation_id, created_at) VALUES (?1, ?2, ?3)").bind(secondMember.id, "aff-shared", now),
			env.DB.prepare("INSERT INTO user_affiliations (user_id, affiliation_id, created_at) VALUES (?1, ?2, ?3)").bind(thirdMember.id, "aff-other", now),
			env.DB.prepare("UPDATE users SET avatar_object_key = 'profile-photos/second.jpg' WHERE id = ?1").bind(secondMember.id),
		]);

		const memberDirectory = await listVisibleMembers(env, activeUser);
		expect(memberDirectory).toSatisfy((members: Awaited<ReturnType<typeof listVisibleMembers>>) =>
			members.map((member) => member.id).sort().join(",") === "user-active,user-admin,user-second,user-third",
		);
		expect(memberDirectory.find((member) => member.id === activeUser.id)?.affiliationNames).toBe("Shared Coalition");
		expect(memberDirectory.find((member) => member.id === secondMember.id)?.affiliationNames).toBeNull();

		const privateMemberProfile = await getVisibleMemberProfile(env, activeUser, secondMember.id);
		expect(privateMemberProfile).toMatchObject({ affiliationNames: null, affiliations: [] });
		const ownProfile = await getVisibleMemberProfile(env, activeUser, activeUser.id);
		expect(ownProfile?.affiliations.map((affiliation) => affiliation.id)).toEqual(["aff-shared"]);
		const adminProfile = await getVisibleMemberProfile(env, siteAdmin, secondMember.id);
		expect(adminProfile?.affiliations.map((affiliation) => affiliation.id)).toEqual(["aff-shared"]);
		await expect(getVisibleMemberProfile(env, activeUser, thirdMember.id)).resolves.toMatchObject({ id: thirdMember.id, affiliationNames: null, affiliations: [] });
		await expect(canReadIdentityObject(env, activeUser, "profile-photos/second.jpg")).resolves.toBe(true);
		await expect(canReadIdentityObject(env, thirdMember, "profile-photos/second.jpg")).resolves.toBe(true);

		await env.DB.prepare("UPDATE users SET profile_visibility = 'hidden' WHERE id = ?1").bind(secondMember.id).run();
		expect((await listVisibleMembers(env, activeUser)).map((member) => member.id)).not.toContain(secondMember.id);
		await expect(getVisibleMemberProfile(env, activeUser, secondMember.id)).resolves.toBeNull();
		await expect(canReadIdentityObject(env, activeUser, "profile-photos/second.jpg")).resolves.toBe(false);
	});

	it("updates a member's own directory profile without changing admin-assigned affiliations", async () => {
		await seedUser();
		await seedSiteAdmin();
		await seedAffiliation();
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		await expect(isOwnProfileComplete(env, activeUser)).resolves.toBe(false);
		await updateOwnProfile(env, activeUser, {
			name: "Updated Member",
			profileTitle: "Community organizer",
			pronouns: "they/them",
			bio: "Building durable community connections.",
			location: "Concord, NH",
			websiteUrl: "https://example.org",
			profileVisibility: "hidden",
			avatarObjectKey: "profile-photos/user-active.jpg",
			mentionEmailEnabled: false,
			supportEmailEnabled: false,
			weeklyDigestEnabled: true,
		});

		await expect(getVisibleMemberProfile(env, activeUser, activeUser.id)).resolves.toMatchObject({
			name: "Updated Member",
			profileTitle: "Community organizer",
			profileVisibility: "hidden",
			avatarObjectKey: "profile-photos/user-active.jpg",
		});
		await expect(env.DB.prepare("SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1").bind(activeUser.id).first<string>("affiliation_id")).resolves.toBe("aff-shared");
		await expect(getOwnProfileEditorData(env, activeUser)).resolves.toMatchObject({
			profile: { mentionEmailEnabled: false, supportEmailEnabled: false, weeklyDigestEnabled: true },
		});
		await expect(isOwnProfileComplete(env, activeUser)).resolves.toBe(true);
	});

	it("enables email notifications by default and honors each preference independently", async () => {
		await Promise.all([seedUser(), seedSecondMember()]);
		expect((await listMentionEmailRecipients(env, [activeUser.id, secondMember.id])).map((member) => member.id)).toEqual([activeUser.id, secondMember.id]);
		expect(await getSupportEmailRecipient(env, activeUser.id)).toMatchObject({ id: activeUser.id });
		expect((await listWeeklyDigestRecipients(env)).map((member) => member.id)).toEqual([activeUser.id, secondMember.id]);

		await env.DB.prepare("UPDATE users SET mention_email_enabled = 0 WHERE id = ?1").bind(activeUser.id).run();
		await env.DB.prepare("UPDATE users SET support_email_enabled = 0 WHERE id = ?1").bind(activeUser.id).run();
		await env.DB.prepare("UPDATE users SET weekly_digest_enabled = 0 WHERE id = ?1").bind(secondMember.id).run();

		expect((await listMentionEmailRecipients(env, [activeUser.id, secondMember.id])).map((member) => member.id)).toEqual([secondMember.id]);
		expect(await getSupportEmailRecipient(env, activeUser.id)).toBeNull();
		expect((await listWeeklyDigestRecipients(env)).map((member) => member.id)).toEqual([activeUser.id]);
	});
});

describe("affiliation membership requests", () => {
	it("keeps affiliation access pending until a site administrator approves it", async () => {
		await Promise.all([seedUser(), seedSecondMember(), seedSiteAdmin()]);
		await seedAffiliation();
		expect(await listRequestableAffiliations(env, activeUser)).toEqual([
			expect.objectContaining({ id: "aff-shared", hasEffectiveAccess: false, hasPendingRequest: false }),
		]);

		const request = await submitAffiliationRequest(env, activeUser, "aff-shared");
		await expect(env.DB.prepare("SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1").bind(activeUser.id).first()).resolves.toBeNull();
		await expect(listOwnAffiliationRequests(env, activeUser)).resolves.toEqual([
			expect.objectContaining({ id: request.id, affiliationName: "Shared Coalition", status: "pending" }),
		]);
		await expect(listPendingAffiliationRequests(env)).resolves.toEqual([
			expect.objectContaining({ id: request.id, userEmail: activeUser.email }),
		]);
		await expect(submitAffiliationRequest(env, activeUser, "aff-shared")).rejects.toMatchObject({ reason: "already-pending" });
		await expect(reviewAffiliationRequest(env, secondMember, { requestId: request.id, decision: "approve", reason: null })).rejects.toMatchObject({ reason: "forbidden" });

		await reviewAffiliationRequest(env, siteAdmin, { requestId: request.id, decision: "approve", reason: null });
		await expect(env.DB.prepare("SELECT affiliation_id FROM user_affiliations WHERE user_id = ?1").bind(activeUser.id).first<string>("affiliation_id")).resolves.toBe("aff-shared");
		await expect(listPendingAffiliationRequests(env)).resolves.toEqual([]);
		expect(await listRequestableAffiliations(env, activeUser)).toEqual([
			expect.objectContaining({ id: "aff-shared", hasDirectAccess: true, hasEffectiveAccess: true, hasPendingRequest: false }),
		]);
		await expect(submitAffiliationRequest(env, activeUser, "aff-shared")).rejects.toMatchObject({ reason: "already-member" });
		expect(await env.DB.prepare("SELECT count(*) AS count FROM notifications WHERE user_id = ?1 AND type = 'membership'").bind(activeUser.id).first<number>("count")).toBe(1);
		expect(await env.DB.prepare("SELECT count(*) AS count FROM audit_log WHERE action IN ('affiliation.request_submitted', 'affiliation.request_approved')").first<number>("count")).toBe(2);
	});

	it("allows members to cancel and resubmit rejected affiliation requests", async () => {
		await Promise.all([seedUser(), seedSiteAdmin()]);
		await seedAffiliation();
		const first = await submitAffiliationRequest(env, activeUser, "aff-shared");
		await cancelAffiliationRequest(env, activeUser, first.id);
		await expect(cancelAffiliationRequest(env, activeUser, first.id)).rejects.toMatchObject({ reason: "request-unavailable" });
		const second = await submitAffiliationRequest(env, activeUser, "aff-shared");
		await reviewAffiliationRequest(env, siteAdmin, { requestId: second.id, decision: "reject", reason: "Please confirm participation with the coalition lead." });
		await expect(listOwnAffiliationRequests(env, activeUser)).resolves.toEqual(expect.arrayContaining([
			expect.objectContaining({ id: second.id, status: "rejected", reviewReason: "Please confirm participation with the coalition lead." }),
			expect.objectContaining({ id: first.id, status: "cancelled" }),
		]));
	});
});

describe("organization membership claims", () => {
	it("keeps a self-selected role pending until a site administrator approves it", async () => {
		await Promise.all([seedUser(), seedSiteAdmin()]);
		await seedOrganization();
		const claimable = await listClaimableOrganizations(env, activeUser);
		expect(claimable).toEqual([expect.objectContaining({ id: "org-one", currentRole: null, hasPendingClaim: false })]);
		const claim = await submitOrganizationClaim(env, activeUser, {
			organizationId: "org-one",
			requestedRole: "contributor",
		});
		expect(await env.DB.prepare("SELECT role FROM organization_memberships WHERE organization_id = 'org-one' AND user_id = ?1").bind(activeUser.id).first()).toBeNull();
		expect(await listOwnOrganizationClaims(env, activeUser)).toEqual([
			expect.objectContaining({ id: claim.id, status: "pending", requestedRole: "contributor" }),
		]);
		expect(await listReviewableOrganizationClaims(env, siteAdmin)).toEqual([
			expect.objectContaining({ id: claim.id, userId: activeUser.id }),
		]);

		await reviewOrganizationClaim(env, siteAdmin, { claimId: claim.id, decision: "approve", reason: null });
		expect(await env.DB.prepare("SELECT role FROM organization_memberships WHERE organization_id = 'org-one' AND user_id = ?1").bind(activeUser.id).first<string>("role")).toBe("contributor");
		expect((await listOwnOrganizationClaims(env, activeUser))[0]).toMatchObject({ status: "approved" });
		expect(await listNotifications(env, activeUser)).toEqual([expect.objectContaining({ type: "membership", targetUrl: "/profile", body: expect.stringContaining("approved") })]);
		expect(await env.DB.prepare("SELECT count(*) AS count FROM audit_log WHERE action IN ('organization.claim_submitted', 'organization.claim_approved')").first<number>("count")).toBe(2);
	});

	it("scopes review to the organization and prevents self-approval", async () => {
		await Promise.all([seedUser(), seedSiteAdmin(), seedSecondMember(), seedThirdMember()]);
		await seedOrganization();
		await seedSecondOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "org_admin" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-two", userId: thirdMember.id, role: "org_admin" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "viewer" });
		const claim = await submitOrganizationClaim(env, activeUser, { organizationId: "org-one", requestedRole: "org_admin" });

		expect((await listReviewableOrganizationClaims(env, secondMember)).map((item) => item.id)).toEqual([claim.id]);
		expect(await listReviewableOrganizationClaims(env, thirdMember)).toEqual([]);
		await expect(reviewOrganizationClaim(env, thirdMember, { claimId: claim.id, decision: "approve", reason: null })).rejects.toMatchObject({ reason: "forbidden" });
		await expect(reviewOrganizationClaim(env, activeUser, { claimId: claim.id, decision: "approve", reason: null })).rejects.toMatchObject({ reason: "self-review" });
	});

	it("supports cancellation and resubmission after a rejected claim", async () => {
		await Promise.all([seedUser(), seedSiteAdmin()]);
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		const first = await submitOrganizationClaim(env, activeUser, { organizationId: "org-one", requestedRole: "viewer" });
		await expect(submitOrganizationClaim(env, activeUser, { organizationId: "org-one", requestedRole: "contributor" })).rejects.toMatchObject({ reason: "already-pending" });
		await cancelOrganizationClaim(env, activeUser, first.id);
		const second = await submitOrganizationClaim(env, activeUser, { organizationId: "org-one", requestedRole: "contributor" });
		await reviewOrganizationClaim(env, siteAdmin, { claimId: second.id, decision: "reject", reason: "Please confirm your role with the organization." });
		const third = await submitOrganizationClaim(env, activeUser, { organizationId: "org-one", requestedRole: "viewer" });
		expect(third.id).not.toBe(second.id);
	});
});

describe("admin operations", () => {
	it("summarizes pending work and recent system activity", async () => {
		await Promise.all([seedUser(), seedSiteAdmin(), seedSecondMember()]);
		await seedOrganization();
		await seedAffiliation();
		const now = new Date().toISOString();
		const future = new Date(Date.now() + 86_400_000).toISOString();
		await env.DB.batch([
			env.DB.prepare("UPDATE organizations SET directory_status = 'pending' WHERE id = 'org-one'"),
			env.DB.prepare(
				`INSERT INTO organization_membership_claims
				 (id, organization_id, user_id, requested_role, status, created_at, updated_at)
				 VALUES ('claim-ops', 'org-one', ?1, 'viewer', 'pending', ?2, ?2)`,
			).bind(activeUser.id, now),
			env.DB.prepare(
				`INSERT INTO invitations
				 (id, email, invited_role, token_hash, invited_by_user_id, expires_at, created_at)
				 VALUES ('invite-ops', 'pending@example.org', 'viewer', 'ops-token', ?1, ?2, ?3)`,
			).bind(siteAdmin.id, future, now),
			env.DB.prepare(
				`INSERT INTO posts
				 (id, organization_id, author_user_id, section, title, body, visibility, status, created_at, updated_at)
				 VALUES ('00000000-0000-4000-8000-000000000099', 'org-one', ?1, 'event', 'Pending event', 'Review me', 'members', 'draft', ?2, ?2)`,
			).bind(activeUser.id, now),
			env.DB.prepare(
				`INSERT INTO events (post_id, starts_at, moderation_status)
				 VALUES ('00000000-0000-4000-8000-000000000099', ?1, 'pending')`,
			).bind(future),
			env.DB.prepare(
				`INSERT INTO posts
				 (id, author_user_id, section, title, body, visibility, status, created_at, updated_at)
				 VALUES
				 ('00000000-0000-4000-8000-000000000100', ?1, 'update', 'Published update', 'Community news', 'members', 'published', ?2, ?2),
				 ('00000000-0000-4000-8000-000000000101', ?1, 'project', 'Published project', 'Collaboration details', 'members', 'published', ?2, ?2),
				 ('00000000-0000-4000-8000-000000000102', ?1, 'event', 'Published event', 'Event details', 'members', 'published', ?2, ?2)`,
			).bind(siteAdmin.id, now),
			env.DB.prepare(
				`INSERT INTO events (post_id, starts_at, moderation_status)
				 VALUES ('00000000-0000-4000-8000-000000000102', ?1, 'approved')`,
			).bind(future),
			env.DB.prepare(
				`INSERT INTO posts
				 (id, author_user_id, section, title, body, visibility, status, created_at, updated_at)
				 VALUES ('00000000-0000-4000-8000-000000000103', ?1, 'event', 'Stale pending event', 'Already published and not actionable', 'members', 'published', ?2, ?2)`,
			).bind(siteAdmin.id, now),
			env.DB.prepare(
				`INSERT INTO events (post_id, starts_at, moderation_status)
				 VALUES ('00000000-0000-4000-8000-000000000103', ?1, 'pending')`,
			).bind(future),
			env.DB.prepare(
				`INSERT INTO scraper_runs
				 (id, trigger_type, status, failure_count, error_message, started_at, created_at, updated_at)
				 VALUES ('run-ops', 'manual', 'failed', 1, 'Partner timeout', ?1, ?1, ?1)`,
			).bind(now),
			env.DB.prepare(
				`INSERT INTO audit_log
				 (id, actor_user_id, action, entity_type, entity_id, created_at)
				 VALUES ('audit-ops', ?1, 'organization.updated', 'organization', 'org-one', ?2)`,
			).bind(siteAdmin.id, now),
		]);

		const data = await getAdminOperationsData(env);
		expect(data.metrics).toMatchObject({
			activeMembers: 3,
			activeOrganizations: 1,
			affiliations: 1,
			publishedUpdates: 1,
			publishedProjects: 1,
			publishedEvents: 1,
			pendingEvents: 1,
			pendingOrganizationClaims: 1,
			pendingDirectoryOptIns: 1,
			activeInvitations: 1,
		});
		expect((await listPendingEvents(env, siteAdmin)).map((event) => event.postId)).toEqual([
			"00000000-0000-4000-8000-000000000099",
		]);
		expect(data.latestScraperRun).toMatchObject({ status: "failed", errorMessage: "Partner timeout" });
		expect(data.recentAuditEvents[0]).toMatchObject({ action: "organization.updated", entityLabel: "Community Center" });
	});

	it("filters the audit viewer by entity type", async () => {
		await Promise.all([seedUser(), seedSiteAdmin()]);
		const now = new Date().toISOString();
		await env.DB.batch([
			env.DB.prepare(
				`INSERT INTO audit_log (id, actor_user_id, action, entity_type, entity_id, created_at)
				 VALUES ('audit-user-ops', ?1, 'member.restored', 'user', ?2, ?3)`,
			).bind(siteAdmin.id, activeUser.id, now),
			env.DB.prepare(
				`INSERT INTO audit_log (id, actor_user_id, action, entity_type, entity_id, created_at)
				 VALUES ('audit-session-ops', ?1, 'auth.login_succeeded', 'session', 'session-1', ?2)`,
			).bind(activeUser.id, now),
		]);

		const result = await listAuditEvents(env, { entityType: "user", page: 1 });
		expect(result.total).toBe(1);
		expect(result.events).toHaveLength(1);
		expect(result.events[0]).toMatchObject({ entityType: "user", entityLabel: "Test Member" });
	});
});

describe("partner event scraper imports", () => {
	const scrapedEvent = {
		partner: "Community Center",
		title: "Queer Community Picnic",
		start_date: "2026-09-12",
		end_date: "",
		start_time: "13:30",
		end_time: "",
		location: "Concord, NH",
		description: "An afternoon together.",
		image_url: "https://example.org/picnic.jpg",
		url: "https://example.org/events/picnic",
		source_url: "https://example.org/events",
		kind: "event",
		scraped_at: "2026-08-13T18:00:00Z",
	};

	it("offers every parser supported by the scraper Worker", () => {
		expect(scraperParsers).toContain("embedded_calendar");
		expect(scraperParsers).toContain("mobilize_events");
		expect(scraperParsers).toContain("wix_events");
		expect(scraperParsers).toContain("wp_event_manager");
	});

	it("accepts Wix Events as an organization scraper source", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		await updateOrganizationScraperSettings(env, siteAdmin, {
			organizationId: "org-one",
			eventSourceUrl: "https://example.org/event-list",
			eventParser: "wix_events",
			eventScrapingEnabled: true,
		});
		expect(await listScraperPartners(env)).toEqual([
			{ name: "Community Center", url: "https://example.org/event-list", parser: "wix_events" },
		]);
		expect(await getScraperOrganizationSource(env, "org-one")).toMatchObject({
			eventSourceUrl: "https://example.org/event-list",
			eventParser: "wix_events",
		});
	});

	it("publishes only enabled active organizations to the scraper", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		await updateOrganizationScraperSettings(env, siteAdmin, {
			organizationId: "org-one",
			eventSourceUrl: "https://example.org/events",
			eventParser: "generic_links",
			eventScrapingEnabled: true,
		});

		await expect(listScraperPartners(env)).resolves.toEqual([
			{ name: "Community Center", url: "https://example.org/events", parser: "generic_links" },
		]);
		await expect(getScraperOrganizationSource(env, "org-one")).resolves.toEqual({
			id: "org-one",
			name: "Community Center",
			eventSourceUrl: "https://example.org/events",
			eventParser: "generic_links",
		});
	});

	it("imports new events into moderation and updates a pending repeat", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		const first = await importScraperRecords(env, [scrapedEvent], null);
		expect(first).toMatchObject({ imported: 1, new: 1, updated: 0, skipped: 0 });

		const imported = await env.DB.prepare(
			`SELECT p.title, p.body, p.status, e.starts_at AS startsAt,
			 e.moderation_status AS moderationStatus
			 FROM posts AS p JOIN events AS e ON e.post_id = p.id
			 WHERE p.author_user_id = 'system:event-scraper'`,
		).first<{ title: string; body: string; status: string; startsAt: string; moderationStatus: string }>();
		expect(imported).toMatchObject({
			title: "Queer Community Picnic",
			status: "draft",
			startsAt: "2026-09-12T13:30",
			moderationStatus: "pending",
		});
		await expect(env.DB.prepare(
			"SELECT count(*) AS count FROM post_affiliations WHERE post_id IN (SELECT id FROM posts WHERE author_user_id = 'system:event-scraper')",
		).first<number>("count")).resolves.toBe(0);

		const repeat = await importScraperRecords(env, [{ ...scrapedEvent, description: "Updated details." }], null);
		expect(repeat).toMatchObject({ imported: 1, new: 0, updated: 1, skipped: 0 });
		await expect(env.DB.prepare(
			"SELECT body FROM posts WHERE author_user_id = 'system:event-scraper'",
		).first<string>("body")).resolves.toBe("Updated details.");
		await expect(env.DB.prepare(
			"SELECT count(*) AS count FROM post_affiliations WHERE post_id IN (SELECT id FROM posts WHERE author_user_id = 'system:event-scraper')",
		).first<number>("count")).resolves.toBe(0);
		await expect(getScraperAdministrationData(env)).resolves.toMatchObject({ pendingEventCount: 1 });

		const rerunId = await createManualScraperRun(env, siteAdmin);
		const corrected = await importScraperRecords(env, [{
			...scrapedEvent,
			title: "Corrected Community Picnic",
			start_date: "2026-09-13",
			description: "Corrected parser output.",
		}], rerunId);
		expect(corrected).toMatchObject({ imported: 1, new: 0, updated: 1, skipped: 0 });
		await expect(env.DB.prepare(
			`SELECT p.title, p.body, e.starts_at AS startsAt
			 FROM posts AS p JOIN events AS e ON e.post_id = p.id
			 WHERE p.author_user_id = 'system:event-scraper'`,
		).all()).resolves.toMatchObject({
			results: [{
				title: "Corrected Community Picnic",
				body: "Corrected parser output.",
				startsAt: "2026-09-13T13:30",
			}],
		});
	});

	it("normalizes Mobilize 12-hour event times during import", async () => {
		await seedOrganization();
		const result = await importScraperRecords(env, [{
			...scrapedEvent,
			start_time: "11:00 AM",
			end_time: "4:00 PM",
		}], null);

		expect(result).toMatchObject({ imported: 1, new: 1, invalid: 0 });
		await expect(env.DB.prepare(
			"SELECT starts_at AS startsAt, ends_at AS endsAt FROM events LIMIT 1",
		).first<{ startsAt: string; endsAt: string }>()).resolves.toEqual({
			startsAt: "2026-09-12T11:00",
			endsAt: "2026-09-12T16:00",
		});
	});

	it("rejects scraper dates rolled into a future year when the source text has an explicit year", async () => {
		await seedOrganization();
		const result = await importScraperRecords(env, [{
			...scrapedEvent,
			title: "School Supply Drive",
			start_date: "2027-06-01",
			end_date: "2027-08-01",
			description: "Sun, Jun 1, 2025 9:00 AM Fri, Aug 1, 2025 10:00 AM Help students get ready for school.",
		}], null);

		expect(result).toMatchObject({ imported: 0, new: 0, invalid: 1, skipped: 1 });
		await expect(env.DB.prepare("SELECT count(*) AS count FROM events").first<number>("count"))
			.resolves.toBe(0);
	});

	it("does not overwrite an approved scraper event", async () => {
		await seedOrganization();
		await importScraperRecords(env, [scrapedEvent], null);
		const postId = await env.DB.prepare(
			"SELECT post_id AS postId FROM events LIMIT 1",
		).first<string>("postId");
		await env.DB.batch([
			env.DB.prepare("UPDATE events SET moderation_status = 'approved' WHERE post_id = ?1").bind(postId),
			env.DB.prepare("UPDATE posts SET status = 'published' WHERE id = ?1").bind(postId),
		]);

		const result = await importScraperRecords(env, [{ ...scrapedEvent, title: "Changed title" }], null);
		expect(result).toMatchObject({ imported: 0, new: 0, updated: 0, skipped: 1, duplicates: 1 });
		await expect(env.DB.prepare("SELECT title FROM posts WHERE id = ?1").bind(postId).first<string>("title"))
			.resolves.toBe("Queer Community Picnic");
	});

	it("keeps unchanged rejected scraper events out of moderation until explicitly re-scraped", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		await importScraperRecords(env, [scrapedEvent], null);
		const postId = await env.DB.prepare("SELECT post_id AS postId FROM events LIMIT 1").first<string>("postId");

		await reviewEvent(env, siteAdmin, {
			postId: postId!,
			decision: "reject",
			reason: "This source record is not an event we want to publish.",
		});
		expect(await listPendingEvents(env, siteAdmin)).toEqual([]);

		const scheduledRepeat = await importScraperRecords(env, [scrapedEvent], null);
		expect(scheduledRepeat).toMatchObject({ imported: 0, updated: 0, skipped: 1, duplicates: 1 });
		expect(await listPendingEvents(env, siteAdmin)).toEqual([]);
		await expect(env.DB.prepare(
			"SELECT moderation_status AS moderationStatus FROM events WHERE post_id = ?1",
		).bind(postId).first<string>("moderationStatus")).resolves.toBe("rejected");

		const explicitRerun = await importScraperRecords(env, [scrapedEvent], null, { requeueRejected: true });
		expect(explicitRerun).toMatchObject({ imported: 1, updated: 1, skipped: 0 });
		expect((await listPendingEvents(env, siteAdmin)).map((event) => event.postId)).toEqual([postId]);
	});
});

describe("invitation email content", () => {
	it("explains the invitation, onboarding, role, expiration, and privacy in both formats", () => {
		const content = createInvitationEmailContent({
			link: "https://soqnh.example/invite/accept?token=secure-token",
			organizationName: "Community Center",
			invitedRole: "contributor",
			invitedByName: "Site Administrator",
		});

		expect(content.subject).toBe("You’re invited to NH Connect");
		for (const body of [content.text, content.html]) {
			expect(body).toContain("Site Administrator");
			expect(body).toContain("Contributor");
			expect(body).toContain("Community Center");
			expect(body).toContain("Complete your member profile");
			expect(body).toContain("expires in 7 days");
			expect(body).toContain("affiliation assignments");
		}
	});

	it("escapes personalized values and the invitation URL in HTML", () => {
		const content = createInvitationEmailContent({
			link: "https://soqnh.example/invite?token=a&next=\"profile\"",
			organizationName: "Community <Center>",
			invitedRole: "viewer",
			invitedByName: "Alex & Taylor",
		});

		expect(content.html).toContain("Community &lt;Center&gt;");
		expect(content.html).toContain("Alex &amp; Taylor");
		expect(content.html).toContain("token=a&amp;next=&quot;profile&quot;");
		expect(content.html).not.toContain("Community <Center>");
	});
});

describe("magic link email content", () => {
	it("provides a branded sign-in action and security guidance in both formats", () => {
		const content = createMagicLinkEmailContent({
			link: "https://soqnh.example/auth/verify?token=secure-token",
			logoUrl: "https://soqnh.example/brand/queerlective-round.png",
		});

		expect(content.subject).toBe("Your secure NH Connect sign-in link");
		for (const body of [content.text, content.html]) {
			expect(body).toContain("NH Connect");
			expect(body).toContain("expires in 15 minutes");
			expect(body).toContain("only be used once");
			expect(body).toContain("secure-token");
		}
		expect(content.html).toContain("Sign in to NH Connect");
		expect(content.html).toContain("queerlective-round.png");
	});

	it("escapes the sign-in and logo URLs in HTML", () => {
		const content = createMagicLinkEmailContent({
			link: "https://soqnh.example/auth/verify?token=a&next=\"profile\"",
			logoUrl: "https://soqnh.example/logo.png?size=small&mode=round",
		});

		expect(content.html).toContain("token=a&amp;next=&quot;profile&quot;");
		expect(content.html).toContain("size=small&amp;mode=round");
		expect(content.html).not.toContain("token=a&next=\"profile\"");
	});
});

describe("member notification email content", () => {
	it("creates safe, actionable mention emails with a preference link", () => {
		const content = createMentionEmailContent({
			recipientName: "Alex <Member>",
			actorName: "Taylor & Sam",
			kind: "comment",
			link: "https://connect.example/posts/one#comment-two",
			preferencesLink: "https://connect.example/profile",
		});

		expect(content.subject).toContain("Taylor & Sam");
		expect(content.text).toContain("mentioned you in a comment");
		expect(content.text).toContain("https://connect.example/profile");
		expect(content.html).toContain("Taylor &amp; Sam");
		expect(content.html).toContain("Alex &lt;Member&gt;");
	});

	it("creates actionable support emails with a preference link", () => {
		const content = createSupportEmailContent({
			recipientName: "Alex <Member>",
			actorName: "Taylor & Sam",
			postTitle: "A community win",
			postKind: "community update",
			link: "https://connect.example/posts/one",
			preferencesLink: "https://connect.example/profile",
		});

		expect(content.subject).toContain("Taylor & Sam");
		expect(content.text).toContain("supported your community update");
		expect(content.text).toContain("https://connect.example/profile");
		expect(content.html).toContain("Taylor &amp; Sam");
		expect(content.html).toContain("Alex &lt;Member&gt;");
		expect(content.html).not.toContain("Alex <Member>");
	});

	it("groups accessible activity into the weekly digest", () => {
		const content = createWeeklyDigestEmailContent({
			recipientName: "Alex",
			appOrigin: "https://connect.example/",
			updates: [{ id: "update-one", title: "Mutual aid update", organizationName: "Community Center", createdAt: "2026-09-30T14:00:00.000Z" }],
			projects: [],
			events: [{ id: "event-one", title: "Community gathering", organizationName: null, createdAt: "2026-09-29T14:00:00.000Z", eventStartsAt: "2026-10-10T18:00:00.000Z", imageUrl: "https://images.example/community.jpg?width=320&fit=cover" }],
		});

		for (const body of [content.text, content.html]) {
			expect(body).toContain("Mutual aid update");
			expect(body).toContain("Community gathering");
			expect(body).toContain("notification preferences");
		}
		expect(content.text).toContain("https://connect.example/posts/update-one");
		expect(content.html).toContain("https://connect.example/brand/queerlective-logo.png");
		expect(content.html).toContain("https://images.example/community.jpg?width=320&amp;fit=cover");
		expect(content.html).toContain('width="104" height="72"');
	});

	it("does not render unsafe event image protocols", () => {
		const content = createWeeklyDigestEmailContent({
			recipientName: null,
			appOrigin: "https://connect.example",
			updates: [],
			projects: [],
			events: [{ id: "event-one", title: "Community gathering", organizationName: null, createdAt: "2026-09-29T14:00:00.000Z", eventStartsAt: "2026-10-10T18:00:00.000Z", imageUrl: "javascript:alert(1)" }],
		});

		expect(content.html).not.toContain("javascript:");
	});
});

describe("authentication primitives", () => {
	it("creates random secrets and stable SHA-256 hashes", async () => {
		const first = createRandomSecret();
		const second = createRandomSecret();

		expect(first).toMatch(/^[a-f0-9]{64}$/);
		expect(second).toMatch(/^[a-f0-9]{64}$/);
		expect(first).not.toBe(second);
		expect(await hashSecret(first)).toBe(await hashSecret(first));
		expect(await hashSecret(first)).not.toBe(first);
	});

	it("normalizes email addresses and rejects external return URLs", () => {
		expect(normalizeEmail("  Member@Example.ORG ")).toBe("member@example.org");
		expect(sanitizeReturnTo("/events?view=month")).toBe(
			"/events?view=month",
		);
		expect(sanitizeReturnTo("https://attacker.example/path")).toBe("/home");
		expect(sanitizeReturnTo("//attacker.example/path")).toBe("/home");
	});

	it("creates stable organization slugs", () => {
		expect(slugifyOrganizationName("  Seacoast Pride & Community  ")).toBe(
			"seacoast-pride-community",
		);
	});

	it("creates stable affiliation slugs", () => {
		expect(slugifyAffiliationName("  NH Queer Consortium  ")).toBe(
			"nh-queer-consortium",
		);
	});
});

describe("workspace context", () => {
	const affiliations = [{ id: "aff-shared", name: "Shared Coalition", slug: "shared-coalition" }];

	it("defaults to General workspace and only restores an available affiliation", () => {
		const baseRequest = new Request("https://connect.queerlective.com/home");
		expect(resolveWorkspaceContext(baseRequest, affiliations)).toMatchObject({ kind: "general", name: "General workspace" });

		const setCookie = serializeWorkspaceContextCookie(baseRequest, "aff-shared");
		const request = new Request("https://connect.queerlective.com/events", { headers: { Cookie: setCookie.split(";")[0] } });
		expect(resolveWorkspaceContext(request, affiliations)).toMatchObject({ kind: "affiliation", affiliationId: "aff-shared", name: "Shared Coalition" });
		expect(resolveWorkspaceContext(request, [])).toMatchObject({ kind: "general", affiliationId: null });
		expect(setCookie).toContain("HttpOnly");
		expect(setCookie).toContain("Secure");
	});
});

describe("magic-link tokens", () => {
	it("stores only the hash and consumes a token once", async () => {
		await seedUser();
		const issued = await issueLoginToken(env, "Member@Example.org");
		expect(issued).not.toBeNull();
		if (!issued) throw new Error("Expected a login token");

		const stored = await env.DB.prepare(
			"SELECT token_hash AS tokenHash FROM auth_tokens WHERE email = ?1",
		)
			.bind(activeUser.email)
			.first<{ tokenHash: string }>();
		expect(stored?.tokenHash).toBe(await hashSecret(issued.token));
		expect(stored?.tokenHash).not.toContain(issued.token);

		await expect(consumeLoginToken(env, issued.token)).resolves.toEqual(
			activeUser,
		);
		await expect(consumeLoginToken(env, issued.token)).resolves.toBeNull();
	});

	it("rate-limits duplicate requests without issuing another token", async () => {
		await seedUser();
		expect(await issueLoginToken(env, activeUser.email)).not.toBeNull();
		expect(await issueLoginToken(env, activeUser.email)).toBeNull();

		const count = await env.DB.prepare(
			"SELECT count(*) AS count FROM auth_tokens",
		).first<number>("count");
		expect(count).toBe(1);
	});

	it("does not issue tokens for unknown or inactive accounts", async () => {
		expect(await issueLoginToken(env, "unknown@example.org")).toBeNull();
		await seedUser("suspended");
		expect(await issueLoginToken(env, activeUser.email)).toBeNull();
	});
});

describe("database-backed sessions", () => {
	it("authenticates an active user and revokes the session on logout", async () => {
		await seedUser();
		const cookie = await createUserSession(env, activeUser);
		const request = new Request("https://soqnh.example/", {
			headers: { Cookie: cookie.split(";", 1)[0] ?? "" },
		});

		await expect(getAuthenticatedUser(request, env)).resolves.toEqual(
			activeUser,
		);
		const clearedCookie = await revokeUserSession(request, env);
		expect(clearedCookie).toContain("Max-Age=0");
		await expect(getAuthenticatedUser(request, env)).resolves.toBeNull();
	});

	it("blocks an existing session after the account is suspended", async () => {
		await seedUser();
		const cookie = await createUserSession(env, activeUser);
		await env.DB.prepare("UPDATE users SET status = 'suspended' WHERE id = ?1")
			.bind(activeUser.id)
			.run();
		const request = new Request("https://soqnh.example/", {
			headers: { Cookie: cookie.split(";", 1)[0] ?? "" },
		});

		await expect(getAuthenticatedUser(request, env)).resolves.toBeNull();
	});
});

describe("member invitations", () => {
	it("shows only pending organization invitations to that organization's administrators", async () => {
		await Promise.all([seedSiteAdmin(), seedUser(), seedSecondMember(), seedThirdMember()]);
		await Promise.all([seedOrganization(), seedSecondOrganization()]);
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "org_admin",
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-two",
			userId: secondMember.id,
			role: "org_admin",
		});

		const invitation = await createInvitation(env, siteAdmin, {
			email: "pending.member@example.org",
			organizationId: "org-one",
			invitedRole: "contributor",
		});
		await createInvitation(env, siteAdmin, {
			email: "other.member@example.org",
			organizationId: "org-two",
			invitedRole: "viewer",
		});

		await expect(listPendingOrganizationInvitations(env, activeUser, "org-one")).resolves.toEqual([
			expect.objectContaining({
				id: invitation.id,
				email: "pending.member@example.org",
				invitedRole: "contributor",
				invitedByEmail: siteAdmin.email,
			}),
		]);
		await expect(listPendingOrganizationInvitations(env, secondMember, "org-one")).resolves.toEqual([]);
		await expect(listPendingOrganizationInvitations(env, thirdMember, "org-one")).resolves.toEqual([]);

		await invalidateInvitation(env, invitation.id);
		await expect(listPendingOrganizationInvitations(env, siteAdmin, "org-one")).resolves.toEqual([]);
	});

	it("stores only the invitation hash and creates an invited account", async () => {
		await seedSiteAdmin();
		const invitation = await createInvitation(env, siteAdmin, {
			email: " New.Member@Example.org ",
			organizationId: null,
			invitedRole: "viewer",
		});

		const stored = await env.DB.prepare(
			`SELECT i.email, i.token_hash AS tokenHash, u.status
			 FROM invitations AS i
			 JOIN users AS u ON u.email = i.email
			 WHERE i.id = ?1`,
		)
			.bind(invitation.id)
			.first<{ email: string; tokenHash: string; status: string }>();

		expect(stored).toEqual({
			email: "new.member@example.org",
			tokenHash: await hashSecret(invitation.token),
			status: "invited",
		});
		expect(stored?.tokenHash).not.toContain(invitation.token);
		await expect(getInvitationByToken(env, invitation.token)).resolves.toMatchObject({
			id: invitation.id,
			email: "new.member@example.org",
			status: "pending",
		});
	});

	it("activates the account, assigns its organization role, and consumes once", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		const invitation = await createInvitation(env, siteAdmin, {
			email: "new.member@example.org",
			organizationId: "org-one",
			invitedRole: "contributor",
		});

		const accepted = await acceptInvitation(env, {
			token: invitation.token,
			name: "  New Member  ",
		});

		expect(accepted).toMatchObject({
			email: "new.member@example.org",
			name: "New Member",
			siteRole: "member",
			status: "active",
		});
		await expect(isOwnProfileComplete(env, accepted!)).resolves.toBe(false);
		await expect(
			acceptInvitation(env, {
				token: invitation.token,
				name: "New Member",
			}),
		).resolves.toBeNull();

		const membership = await env.DB.prepare(
			`SELECT om.role
			 FROM organization_memberships AS om
			 JOIN users AS u ON u.id = om.user_id
			 WHERE om.organization_id = 'org-one' AND u.email = ?1`,
		)
			.bind("new.member@example.org")
			.first<{ role: string }>();
		expect(membership?.role).toBe("contributor");

		const acceptedAuditCount = await env.DB.prepare(
			"SELECT count(*) AS count FROM audit_log WHERE action = 'invitation.accepted'",
		).first<number>("count");
		expect(acceptedAuditCount).toBe(1);
	});

	it("expires an older pending link when an invitation is reissued", async () => {
		await seedSiteAdmin();
		const first = await createInvitation(env, siteAdmin, {
			email: "new.member@example.org",
			organizationId: null,
			invitedRole: "viewer",
		});
		const second = await createInvitation(env, siteAdmin, {
			email: "new.member@example.org",
			organizationId: null,
			invitedRole: "viewer",
		});

		await expect(getInvitationByToken(env, first.token)).resolves.toBeNull();
		await expect(getInvitationByToken(env, second.token)).resolves.not.toBeNull();
	});

	it("does not invite an active or suspended account", async () => {
		await seedSiteAdmin();
		await seedUser("active");
		await expect(
			createInvitation(env, siteAdmin, {
				email: activeUser.email,
				organizationId: null,
				invitedRole: "viewer",
			}),
		).rejects.toMatchObject({ reason: "active" });

		await env.DB.prepare("UPDATE users SET status = 'suspended' WHERE id = ?1")
			.bind(activeUser.id)
			.run();
		await expect(
			createInvitation(env, siteAdmin, {
				email: activeUser.email,
				organizationId: null,
				invitedRole: "viewer",
			}),
		).rejects.toMatchObject({
			reason: "suspended",
		});
	});
});

describe("member access management", () => {
	it("suspends a member, revokes sessions, and records the actor", async () => {
		await seedSiteAdmin();
		await seedUser();
		await createUserSession(env, activeUser);

		await expect(
			changeMemberStatus(env, siteAdmin, {
				targetUserId: activeUser.id,
				nextStatus: "suspended",
			}),
		).resolves.toEqual({
			targetUserId: activeUser.id,
			previousStatus: "active",
			nextStatus: "suspended",
		});

		const member = await env.DB.prepare(
			"SELECT status FROM users WHERE id = ?1",
		)
			.bind(activeUser.id)
			.first<{ status: string }>();
		expect(member?.status).toBe("suspended");
		const activeSessions = await env.DB.prepare(
			"SELECT count(*) AS count FROM sessions WHERE user_id = ?1 AND revoked_at IS NULL",
		)
			.bind(activeUser.id)
			.first<number>("count");
		expect(activeSessions).toBe(0);

		const events = await listMemberAccessAudit(env);
		expect(events).toHaveLength(1);
		expect(events[0]).toMatchObject({
			action: "member.suspended",
			targetEmail: activeUser.email,
			actorEmail: siteAdmin.email,
		});
	});

	it("restores a suspended member without creating a session", async () => {
		await seedSiteAdmin();
		await seedUser("suspended");

		await changeMemberStatus(env, siteAdmin, {
			targetUserId: activeUser.id,
			nextStatus: "active",
		});

		const members = await listManagedMembers(env);
		expect(members.find((member) => member.id === activeUser.id)?.status).toBe(
			"active",
		);
		const sessionCount = await env.DB.prepare(
			"SELECT count(*) AS count FROM sessions WHERE user_id = ?1",
		)
			.bind(activeUser.id)
			.first<number>("count");
		expect(sessionCount).toBe(0);
	});

	it("blocks self-suspension and invalid status transitions", async () => {
		await seedSiteAdmin();
		await seedUser("invited");

		await expect(
			changeMemberStatus(env, siteAdmin, {
				targetUserId: siteAdmin.id,
				nextStatus: "suspended",
			}),
		).rejects.toMatchObject({ reason: "self-suspension" });
		await expect(
			changeMemberStatus(env, siteAdmin, {
				targetUserId: activeUser.id,
				nextStatus: "active",
			}),
		).rejects.toMatchObject({ reason: "invalid-transition" });
	});

	it("allows one administrator to suspend another while one remains active", async () => {
		await seedSiteAdmin();
		await seedAdditionalSiteAdmin();

		await changeMemberStatus(env, siteAdmin, {
			targetUserId: "user-admin-two",
			nextStatus: "suspended",
		});

		const activeAdminCount = await env.DB.prepare(
			`SELECT count(*) AS count
			 FROM users
			 WHERE site_role = 'site_admin' AND status = 'active'`,
		).first<number>("count");
		expect(activeAdminCount).toBe(1);
	});
});

describe("organization administration", () => {
	it("paginates lightweight organization results and searches names literally", async () => {
		await seedOrganization();
		const statements = Array.from({ length: 24 }, (_, index) => env.DB.prepare(
			`INSERT INTO organizations (id, name, slug, status, directory_status, created_at, updated_at)
			 VALUES (?1, ?2, ?3, 'active', 'not_listed', ?4, ?4)`,
		).bind(`admin-list-${index}`, `Admin Listing ${String(index).padStart(2, "0")}`, `admin-listing-${index}`, new Date().toISOString()));
		await env.DB.batch(statements);

		const first = await listOrganizationAdministrationPage(env);
		expect(first.total).toBe(25);
		expect(first.totalPages).toBe(2);
		expect(first.organizations).toHaveLength(20);
		expect(first.organizations[0]).toHaveProperty("memberCount");
		expect(first.organizations[0]).not.toHaveProperty("description");
		const second = await listOrganizationAdministrationPage(env, { page: 2 });
		expect(second.organizations).toHaveLength(5);
		const search = await listOrganizationAdministrationPage(env, { query: "Community Center" });
		expect(search.organizations.map((item) => item.slug)).toEqual(["community-center"]);
		expect((await listOrganizationAdministrationPage(env, { query: "%" })).total).toBe(0);
		expect((await listOrganizationAdministrationPage(env, { page: 999 })).page).toBe(2);
	});

	it("normalizes multiple organization categories while preserving legacy values", () => {
		expect(serializeOrganizationCategories(["Arts & Culture", "Health & Wellness", "Arts & Culture"])).toBe("Arts & Culture\nHealth & Wellness");
		expect(parseOrganizationCategories("Community services\nHealth & Wellness")).toEqual(["Community services", "Health & Wellness"]);
		expect(organizationCategoryLabel("Health & Wellness (Mental health and peer support)")).toBe("Health & Wellness");
	});

	it("normalizes multiselect organization leadership values and legacy responses", () => {
		expect(parseOrganizationLeadership("Yes, both")).toEqual(["Queer-led", "BIPOC-led"]);
		expect(parseOrganizationLeadership("Yes, queer-led")).toEqual(["Queer-led"]);
		expect(serializeOrganizationLeadership(["Queer-led", "BIPOC-led"])).toBe("Queer-led\nBIPOC-led");
		expect(serializeOrganizationLeadership(["Queer-led", "Not sure"])).toBe("Not sure");
		expect(serializeOrganizationLeadership(["Legacy response"])).toBe("Legacy response");
		expect(serializeOrganizationLeadership([])).toBe("");
	});

	it("lists only organization profile content visible to the viewer", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		const update = await createPost(env, siteAdmin, {
			organizationId: "org-one",
			section: "update",
			title: "Community update",
			body: "An ecosystem-wide update from this organization.",
			visibility: "members",
			status: "published",
			tags: [],
			attachments: [{
				id: "profile-content-image",
				objectKey: "content-images/profile-content.jpg",
				filename: "profile-content.jpg",
				contentType: "image/jpeg",
				byteSize: 1024,
			}],
		});
		const privateProject = await createPost(env, siteAdmin, {
			organizationId: "org-one",
			section: "project",
			title: "Internal project",
			body: "A project for organization members only.",
			visibility: "organization",
			status: "published",
			tags: [],
		});

		const ordinaryView = await listOrganizationProfileContent(env, activeUser, "org-one");
		expect(ordinaryView.updates).toEqual([
			expect.objectContaining({ id: update.id, thumbnailObjectKey: "content-images/profile-content.jpg" }),
		]);
		expect(ordinaryView.projects).toEqual([]);
		expect(ordinaryView.totals).toEqual({ events: 0, projects: 0, updates: 1 });

		const adminView = await listOrganizationProfileContent(env, siteAdmin, "org-one");
		expect(adminView.projects).toEqual([expect.objectContaining({ id: privateProject.id })]);

		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "viewer",
		});
		expect((await listOrganizationProfileContent(env, activeUser, "org-one")).projects)
			.toEqual([expect.objectContaining({ id: privateProject.id })]);
	});

	it("lets a site administrator permanently delete an organization", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "contributor",
		});
		const post = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "update",
			title: "Organization update",
			body: "This content should remain after its organization is deleted.",
			visibility: "members",
			status: "published",
			tags: [],
		});

		await deleteOrganization(env, siteAdmin, "org-one");

		await expect(env.DB.prepare("SELECT id FROM organizations WHERE id = 'org-one'").first()).resolves.toBeNull();
		await expect(env.DB.prepare("SELECT organization_id FROM posts WHERE id = ?1").bind(post.id).first<string>("organization_id")).resolves.toBeNull();
		const audit = await env.DB.prepare("SELECT metadata_json AS metadataJson FROM audit_log WHERE action = 'organization.deleted'").first<{ metadataJson: string }>();
		expect(JSON.parse(audit!.metadataJson)).toMatchObject({ name: "Community Center", slug: "community-center" });
	});

	it("creates and updates a live organization profile with audit records", async () => {
		await seedSiteAdmin();
		const created = await createOrganization(env, siteAdmin, {
			name: "Seacoast Pride",
			slug: "seacoast-pride",
			summary: "Community on the coast",
			websiteUrl: "https://example.org",
			contactEmail: "hello@example.org",
		});

		await updateOrganization(env, siteAdmin, {
			organizationId: created.id,
			name: "Seacoast Pride NH",
			slug: "seacoast-pride-nh",
			summary: "Updated summary",
			description: "A longer organization profile.",
			category: "Community & Advocacy\nHealth & Wellness",
			websiteUrl: "https://example.org",
			eventSourceUrl: "https://example.org/events",
			contactEmail: "hello@example.org",
			contactPhone: "(603) 555-0142",
			townCity: "Portsmouth, NH",
			region: "Seacoast",
			socialPlatform: "Instagram",
			socialHandle: "@seacoastpride",
			listingRationale: "An affirming statewide resource.",
			leadershipIdentity: "Yes, queer-led",
			sourceImageUrls: "https://example.org/logo.png",
			operatesStatewide: 1,
			status: "active",
		});
		const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
		const logoObjectKey = await uploadIdentityImage(env, new File([pngBytes], "logo.png", { type: "image/png" }), "org-logos", created.id);
		const profilePhotoObjectKey = await uploadIdentityImage(env, new File([pngBytes], "profile.png", { type: "image/png" }), "org-photos", created.id);
		await updateOrganizationImages(env, siteAdmin, {
			organizationId: created.id,
			logoObjectKey,
			profilePhotoObjectKey,
		});

		const profile = await getOrganizationBySlug(env, "seacoast-pride-nh", siteAdmin);
		expect(profile?.organization).toMatchObject({
			name: "Seacoast Pride NH",
			description: "A longer organization profile.",
			category: "Community & Advocacy\nHealth & Wellness",
			eventSourceUrl: "https://example.org/events",
			contactPhone: "(603) 555-0142",
			region: "Seacoast",
			operatesStatewide: 1,
			logoObjectKey,
			profilePhotoObjectKey,
			memberCount: 0,
		});
		expect(await env.ASSETS.get(logoObjectKey!)).not.toBeNull();
		expect(await env.ASSETS.get(profilePhotoObjectKey!)).not.toBeNull();
		await expect(canReadIdentityObject(env, siteAdmin, profilePhotoObjectKey!)).resolves.toBe(true);
		const auditCount = await env.DB.prepare(
			`SELECT count(*) AS count FROM audit_log
			 WHERE action IN ('organization.created', 'organization.updated')`,
		).first<number>("count");
		expect(auditCount).toBe(2);
	});

	it("adds, changes, and removes an active member role", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();

		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "viewer",
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "org_admin",
		});

		const data = await getOrganizationAdministrationData(env);
		expect(data.memberships).toContainEqual(
			expect.objectContaining({
				organizationId: "org-one",
				userId: activeUser.id,
				role: "org_admin",
			}),
		);

		await removeOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
		});
		const membershipCount = await env.DB.prepare(
			"SELECT count(*) AS count FROM organization_memberships",
		).first<number>("count");
		expect(membershipCount).toBe(0);
		const auditCount = await env.DB.prepare(
			`SELECT count(*) AS count FROM audit_log
			 WHERE action LIKE 'organization.membership_%'`,
		).first<number>("count");
		expect(auditCount).toBe(3);
	});

	it("rejects suspended members and duplicate organization slugs", async () => {
		await seedSiteAdmin();
		await seedUser("suspended");
		await seedOrganization();

		await expect(
			setOrganizationMembership(env, siteAdmin, {
				organizationId: "org-one",
				userId: activeUser.id,
				role: "viewer",
			}),
		).rejects.toMatchObject({ reason: "member-unavailable" });
		await expect(
			createOrganization(env, siteAdmin, {
				name: "Duplicate",
				slug: "community-center",
				summary: null,
				websiteUrl: null,
				contactEmail: null,
			}),
		).rejects.toMatchObject({ reason: "slug-conflict" });
	});
});

describe("member deletion", () => {
	it("deletes a member and data tied to their account", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "contributor",
		});
		const post = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "update",
			title: "Member-authored update",
			body: "This content is deleted with the member account.",
			visibility: "members",
			status: "published",
			tags: [],
		});
		await env.DB.prepare(
			`INSERT INTO auth_tokens (id, email, token_hash, purpose, expires_at, created_at)
			 VALUES ('delete-token', ?1, 'delete-token-hash', 'login', ?2, ?3)`,
		).bind(activeUser.email, new Date(Date.now() + 60_000).toISOString(), new Date().toISOString()).run();

		await deleteMember(env, siteAdmin, activeUser.id);

		await expect(env.DB.prepare("SELECT id FROM users WHERE id = ?1").bind(activeUser.id).first()).resolves.toBeNull();
		await expect(env.DB.prepare("SELECT id FROM posts WHERE id = ?1").bind(post.id).first()).resolves.toBeNull();
		await expect(env.DB.prepare("SELECT id FROM auth_tokens WHERE id = 'delete-token'").first()).resolves.toBeNull();
		const audit = await env.DB.prepare("SELECT metadata_json AS metadataJson FROM audit_log WHERE action = 'member.deleted'").first<{ metadataJson: string }>();
		expect(JSON.parse(audit!.metadataJson)).toMatchObject({ email: activeUser.email, siteRole: "member" });
	});

	it("protects the current and last active site administrator", async () => {
		await seedSiteAdmin();
		await expect(deleteMember(env, siteAdmin, siteAdmin.id)).rejects.toMatchObject({ reason: "self-deletion" });
		await seedAdditionalSiteAdmin();
		const secondAdmin = { id: "user-admin-two", email: "admin-two@example.org", name: "Second Admin", siteRole: "site_admin" as const, status: "active" as const };
		await expect(deleteMember(env, secondAdmin, siteAdmin.id)).resolves.toBeDefined();
		await expect(deleteMember(env, secondAdmin, secondAdmin.id)).rejects.toMatchObject({ reason: "self-deletion" });
	});
});

describe("affiliation visibility and administration", () => {
	it("shows all active organizations while limiting affiliation labels to affiliation members", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await seedSecondOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			organizationId: "org-one",
		});
		await addOrganizationAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			organizationId: "org-two",
		});

		const memberDirectory = await listVisibleOrganizations(env, activeUser);
		expect(memberDirectory.map((organization) => organization.id)).toEqual(["org-one", "org-two"]);
		expect(memberDirectory.every((organization) => organization.affiliations.length === 0)).toBe(true);
		expect((await getOrganizationBySlug(env, "community-center", activeUser))?.organization.affiliations).toEqual([]);
		await addUserAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			userId: activeUser.id,
		});
		expect((await listVisibleOrganizations(env, activeUser)).every((organization) =>
			organization.affiliations.map((affiliation) => affiliation.id).includes("aff-shared")
		)).toBe(true);

		await removeUserAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			userId: activeUser.id,
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "viewer",
		});
		const inherited = await listVisibleOrganizations(env, activeUser);
		expect(inherited.map((organization) => organization.id)).toEqual(["org-one", "org-two"]);
		expect(inherited.every((organization) => organization.affiliations.length === 1)).toBe(true);
		const adminDirectory = await listVisibleOrganizations(env, siteAdmin);
		expect(adminDirectory).toHaveLength(2);
		expect(adminDirectory.every((organization) => organization.affiliations.length === 0)).toBe(true);
		await env.DB.prepare("UPDATE organizations SET logo_object_key = 'org-logos/community.png', profile_photo_object_key = 'org-photos/community.jpg' WHERE id = 'org-one'").run();
		await expect(canReadIdentityObject(env, activeUser, "org-logos/community.png")).resolves.toBe(true);
		await expect(canReadIdentityObject(env, activeUser, "org-photos/community.jpg")).resolves.toBe(true);
	});

	it("does not reveal hidden organization members to ordinary viewers", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember("hidden");
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			organizationId: "org-one",
		});
		await addUserAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			userId: activeUser.id,
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: secondMember.id,
			role: "contributor",
		});

		const memberView = await getOrganizationBySlug(env, "community-center", activeUser);
		expect(memberView?.members).toEqual([]);
		const adminView = await getOrganizationBySlug(env, "community-center", siteAdmin);
		expect(adminView?.members.map((member) => member.userId)).toContain(secondMember.id);
	});

	it("creates and assigns affiliations with audit records", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		const created = await createAffiliation(env, siteAdmin, {
			name: "Regional Network",
			slug: "regional-network",
		});
		await updateAffiliation(env, siteAdmin, {
			affiliationId: created.id,
			name: "Regional Coalition",
			slug: "regional-coalition",
		});
		await addOrganizationAffiliation(env, siteAdmin, {
			affiliationId: created.id,
			organizationId: "org-one",
		});
		await addUserAffiliation(env, siteAdmin, {
			affiliationId: created.id,
			userId: activeUser.id,
		});

		const data = await getAffiliationAdministrationData(env);
		expect(data.affiliations[0]).toMatchObject({
			name: "Regional Coalition",
			organizationCount: 1,
			directMemberCount: 1,
			effectiveMemberCount: 1,
		});
		await removeOrganizationAffiliation(env, siteAdmin, {
			affiliationId: created.id,
			organizationId: "org-one",
		});
		await removeUserAffiliation(env, siteAdmin, {
			affiliationId: created.id,
			userId: activeUser.id,
		});
		const auditCount = await env.DB.prepare(
			"SELECT count(*) AS count FROM audit_log WHERE action LIKE 'affiliation.%'",
		).first<number>("count");
		expect(auditCount).toBe(6);
	});

	it("rejects affiliation mutations from ordinary members", async () => {
		await seedUser();
		await expect(
			createAffiliation(env, activeUser, {
				name: "Unauthorized Network",
				slug: "unauthorized-network",
			}),
		).rejects.toMatchObject({ reason: "forbidden" });
	});
});

describe("organization-admin self-service", () => {
	it("lets organization admins update profiles and manage visible members", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			organizationId: "org-one",
		});
		await addUserAffiliation(env, siteAdmin, {
			affiliationId: "aff-shared",
			userId: secondMember.id,
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "org_admin",
		});

		const management = await getOrganizationManagementData(env, activeUser, "community-center");
		expect(management?.availableMembers.map((member) => member.id)).toContain(secondMember.id);
		await updateManagedOrganizationProfile(env, activeUser, {
			organizationId: "org-one",
			name: "Community Center NH",
			summary: "Updated by its administrator",
			description: null,
			websiteUrl: null,
			eventSourceUrl: "https://example.org/community-events",
			contactEmail: null,
		});
		await setOrganizationMembership(env, activeUser, {
			organizationId: "org-one",
			userId: secondMember.id,
			role: "contributor",
		});
		const profile = await getOrganizationBySlug(env, "community-center", activeUser);
		expect(profile?.organization).toMatchObject({
			name: "Community Center NH",
			eventSourceUrl: "https://example.org/community-events",
		});
		expect(profile?.members.map((member) => member.userId)).toContain(secondMember.id);
		await expect(listManagedOrganizations(env, activeUser)).resolves.toEqual([
			{ name: "Community Center NH", slug: "community-center" },
		]);
	});

	it("blocks cross-organization changes and self-demotion", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await seedSecondOrganization();
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "org_admin",
		});

		await expect(
			updateManagedOrganizationProfile(env, activeUser, {
				organizationId: "org-two",
				name: "Unauthorized",
				summary: null,
				description: null,
				websiteUrl: null,
				contactEmail: null,
			}),
		).rejects.toMatchObject({ reason: "forbidden" });
		await expect(
			setOrganizationMembership(env, activeUser, {
				organizationId: "org-one",
				userId: activeUser.id,
				role: "viewer",
			}),
		).rejects.toMatchObject({ reason: "self-management" });
		await expect(
			removeOrganizationMembership(env, activeUser, {
				organizationId: "org-one",
				userId: activeUser.id,
			}),
		).rejects.toMatchObject({ reason: "self-management" });
	});
});

describe("NH Connect public directory participation", () => {
	it("exposes only active, approved organizations through the public data boundary", async () => {
		await seedSiteAdmin();
		await seedOrganization();
		await seedSecondOrganization();
		await seedAffiliation();
		await env.DB.batch([
			env.DB.prepare(
				`UPDATE organizations
				 SET directory_status = 'published', region = ' Seacoast ', summary = 'Public summary',
				     description = 'Public description', website_url = 'https://example.org',
				     contact_email = 'hello@example.org', logo_object_key = 'org-logos/public.png',
				     profile_photo_object_key = 'org-photos/public.jpg',
				     event_source_url = 'https://private.example.org/scraper',
				     source_image_urls = 'https://private.example.org/source',
				     directory_review_note = 'Internal review note'
				 WHERE id = 'org-one'`,
			),
			env.DB.prepare("UPDATE organizations SET directory_status = 'pending', region = 'White Mountains' WHERE id = 'org-two'"),
			env.DB.prepare(
				`INSERT INTO posts
				 (id, organization_id, author_user_id, section, title, body, visibility, status, created_at, updated_at)
				 VALUES
				 ('public-event', 'org-one', ?1, 'event', 'Community open house', 'Public event details', 'members', 'published', '2030-01-01T10:00:00Z', '2030-01-01T10:00:00Z'),
				 ('affiliation-event', 'org-one', ?1, 'event', 'Coalition planning', 'Private coalition details', 'members', 'published', '2030-01-01T10:00:00Z', '2030-01-01T10:00:00Z'),
				 ('organization-event', 'org-one', ?1, 'event', 'Staff gathering', 'Organization-only details', 'organization', 'published', '2030-01-01T10:00:00Z', '2030-01-01T10:00:00Z'),
				 ('past-event', 'org-one', ?1, 'event', 'Past gathering', 'Past details', 'members', 'published', '2029-01-01T10:00:00Z', '2029-01-01T10:00:00Z'),
				 ('pending-event', 'org-one', ?1, 'event', 'Unreviewed gathering', 'Pending details', 'members', 'published', '2030-01-01T10:00:00Z', '2030-01-01T10:00:00Z')`,
			).bind(siteAdmin.id),
			env.DB.prepare(
				`INSERT INTO events
				 (post_id, starts_at, location_name, registration_url, image_url, moderation_status)
				 VALUES
				 ('public-event', '2030-06-15T18:00', 'Community Center', 'https://example.org/register', 'https://example.org/event.jpg', 'approved'),
				 ('affiliation-event', '2030-06-16T18:00', 'Private room', NULL, NULL, 'approved'),
				 ('organization-event', '2030-06-17T18:00', 'Office', NULL, NULL, 'approved'),
				 ('past-event', '2029-06-15T18:00', 'Community Center', NULL, NULL, 'approved'),
				 ('pending-event', '2030-06-18T18:00', 'Community Center', NULL, NULL, 'pending')`,
			),
			env.DB.prepare(
				"INSERT INTO post_affiliations (post_id, affiliation_id) VALUES ('affiliation-event', 'aff-shared')",
			),
		]);

		expect(await listPublishedOrganizations(env)).toEqual([
			expect.objectContaining({ name: "Community Center", slug: "community-center", hasLogo: 1, hasProfilePhoto: 1 }),
		]);
		const publicProfile = await getPublishedOrganizationBySlug(env, "community-center");
		expect(publicProfile).toMatchObject({ summary: "Public summary", contactEmail: "hello@example.org" });
		expect(publicProfile).not.toHaveProperty("eventSourceUrl");
		expect(publicProfile).not.toHaveProperty("sourceImageUrls");
		expect(publicProfile).not.toHaveProperty("directoryReviewNote");
		expect(publicProfile).not.toHaveProperty("affiliations");
		expect(await getPublishedOrganizationMediaKey(env, "community-center", "logo")).toBe("org-logos/public.png");
		expect(await getPublishedOrganizationMediaKey(env, "community-center", "photo")).toBe("org-photos/public.jpg");
		expect(await getPublishedOrganizationBySlug(env, "shared-network-org")).toBeNull();
		const upcomingEvents = await listPublishedOrganizationUpcomingEvents(env, "community-center", "2030-01-01");
		expect(upcomingEvents).toEqual([
			expect.objectContaining({ title: "Community open house", startsAt: "2030-06-15T18:00", locationName: "Community Center" }),
		]);
		expect(upcomingEvents[0]).not.toHaveProperty("body");
		expect(upcomingEvents[0]).not.toHaveProperty("postId");
		expect(upcomingEvents.map((event) => event.title)).not.toContain("Coalition planning");
		const calendarEvents = await listPublishedCalendarEvents(env, "2030-06-01", "2030-07-01");
		expect(await listPublishedRegions(env)).toEqual(["Seacoast"]);
		expect(await listPublishedCalendarEvents(env, "2030-06-01", "2030-07-01", "Seacoast")).toEqual(calendarEvents);
		expect(await listPublishedCalendarEvents(env, "2030-06-01", "2030-07-01", "White Mountains")).toEqual([]);
		expect(calendarEvents).toEqual([
			expect.objectContaining({
				title: "Community open house",
				organizationName: "Community Center",
				organizationSlug: "community-center",
				organizationHasLogo: 1,
			}),
		]);
		expect(calendarEvents[0]).not.toHaveProperty("body");
		expect(calendarEvents[0]).not.toHaveProperty("postId");
		await env.DB.prepare("UPDATE events SET homepage_boosted = 1 WHERE post_id != 'public-event'").run();
		const landingEvents = await listPublishedUpcomingCalendarEvents(env, "2030-01-01");
		expect(landingEvents.map((event) => event.title)).toEqual(["Community open house"]);
		expect(landingEvents[0]).not.toHaveProperty("body");
		expect(landingEvents[0]).not.toHaveProperty("postId");
		await env.DB.prepare("UPDATE events SET moderation_status = 'approved' WHERE post_id = 'pending-event'").run();
		expect((await listPublishedUpcomingCalendarEvents(env, "2030-01-01")).map(event => event.title)).toEqual(["Unreviewed gathering", "Community open house"]);
		expect((await listPublishedCalendarEvents(env, "2030-06-01", "2030-07-01")).map(event => event.title)).toEqual(["Community open house", "Unreviewed gathering"]);
		await env.DB.prepare("UPDATE events SET homepage_boosted = 0 WHERE post_id = 'pending-event'").run();
		expect((await listPublishedUpcomingCalendarEvents(env, "2030-01-01")).map(event => event.title)).toEqual(["Community open house", "Unreviewed gathering"]);

		await env.DB.prepare("UPDATE organizations SET directory_status = 'opted_out' WHERE id = 'org-one'").run();
		expect(await getPublishedOrganizationBySlug(env, "community-center")).toBeNull();
		expect(await getPublishedOrganizationMediaKey(env, "community-center", "logo")).toBeNull();
		expect(await listPublishedOrganizationUpcomingEvents(env, "community-center", "2030-01-01")).toEqual([]);
		expect(await listPublishedCalendarEvents(env, "2030-06-01", "2030-07-01")).toEqual([]);
		expect(await listPublishedUpcomingCalendarEvents(env, "2030-01-01")).toEqual([]);
	});

	it("supports request, review, notification, audit, and withdrawal", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "org_admin" });
		await updateManagedOrganizationProfile(env, activeUser, {
			organizationId: "org-one",
			name: "Community Center",
			summary: "Affirming community support across central New Hampshire.",
			description: "Programs, referrals, and gathering space.",
			websiteUrl: "https://example.org",
			contactEmail: "hello@example.org",
		});

		expect((await getOrganizationBySlug(env, "community-center", siteAdmin))?.organization.directoryStatus).toBe("not_listed");
		await requestDirectoryParticipation(env, activeUser, "org-one");
		expect(await listDirectoryReviewQueue(env)).toMatchObject([{ id: "org-one", directoryStatus: "pending", requesterEmail: activeUser.email }]);

		await reviewDirectoryParticipation(env, siteAdmin, { organizationId: "org-one", decision: "reject", note: "Confirm authorization." });
		expect((await getOrganizationBySlug(env, "community-center", siteAdmin))?.organization).toMatchObject({ directoryStatus: "rejected", directoryReviewNote: "Confirm authorization." });
		await requestDirectoryParticipation(env, activeUser, "org-one");
		await reviewDirectoryParticipation(env, siteAdmin, { organizationId: "org-one", decision: "approve", note: null });
		expect((await getOrganizationBySlug(env, "community-center", siteAdmin))?.organization).toMatchObject({ directoryStatus: "published", directoryReviewNote: null });
		expect(await env.DB.prepare("SELECT count(*) AS count FROM notifications WHERE user_id = ?1 AND type = 'directory'").bind(activeUser.id).first<number>("count")).toBe(2);

		await withdrawDirectoryParticipation(env, activeUser, "org-one");
		expect((await getOrganizationBySlug(env, "community-center", siteAdmin))?.organization.directoryStatus).toBe("opted_out");
		const actions = await env.DB.prepare("SELECT action FROM audit_log WHERE entity_id = 'org-one' AND action LIKE 'organization.directory_%' ORDER BY rowid").all<{ action: string }>();
		expect(actions.results.map((entry) => entry.action)).toEqual([
			"organization.directory_requested",
			"organization.directory_rejected",
			"organization.directory_requested",
			"organization.directory_approved",
			"organization.directory_withdrawn",
		]);
	});

	it("shares untagged organization posts ecosystem-wide without affiliations or directory participation", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });

		const created = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "update",
			title: "Statewide collaboration request",
			body: "We are looking for participating partners across New Hampshire.",
			visibility: "members",
			status: "published",
			tags: ["collaboration"],
			affiliationIds: [],
		});

		expect((await listSectionPosts(env, secondMember, { section: "update", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(created.id);
		expect((await listSectionPosts(env, thirdMember, { section: "update", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(created.id);
	});
});

describe("content feeds and post permissions", () => {
	it("shows affiliation feeds only to direct or organization-linked members", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await seedAffiliation();
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "viewer" });

		const update = await createPost(env, activeUser, { organizationId: null, section: "update", title: "Coalition update", body: "Shared with the coalition.", visibility: "members", status: "published", tags: [], affiliationIds: ["aff-shared"] });
		const project = await createPost(env, activeUser, { organizationId: null, section: "project", title: "Coalition project", body: "Work together on this project.", visibility: "members", status: "published", tags: [], affiliationIds: ["aff-shared"] });
		const ecosystemPost = await createPost(env, activeUser, { organizationId: null, section: "update", title: "Ecosystem update", body: "Shared with everyone.", visibility: "members", status: "published", tags: [], affiliationIds: [] });
		const event = await createPost(env, activeUser, { organizationId: null, section: "event", title: "Coalition event", body: "Come together for this coalition event.", visibility: "members", status: "published", tags: [], affiliationIds: ["aff-shared"], event: { startsAt: "2099-10-15T18:00", endsAt: null, locationName: null, locationUrl: null, registrationUrl: null, sourceUrl: null, imageUrl: null } });

		expect((await listMemberAffiliations(env, activeUser)).map((affiliation) => affiliation.id)).toEqual(["aff-shared"]);
		const logo = "affiliation-logos/coalition.png";
		await env.DB.prepare("UPDATE affiliations SET logo_object_key = ? WHERE id = 'aff-shared'").bind(logo).run();
		expect((await listMemberAffiliations(env, secondMember))[0].logoObjectKey).toBe(logo);
		for (const viewer of [activeUser, secondMember, siteAdmin]) expect(await canReadIdentityObject(env, viewer, logo)).toBe(true);
		expect(await canReadIdentityObject(env, thirdMember, logo)).toBe(false);
		expect((await listMemberAffiliations(env, secondMember)).map((affiliation) => affiliation.id)).toEqual(["aff-shared"]);
		expect(await listMemberAffiliations(env, thirdMember)).toEqual([]);
		const beforeApproval = await listAffiliationFeedPosts(env, secondMember, "aff-shared", 1);
		expect(beforeApproval.posts.map((post) => post.id).sort()).toEqual([update.id, project.id].sort());
		expect(beforeApproval.posts.map((post) => post.id)).not.toContain(ecosystemPost.id);
		expect((await listAffiliationFeedPosts(env, thirdMember, "aff-shared", 1)).posts).toEqual([]);
		await reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null });
		expect((await listAffiliationFeedPosts(env, secondMember, "aff-shared", 1)).posts.map((post) => post.id).sort()).toEqual([update.id, project.id, event.id].sort());
		await removeUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		await removeOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		expect(await listMemberAffiliations(env, secondMember)).toEqual([]);
		expect(await canReadIdentityObject(env, secondMember, logo)).toBe(false);
		expect((await listAffiliationFeedPosts(env, secondMember, "aff-shared", 1)).posts).toEqual([]);
	});

	it("stores and loads private images for projects and community updates", async () => {
		await seedSiteAdmin();
		await seedUser();
		const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
		const largerPngBytes = new Uint8Array(3 * 1024 * 1024);
		largerPngBytes.set(pngBytes);
		const largerImage = await uploadContentImage(env, new File([largerPngBytes], "phone-photo.png", { type: "image/png" }), activeUser.id);
		expect(largerImage).toMatchObject({ filename: "phone-photo.png", byteSize: 3 * 1024 * 1024 });
		await env.ASSETS.delete(largerImage!.objectKey);
		const projectImages = await Promise.all([
			"project-poster.png",
			"project-team.png",
			"project-space.png",
		].map((filename) => uploadContentImage(env, new File([pngBytes], filename, { type: "image/png" }), activeUser.id)));
		expect(projectImages.every(Boolean)).toBe(true);
		const project = await createPost(env, activeUser, {
			organizationId: null,
			section: "project",
			title: "Project with an image",
			body: "A member-led project with a privately stored poster image.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: [],
			attachments: projectImages.filter((image): image is NonNullable<typeof image> => image !== null),
		});
		const projectWithImages = await getPostById(env, activeUser, project.id);
		expect(projectWithImages?.imageAttachments).toHaveLength(3);
		expect(projectWithImages?.imageAttachments).toEqual(expect.arrayContaining([
			expect.objectContaining({ filename: "project-poster.png", contentType: "image/png", byteSize: 8 }),
			expect.objectContaining({ filename: "project-team.png" }),
			expect.objectContaining({ filename: "project-space.png" }),
		]));
		for (const image of projectImages) {
			await expect(getContentImagePostId(env, image!.objectKey)).resolves.toBe(project.id);
			expect(await env.ASSETS.get(image!.objectKey)).not.toBeNull();
		}

		const updateImage = await uploadContentImage(env, new File([pngBytes], "update.png", { type: "image/png" }), activeUser.id);
		const update = await createPost(env, activeUser, {
			organizationId: null,
			section: "update",
			title: "An update with an image",
			body: "Sharing an image with the community.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: [],
			attachment: updateImage,
		});
		await expect(uploadContentImage(env, new File(["not an image"], "spoofed.png", { type: "image/png" }), activeUser.id)).rejects.toMatchObject({ reason: "invalid" });
	});

	it("allows members without an organization or affiliation to post ecosystem-wide updates, projects, and events", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		expect(await listPostOrganizations(env, activeUser)).toEqual([]);

		const created = await createPost(env, activeUser, {
			organizationId: null,
			section: "update",
			title: "A personal community update",
			body: "Sharing a community-wide update as an individual member.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: [],
		});

		await expect(getPostById(env, activeUser, created.id)).resolves.toMatchObject({ id: created.id, organizationId: null, canEdit: true });
		expect((await listSectionPosts(env, secondMember, { section: "update", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(created.id);
		await archivePost(env, activeUser, created.id);
		await expect(getPostById(env, activeUser, created.id)).resolves.toMatchObject({ id: created.id, status: "archived" });

		const project = await createPost(env, activeUser, {
			organizationId: null,
			section: "project",
			title: "Personal ecosystem project",
			body: "A member-led project shared with the full ecosystem.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: [],
		});
		await expect(getPostById(env, activeUser, project.id)).resolves.toMatchObject({ id: project.id, organizationId: null, canEdit: true });
		expect((await listSectionPosts(env, secondMember, { section: "project", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(project.id);
		await archivePost(env, activeUser, project.id);

		const event = await createPost(env, activeUser, {
			organizationId: null,
			section: "event",
			title: "Personal ecosystem event",
			body: "A member-hosted gathering shared with the full ecosystem.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: [],
			event: {
				startsAt: "2099-10-15T18:00",
				endsAt: null,
				locationName: "Concord",
				locationUrl: null,
				registrationUrl: null,
				sourceUrl: null,
				imageUrl: null,
			},
		});
		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({ id: event.id, organizationId: null, canEdit: true, eventModerationStatus: "pending" });
		await reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null });
		expect((await listSectionPosts(env, secondMember, { section: "event", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(event.id);
	});

	it("shows shared-network posts through direct or inherited affiliations", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: secondMember.id });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });

		const created = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "update",
			title: "A shared network update",
			body: "This update is visible across the shared coalition.",
			visibility: "members",
			status: "published",
			tags: ["network"],
			affiliationIds: ["aff-shared"],
		});
		const authorFeed = await listSectionPosts(env, activeUser, { section: "update", tag: null, organizationId: null, page: 1 });
		const sharedFeed = await listSectionPosts(env, secondMember, { section: "update", tag: null, organizationId: null, page: 1 });
		const unrelatedFeed = await listSectionPosts(env, thirdMember, { section: "update", tag: null, organizationId: null, page: 1 });
		expect(authorFeed.posts.map((post) => post.id)).toContain(created.id);
		expect(authorFeed.posts[0]?.affiliations).toEqual([{ id: "aff-shared", name: "Shared Coalition", slug: "shared-coalition" }]);
		expect(sharedFeed.posts.map((post) => post.id)).toContain(created.id);
		expect(unrelatedFeed.posts).toEqual([]);
		expect((await listSectionPosts(env, secondMember, { section: "update", tag: null, organizationId: null, affiliationIds: ["aff-shared"], page: 1 })).posts).toHaveLength(1);
		expect((await listSectionPosts(env, secondMember, { section: "update", tag: null, organizationId: null, affiliationIds: [], page: 1 })).posts).toEqual([]);
	});

	it("defaults shared content to ecosystem-wide while rejecting unavailable affiliation tags", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedThirdMember();
		await seedOrganization();
		await seedAffiliation();
		await seedAffiliation("aff-other", "Other Coalition", "other-coalition");
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		const input = {
			organizationId: "org-one",
			section: "update" as const,
			title: "Affiliation-scoped update",
			body: "This update must have an authorized affiliation audience.",
			visibility: "members" as const,
			status: "published" as const,
			tags: [],
		};

		const ecosystemPost = await createPost(env, activeUser, { ...input, affiliationIds: [] });
		expect((await listSectionPosts(env, thirdMember, { section: "update", tag: null, organizationId: null, page: 1 })).posts.map((post) => post.id)).toContain(ecosystemPost.id);
		expect((await listSectionPosts(env, thirdMember, { section: "update", tag: null, organizationId: null, generalOnly: true, page: 1 })).posts.map((post) => post.id)).toEqual([ecosystemPost.id]);
		await expect(createPost(env, activeUser, { ...input, affiliationIds: ["aff-other"] })).rejects.toMatchObject({ reason: "affiliation-unavailable" });
		const affiliatedPost = await createPost(env, activeUser, { ...input, affiliationIds: ["aff-shared"] });
		expect((await listSectionPosts(env, activeUser, { section: "update", tag: null, organizationId: null, generalOnly: true, page: 1 })).posts.map((post) => post.id)).not.toContain(affiliatedPost.id);
	});

	it("requires direct membership for organization-only posts", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedOrganization();
		await seedAffiliation();
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: secondMember.id });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		const created = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "project",
			title: "Internal project coordination",
			body: "Only direct organization members should see this post.",
			visibility: "organization",
			status: "published",
			tags: ["internal"],
		});

		await expect(getPostById(env, secondMember, created.id)).resolves.toBeNull();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "viewer" });
		await expect(getPostById(env, secondMember, created.id)).resolves.toMatchObject({ id: created.id });
	});

	it("stores and updates a Monday email-to-task address for projects", async () => {
		await seedUser();
		const created = await createPost(env, activeUser, {
			organizationId: null,
			section: "project",
			title: "Coordinated outreach",
			body: "Coordinate the next round of statewide outreach work.",
			visibility: "members",
			status: "published",
			tags: [],
			projectTaskEmail: "outreach-board@example.monday.com",
		});
		expect(await getPostById(env, activeUser, created.id)).toMatchObject({ projectTaskEmail: "outreach-board@example.monday.com" });

		await updatePost(env, activeUser, {
			postId: created.id,
			organizationId: null,
			title: "Coordinated outreach",
			body: "Coordinate the next round of statewide outreach work.",
			visibility: "members",
			status: "published",
			tags: [],
			projectTaskEmail: "updated-board@example.monday.com",
		});
		expect(await getPostById(env, activeUser, created.id)).toMatchObject({ projectTaskEmail: "updated-board@example.monday.com" });
	});

	it("enforces contributor authoring and organization-admin editing", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedOrganization();
		await expect(listPostOrganizations(env, activeUser)).resolves.toEqual([]);
		await expect(createPost(env, activeUser, {
			organizationId: "org-one", section: "legislation", title: "Unauthorized post", body: "This should not be created.", visibility: "members", status: "published", tags: [],
		})).rejects.toMatchObject({ reason: "organization-unavailable" });

		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "org_admin" });
		const created = await createPost(env, activeUser, {
			organizationId: "org-one", section: "legislation", title: "Policy briefing", body: "A detailed policy briefing for the network.", visibility: "members", status: "draft", tags: ["policy"],
		});
		await updatePost(env, secondMember, {
			postId: created.id, organizationId: "org-one", title: "Published policy briefing", body: "The organization administrator reviewed this briefing.", visibility: "members", status: "published", tags: ["policy", "action"],
		});
		await expect(getPostById(env, activeUser, created.id)).resolves.toMatchObject({ title: "Published policy briefing", status: "published", tags: ["action", "policy"] });
	});

	it("filters tags, paginates, archives, and audits post changes", async () => {
		await seedSiteAdmin();
		await seedUser();
		for (let index = 0; index < 11; index += 1) {
			await createPost(env, siteAdmin, {
				organizationId: null,
				section: "update",
				title: `Ecosystem update ${index}`,
				body: "An ecosystem-wide update with enough detail to publish.",
				visibility: "members",
				status: "published",
				tags: index === 0 ? normalizeTags("Mutual Aid, mutual aid, invalid tag!") : ["general"],
			});
		}
		const firstPage = await listSectionPosts(env, activeUser, { section: "update", tag: null, organizationId: null, page: 1 });
		const secondPage = await listSectionPosts(env, activeUser, { section: "update", tag: null, organizationId: null, page: 2 });
		expect(firstPage.posts).toHaveLength(10);
		expect(secondPage.posts).toHaveLength(1);
		expect(firstPage.totalPages).toBe(2);
		const filtered = await listSectionPosts(env, activeUser, { section: "update", tag: "mutual-aid", organizationId: null, page: 1 });
		expect(filtered.posts).toHaveLength(1);
		await archivePost(env, siteAdmin, filtered.posts[0]!.id);
		const afterArchive = await listSectionPosts(env, activeUser, { section: "update", tag: "mutual-aid", organizationId: null, page: 1 });
		expect(afterArchive.posts).toEqual([]);
		const auditCount = await env.DB.prepare("SELECT count(*) AS count FROM audit_log WHERE action IN ('post.created', 'post.archived')").first<number>("count");
		expect(auditCount).toBe(12);
	});

	it("only lets site administrators permanently delete community updates", async () => {
		await seedSiteAdmin();
		await seedUser();
		const created = await createPost(env, activeUser, {
			organizationId: null,
			section: "update",
			title: "Community update to remove",
			body: "This update and its conversation should be permanently removed.",
			visibility: "members",
			status: "published",
			tags: ["community"],
		});
		await createComment(env, activeUser, { postId: created.id, parentCommentId: null, body: "A linked comment." });

		await expect(deleteCommunityUpdate(env, activeUser, created.id)).rejects.toMatchObject({ reason: "forbidden" });
		await deleteCommunityUpdate(env, siteAdmin, created.id);

		await expect(env.DB.prepare("SELECT id FROM posts WHERE id = ?1").bind(created.id).first()).resolves.toBeNull();
		await expect(env.DB.prepare("SELECT id FROM comments WHERE post_id = ?1").bind(created.id).first()).resolves.toBeNull();
		const audit = await env.DB.prepare("SELECT metadata_json AS metadataJson FROM audit_log WHERE action = 'post.deleted' AND entity_id = ?1").bind(created.id).first<{ metadataJson: string }>();
		expect(JSON.parse(audit!.metadataJson)).toMatchObject({ section: "update", title: "Community update to remove", authorUserId: activeUser.id });
	});
});

describe("event moderation", () => {
	const eventDetails = {
		startsAt: "2099-09-12T18:00",
		endsAt: "2099-09-12T20:00",
		locationName: "Community Hall, Concord",
		locationUrl: "https://example.org/location",
		registrationUrl: "https://example.org/register",
		sourceUrl: "https://example.org/event",
		imageUrl: "https://example.org/event.jpg",
	};

	it("accepts UUID and scraper event review forms", () => {
		expect(eventReviewSchema.safeParse({
			postId: "123e4567-e89b-42d3-a456-426614174000",
			decision: "approve",
		}).success).toBe(true);
		expect(eventReviewSchema.safeParse({
			postId: `scraped:${"a".repeat(64)}`,
			decision: "reject",
			reason: "Add a specific location.",
		}).success).toBe(true);
	});

	it("requires a reason only when rejecting an event", () => {
		const result = eventReviewSchema.safeParse({
			postId: `scraped:${"b".repeat(64)}`,
			decision: "reject",
			reason: "   ",
		});
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.error.issues[0]?.message).toBe("Explain what needs to change before rejecting the event");
		}
	});

	it("validates inline moderation schedule edits", () => {
		expect(eventScheduleSchema.safeParse({
			intent: "update-schedule",
			postId: "123e4567-e89b-42d3-a456-426614174000",
			startsAt: "2026-09-12T18:00",
			endsAt: "2026-09-12T17:00",
		}).success).toBe(false);
	});

	it("lets moderators update a pending event schedule without removing it from the queue", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedThirdMember();
		const event = await createPost(env, activeUser, {
			organizationId: null,
			section: "event",
			title: "Event with corrected schedule",
			body: "This event needs its date corrected during moderation.",
			visibility: "members",
			status: "published",
			tags: [],
			event: eventDetails,
		});

		await expect(updatePendingEventSchedule(env, thirdMember, {
			postId: event.id,
			startsAt: "2026-09-19T17:30",
			endsAt: null,
		})).rejects.toMatchObject({ reason: "forbidden" });
		await updatePendingEventSchedule(env, siteAdmin, {
			postId: event.id,
			startsAt: "2026-09-19T17:30",
			endsAt: "2026-09-19T19:00",
		});

		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({
			eventStartsAt: "2026-09-19T17:30",
			eventEndsAt: "2026-09-19T19:00",
			eventModerationStatus: "pending",
		});
		expect((await listPendingEvents(env, siteAdmin)).map((item) => item.postId)).toContain(event.id);
		await expect(env.DB.prepare(
			"SELECT count(*) AS count FROM audit_log WHERE entity_id = ?1 AND action = 'event.schedule_updated'",
		).bind(event.id).first<number>("count")).resolves.toBe(1);
	});

	it("defaults the event feed to upcoming events and applies the date filter", async () => {
		await seedSiteAdmin();
		const createApprovedEvent = async (title: string, startsAt: string) => {
			const event = await createPost(env, siteAdmin, {
				organizationId: null,
				section: "event",
				title,
				body: `${title} details for the community calendar.`,
				visibility: "members",
				status: "published",
				tags: [],
				event: {
					startsAt,
					endsAt: null,
					locationName: null,
					locationUrl: null,
					registrationUrl: null,
					sourceUrl: null,
					imageUrl: null,
				},
			});
			await reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null });
			return event.id;
		};
		const pastId = await createApprovedEvent("Past gathering", "2020-01-15T18:00");
		const upcomingId = await createApprovedEvent("Upcoming gathering", "2099-01-15T18:00");
		const baseInput = { section: "event" as const, tag: null, organizationId: null, page: 1 };

		expect((await listSectionPosts(env, siteAdmin, baseInput)).posts.map((post) => post.id)).toEqual([upcomingId]);
		expect((await listSectionPosts(env, siteAdmin, { ...baseInput, eventTiming: "past" })).posts.map((post) => post.id)).toEqual([pastId]);
		expect((await listSectionPosts(env, siteAdmin, { ...baseInput, eventTiming: "all" })).posts.map((post) => post.id)).toEqual([pastId, upcomingId]);
	});

	it("shows twelve events per page", async () => {
		await seedSiteAdmin();
		for (let index = 1; index <= 13; index += 1) {
			const event = await createPost(env, siteAdmin, {
				organizationId: null,
				section: "event",
				title: `Upcoming event ${index}`,
				body: `Details for upcoming community event ${index}.`,
				visibility: "members",
				status: "published",
				tags: [],
				event: {
					...eventDetails,
					startsAt: `2099-10-${String(index).padStart(2, "0")}T18:00`,
				},
			});
			await reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null });
		}

		const input = { section: "event" as const, tag: null, organizationId: null, eventTiming: "upcoming" as const };
		const firstPage = await listSectionPosts(env, siteAdmin, { ...input, page: 1 });
		const secondPage = await listSectionPosts(env, siteAdmin, { ...input, page: 2 });
		expect(firstPage.posts).toHaveLength(12);
		expect(secondPage.posts).toHaveLength(1);
		expect(firstPage.totalPages).toBe(2);
	});

	it("shows approved untagged events to every member and scopes tagged events by affiliation", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedAffiliation();
		await seedAffiliation("aff-other", "Other Coalition", "other-coalition");
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		const createApprovedEvent = async (title: string, affiliationIds: string[]) => {
			const event = await createPost(env, siteAdmin, {
				organizationId: null,
				section: "event",
				title,
				body: `${title} details for the statewide calendar.`,
				visibility: "members",
				status: "published",
				tags: [],
				affiliationIds,
				event: { ...eventDetails, startsAt: "2099-09-12T18:00" },
			});
			await reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null });
			return event.id;
		};
		const statewideEventId = await createApprovedEvent("Statewide gathering", []);
		const affiliationEventId = await createApprovedEvent("Coalition gathering", ["aff-shared", "aff-other"]);

		const affiliatedFeed = await listSectionPosts(env, activeUser, { section: "event", tag: null, organizationId: null, page: 1 });
		const statewideFeed = await listSectionPosts(env, secondMember, { section: "event", tag: null, organizationId: null, page: 1 });
		expect(affiliatedFeed.posts.map((post) => post.id).sort()).toEqual([affiliationEventId, statewideEventId].sort());
		expect(affiliatedFeed.posts.find((post) => post.id === affiliationEventId)?.affiliations).toEqual([
			{ id: "aff-shared", name: "Shared Coalition", slug: "shared-coalition" },
		]);
		expect(statewideFeed.posts.map((post) => post.id)).toEqual([statewideEventId]);
		await expect(getPostById(env, secondMember, statewideEventId)).resolves.toMatchObject({ id: statewideEventId });
		await expect(getPostById(env, secondMember, affiliationEventId)).resolves.toBeNull();
	});

	it("keeps submitted events private until an organization admin approves them", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "org_admin" });

		const event = await createPost(env, activeUser, {
			organizationId: "org-one", section: "event", title: "Queer community gathering",
			body: "An evening gathering for community connection and shared learning.",
			visibility: "members", status: "published", tags: ["community"], affiliationIds: [], event: eventDetails,
			eventCover: new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "cover.png", { type: "image/png" }),
		});
		const cover = (await getPostById(env, activeUser, event.id))?.eventImageUrl;
		expect(cover).toContain(`${env.APP_ORIGIN}/event-covers/${event.id}-`);
		expect(await env.ASSETS.head(new URL(cover!).pathname.slice(1))).not.toBeNull();
		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({
			status: "draft", eventModerationStatus: "pending", eventStartsAt: eventDetails.startsAt,
		});
		expect((await listSectionPosts(env, activeUser, { section: "event", tag: null, organizationId: null, page: 1 })).posts).toEqual([]);
		expect((await listPendingEvents(env, secondMember)).map((item) => item.postId)).toContain(event.id);
		expect(await listPendingEvents(env, thirdMember)).toEqual([]);
		await expect(reviewEvent(env, thirdMember, { postId: event.id, decision: "approve", reason: null })).rejects.toMatchObject({ reason: "forbidden" });

		await reviewEvent(env, secondMember, { postId: event.id, decision: "approve", reason: null });
		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({ status: "published", eventModerationStatus: "approved" });
		expect((await listSectionPosts(env, activeUser, { section: "event", tag: null, organizationId: null, page: 1 })).posts[0]).toMatchObject({ id: event.id, eventLocationName: eventDetails.locationName });
		expect(await listNotifications(env, activeUser)).toEqual([expect.objectContaining({ type: "moderation", postId: event.id })]);
		expect(await env.DB.prepare("SELECT count(*) AS count FROM audit_log WHERE entity_id = ?1 AND action IN ('event.submitted', 'event.approved')").bind(event.id).first<number>("count")).toBe(2);
	});

	it("returns rejected and edited events to the queue with a visible reason", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		const event = await createPost(env, activeUser, {
			organizationId: "org-one", section: "event", title: "Draft event listing",
			body: "This listing needs a clearer location before it can be published.",
			visibility: "members", status: "draft", tags: [], event: eventDetails,
		});

		await reviewEvent(env, siteAdmin, { postId: event.id, decision: "reject", reason: "Confirm the accessible entrance." });
		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({
			status: "draft", eventModerationStatus: "rejected", eventRejectionReason: "Confirm the accessible entrance.",
		});
		await expect(reviewEvent(env, siteAdmin, { postId: event.id, decision: "approve", reason: null })).rejects.toMatchObject({ reason: "already-reviewed" });

		await updatePost(env, activeUser, {
			postId: event.id, organizationId: "org-one", title: "Accessible event listing",
			body: "The accessible entrance is on the east side of the community hall.",
			visibility: "members", status: "published", tags: ["accessible"],
			event: { ...eventDetails, locationName: "Community Hall, east entrance" },
		});
		await expect(getPostById(env, activeUser, event.id)).resolves.toMatchObject({ eventModerationStatus: "pending", eventRejectionReason: null });
		expect((await listPendingEvents(env, siteAdmin)).map((item) => item.postId)).toContain(event.id);
		expect(await canModerateEvents(env, activeUser)).toBe(false);
		expect(await canModerateEvents(env, siteAdmin)).toBe(true);
	});

	it("lets event authors and administrators remove events", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "org_admin" });

		const createOwnedEvent = (title: string) => createPost(env, activeUser, {
			organizationId: "org-one",
			section: "event",
			title,
			body: `${title} details for the community calendar.`,
			visibility: "members",
			status: "published",
			tags: [],
			event: eventDetails,
		});

		const authorEvent = await createOwnedEvent("Author-managed event");
		await expect(removeEvent(env, thirdMember, authorEvent.id)).rejects.toMatchObject({ reason: "forbidden" });
		await removeEvent(env, activeUser, authorEvent.id);
		await expect(getPostById(env, activeUser, authorEvent.id)).resolves.toMatchObject({ status: "archived" });

		const organizationEvent = await createOwnedEvent("Organization-managed event");
		await removeEvent(env, secondMember, organizationEvent.id);
		await expect(getPostById(env, secondMember, organizationEvent.id)).resolves.toMatchObject({ status: "archived" });

		const administratorEvent = await createOwnedEvent("Administrator-managed event");
		await removeEvent(env, siteAdmin, administratorEvent.id);
		await expect(getPostById(env, siteAdmin, administratorEvent.id)).resolves.toMatchObject({ status: "archived" });

		expect(await listPendingEvents(env, siteAdmin)).toEqual([]);
		expect(await env.DB.prepare(
			"SELECT count(*) AS count FROM audit_log WHERE action = 'event.removed'",
		).first<number>("count")).toBe(3);
	});
});

describe("dashboard data", () => {
	it("shows statewide member and organization totals", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await seedSecondOrganization();
		await seedAffiliation();
		await seedAffiliation("aff-other", "Other Coalition", "other-coalition");
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: secondMember.id });
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-other", userId: thirdMember.id });
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-shared", organizationId: "org-one" });
		await addOrganizationAffiliation(env, siteAdmin, { affiliationId: "aff-other", organizationId: "org-two" });

		expect((await getDashboardData(env, activeUser)).counts).toMatchObject({
			activeMembers: 4,
			organizations: 2,
		});
		expect((await getDashboardData(env, thirdMember)).counts).toMatchObject({
			activeMembers: 4,
			organizations: 2,
		});
		expect((await getDashboardData(env, siteAdmin)).counts).toMatchObject({
			activeMembers: 4,
			organizations: 2,
		});
	});

	it("returns live activity without exposing organization-only content", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "contributor",
		});

		const networkPost = await createPost(env, siteAdmin, {
			organizationId: null,
			section: "update",
			title: "Network-wide update",
			body: "A published update for every active member.",
			visibility: "members",
			status: "published",
			tags: [],
			attachments: [{
				id: "dashboard-image",
				objectKey: "content-images/dashboard-image.jpg",
				filename: "community-update.jpg",
				contentType: "image/jpeg",
				byteSize: 1024,
			}],
		});
		const privatePost = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "project",
			title: "Organization planning",
			body: "Private coordination for direct organization members.",
			visibility: "organization",
			status: "published",
			tags: [],
		});
		await createComment(env, activeUser, {
			postId: networkPost.id,
			body: "Thanks for sharing this update.",
			parentCommentId: null,
		});
		await createComment(env, siteAdmin, {
			postId: privatePost.id,
			body: "I added the requested planning notes.",
			parentCommentId: null,
		});

		const memberDashboard = await getDashboardData(env, activeUser);
		expect(memberDashboard.pulse.map((post) => post.id)).toEqual(
			expect.arrayContaining([networkPost.id, privatePost.id]),
		);
		expect(memberDashboard.pulse.find((post) => post.id === networkPost.id)).toMatchObject({
			thumbnailObjectKey: "content-images/dashboard-image.jpg",
			thumbnailUrl: null,
		});
		expect(memberDashboard.recentActivity).toEqual([
			expect.objectContaining({
				postId: privatePost.id,
				authorName: "Site Admin",
				thumbnailObjectKey: null,
				thumbnailUrl: null,
			}),
		]);
		expect(memberDashboard.attentionItems).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: "notifications", to: "/notifications" }),
			expect.objectContaining({ id: "profile", to: "/profile" }),
		]));

		const unrelatedDashboard = await getDashboardData(env, thirdMember);
		expect(unrelatedDashboard.pulse.map((post) => post.id)).toContain(
			networkPost.id,
		);
		expect(unrelatedDashboard.pulse.map((post) => post.id)).not.toContain(
			privatePost.id,
		);
	});

	it("personalizes affiliation activity and pending actions for the signed-in member", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedAffiliation();
		await seedAffiliation("aff-other", "Other Coalition", "other-coalition");
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		const affiliatedPost = await createPost(env, siteAdmin, {
			organizationId: null,
			section: "project",
			title: "Coalition planning sprint",
			body: "A planning update shared only with participating coalition members.",
			visibility: "members",
			status: "published",
			tags: [],
			affiliationIds: ["aff-shared"],
		});
		await submitAffiliationRequest(env, activeUser, "aff-other");

		const dashboard = await getDashboardData(env, activeUser);
		expect(dashboard.affiliationActivity).toEqual([
			expect.objectContaining({
				id: affiliatedPost.id,
				affiliationNames: "Shared Coalition",
			}),
		]);
		expect(dashboard.attentionItems).toEqual(expect.arrayContaining([
			expect.objectContaining({ id: "profile", count: null }),
			expect.objectContaining({ id: "requests", count: 1, to: "/profile" }),
		]));
		await createComment(env, siteAdmin, { postId: affiliatedPost.id, body: "See you there!", parentCommentId: null });
		await togglePostSupport(env, activeUser, affiliatedPost.id);
		const scoped = await getDashboardData(env, activeUser, { workspaceAffiliationId: "aff-shared" });
		expect(scoped.pulse.map(item => item.kind).sort()).toEqual(["comment", "post", "support"]);
		expect(scoped.pulse.every(item => item.id === affiliatedPost.id)).toBe(true);
		expect((await getDashboardData(env, activeUser, { workspaceAffiliationId: null })).pulse).toEqual([]);
	});

	it("scopes moderation counts and lists only approved future events", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedOrganization();
		await env.DB.prepare("UPDATE organizations SET logo_object_key = 'organization-logos/community-center.png' WHERE id = 'org-one'").run();
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: activeUser.id,
			role: "contributor",
		});
		await setOrganizationMembership(env, siteAdmin, {
			organizationId: "org-one",
			userId: secondMember.id,
			role: "org_admin",
		});
		const nextYear = new Date().getUTCFullYear() + 1;
		const event = await createPost(env, activeUser, {
			organizationId: "org-one",
			section: "event",
			title: "Future community gathering",
			body: "A future gathering that requires moderation.",
			visibility: "members",
			status: "published",
			tags: [],
			event: {
				startsAt: `${nextYear}-06-15T18:00`,
				endsAt: null,
				locationName: "Concord",
				locationUrl: null,
				registrationUrl: null,
				sourceUrl: null,
				imageUrl: "https://example.org/community-gathering.jpg",
			},
		});

		expect((await getDashboardData(env, activeUser)).counts.pendingEvents).toBe(0);
		expect((await getDashboardData(env, secondMember)).counts.pendingEvents).toBe(1);
		expect((await getDashboardData(env, siteAdmin)).counts.pendingEvents).toBe(1);

		await reviewEvent(env, secondMember, {
			postId: event.id,
			decision: "approve",
			reason: null,
		});
		const dashboard = await getDashboardData(env, activeUser);
		expect(dashboard.counts.pendingEvents).toBe(0);
		expect(dashboard.counts.upcomingEvents).toBe(1);
		expect(dashboard.upcomingEvents).toEqual([
			expect.objectContaining({
				postId: event.id,
				locationName: "Concord",
				organizationName: "Community Center",
				organizationSlug: "community-center",
				organizationLogoObjectKey: "organization-logos/community-center.png",
				thumbnailObjectKey: null,
				thumbnailUrl: "https://example.org/community-gathering.jpg",
			}),
		]);
		expect(dashboard.pulse.find((post) => post.id === event.id)).toMatchObject({
			organizationName: "Community Center",
			organizationSlug: "community-center",
			organizationLogoObjectKey: "organization-logos/community-center.png",
			thumbnailObjectKey: null,
			thumbnailUrl: "https://example.org/community-gathering.jpg",
		});
	});
});

describe("workspace search", () => {
	it("groups matching records and preserves profile and affiliation visibility", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember("hidden");
		await seedThirdMember();
		await seedOrganization();
		await seedAffiliation();
		await addUserAffiliation(env, siteAdmin, { affiliationId: "aff-shared", userId: activeUser.id });
		const project = await createPost(env, siteAdmin, {
			organizationId: null,
			section: "project",
			title: "Coalition resource exchange",
			body: "Shared planning for coalition participants.",
			visibility: "members",
			status: "published",
			tags: ["mutual-aid"],
			affiliationIds: ["aff-shared"],
		});
		const update = await createPost(env, siteAdmin, {
			organizationId: null,
			section: "update",
			title: "Statewide resource exchange",
			body: "A network update available to every active member.",
			visibility: "members",
			status: "published",
			tags: [],
		});

		const organizationResults = await searchWorkspace(env, activeUser, "community");
		expect(organizationResults.organizations).toEqual([
			expect.objectContaining({ id: "org-one", slug: "community-center" }),
		]);

		const memberResults = await searchWorkspace(env, activeUser, "second");
		expect(memberResults.members).toHaveLength(0);
		expect((await searchWorkspace(env, siteAdmin, "second")).members).toEqual([
			expect.objectContaining({ id: secondMember.id }),
		]);

		expect((await searchWorkspace(env, activeUser, "resource exchange")).projects.map((item) => item.id)).toContain(project.id);
		expect((await searchWorkspace(env, thirdMember, "resource exchange")).projects.map((item) => item.id)).not.toContain(project.id);
		expect((await searchWorkspace(env, thirdMember, "resource exchange")).updates.map((item) => item.id)).toContain(update.id);
	});

	it("treats SQL wildcard characters as literal search text", async () => {
		await seedUser();
		await seedOrganization();
		expect((await searchWorkspace(env, activeUser, "%_")).organizations).toHaveLength(0);
	});
});

describe("post conversations", () => {
	it("returns the latest published comments for inline feed previews", async () => {
		await seedSiteAdmin();
		await seedUser();
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "update", title: "Previewed conversation", body: "An update with enough comments to exercise the feed preview.", visibility: "members", status: "published", tags: [],
		});
		const comments = [];
		for (let index = 0; index < 4; index += 1) {
			comments.push(await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: `Feed comment ${index + 1}` }));
		}
		for (let index = 0; index < comments.length; index += 1) {
			await env.DB.prepare("UPDATE comments SET created_at = ?1 WHERE id = ?2").bind(`2026-01-0${index + 1}T12:00:00.000Z`, comments[index].id).run();
		}
		await archiveComment(env, activeUser, { postId: post.id, commentId: comments[3].id });

		const previews = await listFeedCommentPreviews(env, [post.id], 2);
		expect(previews.map((comment) => comment.body)).toEqual(["Feed comment 2", "Feed comment 3"]);
		expect(previews.every((comment) => comment.postId === post.id)).toBe(true);
	});

	it("creates comments and one-level reply threads on visible published posts", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "update", title: "Community conversation", body: "A published update open to ecosystem conversation.", visibility: "members", status: "published", tags: [],
		});
		const root = await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "Here is some useful context." });
		const reply = await createComment(env, secondMember, { postId: post.id, parentCommentId: root.id, body: "Thanks — this helps clarify the next step." });

		const comments = await listPostComments(env, activeUser, post.id);
		expect(comments).toHaveLength(1);
		expect(comments[0]).toMatchObject({ id: root.id, body: "Here is some useful context.", canEdit: true });
		expect(comments[0]?.replies[0]).toMatchObject({ id: reply.id, parentCommentId: root.id });
		await expect(createComment(env, activeUser, { postId: post.id, parentCommentId: reply.id, body: "A reply that is nested too deeply." })).rejects.toMatchObject({ reason: "invalid-parent" });
	});

	it("limits editing to authors and lets organization admins remove comments", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "org_admin" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: thirdMember.id, role: "viewer" });
		const post = await createPost(env, activeUser, {
			organizationId: "org-one", section: "project", title: "Project discussion", body: "An organization project with a focused discussion.", visibility: "organization", status: "published", tags: [],
		});
		const root = await createComment(env, thirdMember, { postId: post.id, parentCommentId: null, body: "My first version of this comment." });
		const reply = await createComment(env, activeUser, { postId: post.id, parentCommentId: root.id, body: "A reply that should remain visible." });
		await expect(updateComment(env, activeUser, { postId: post.id, commentId: root.id, body: "Unauthorized rewrite." })).rejects.toMatchObject({ reason: "forbidden" });
		await updateComment(env, thirdMember, { postId: post.id, commentId: root.id, body: "My corrected comment." });
		await archiveComment(env, secondMember, { postId: post.id, commentId: root.id });

		const comments = await listPostComments(env, thirdMember, post.id);
		expect(comments[0]).toMatchObject({ id: root.id, body: null, status: "archived", canEdit: false, canDelete: false });
		expect(comments[0]?.replies[0]).toMatchObject({ id: reply.id, body: "A reply that should remain visible." });
	});

	it("blocks comments on drafts and records the comment lifecycle", async () => {
		await seedSiteAdmin();
		await seedUser();
		const draft = await createPost(env, siteAdmin, {
			organizationId: null, section: "legislation", title: "Draft policy note", body: "This draft is not open for conversation yet.", visibility: "members", status: "draft", tags: [],
		});
		await expect(createComment(env, siteAdmin, { postId: draft.id, parentCommentId: null, body: "Do not add this." })).rejects.toMatchObject({ reason: "post-unavailable" });
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "legislation", title: "Published policy note", body: "This policy note is ready for member discussion.", visibility: "members", status: "published", tags: [],
		});
		const comment = await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "Initial policy response." });
		await updateComment(env, activeUser, { postId: post.id, commentId: comment.id, body: "Updated policy response." });
		await archiveComment(env, siteAdmin, { postId: post.id, commentId: comment.id });
		const actions = await env.DB.prepare("SELECT action FROM audit_log WHERE entity_type = 'comment' ORDER BY created_at, rowid").all<{ action: string }>();
		expect(actions.results.map((entry) => entry.action)).toEqual(["comment.created", "comment.updated", "comment.archived"]);
		expect(await listPostComments(env, activeUser, post.id)).toEqual([]);
	});
});

describe("post interactions and notifications", () => {
	it("toggles one support per member, notifies the author once, and audits both states", async () => {
		await seedSiteAdmin();
		await seedUser();
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "update", title: "A supported update", body: "Members can signal support for this published update.", visibility: "members", status: "published", tags: [],
		});
		await expect(togglePostSupport(env, activeUser, post.id)).resolves.toMatchObject({ supported: true, supportCount: 1, notifiedUserId: siteAdmin.id });
		await expect(getPostById(env, activeUser, post.id)).resolves.toMatchObject({ supportCount: 1, viewerSupported: true });
		expect(await listNotifications(env, siteAdmin)).toEqual([expect.objectContaining({ type: "support", postId: post.id, body: expect.stringContaining("Test Member") })]);
		await expect(togglePostSupport(env, activeUser, post.id)).resolves.toMatchObject({ supported: false, supportCount: 0, notifiedUserId: null });
		await expect(getPostById(env, activeUser, post.id)).resolves.toMatchObject({ supportCount: 0, viewerSupported: false });
		await expect(togglePostSupport(env, activeUser, post.id)).resolves.toMatchObject({ supported: true, supportCount: 1, notifiedUserId: null });
		expect(await listNotifications(env, siteAdmin)).toHaveLength(1);
		const actions = await env.DB.prepare("SELECT action FROM audit_log WHERE action LIKE 'post.%supported' ORDER BY created_at, rowid").all<{ action: string }>();
		expect(actions.results.map((entry) => entry.action)).toEqual(["post.supported", "post.unsupported", "post.supported"]);
	});

	it("only offers mention targets who can see the post", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		await seedThirdMember();
		await seedOrganization();
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: activeUser.id, role: "contributor" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id, role: "viewer" });
		const post = await createPost(env, activeUser, {
			organizationId: "org-one", section: "project", title: "Internal mention test", body: "Only direct organization members can join this discussion.", visibility: "organization", status: "published", tags: [],
		});
		const mentionable = await listMentionableMembers(env, activeUser, post.id);
		expect(mentionable.map((member) => member.id)).toContain(secondMember.id);
		expect(mentionable.map((member) => member.id)).not.toContain(thirdMember.id);
		await expect(createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "A crafted invalid mention.", mentionUserIds: [thirdMember.id] })).rejects.toMatchObject({ reason: "member-unavailable" });
		await setOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: thirdMember.id, role: "viewer" });
		await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "A valid internal mention for @Second Member and @Third Member.", mentionUserIds: [secondMember.id, thirdMember.id] });
		expect(await countUnreadNotifications(env, secondMember)).toBe(1);
		expect(await countUnreadNotifications(env, thirdMember)).toBe(1);
		await removeOrganizationMembership(env, siteAdmin, { organizationId: "org-one", userId: secondMember.id });
		expect(await countUnreadNotifications(env, secondMember)).toBe(0);
		expect(await listNotifications(env, secondMember)).toEqual([]);
	});

	it("creates deduplicated comment and mention notifications", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "legislation", title: "Notification test", body: "A policy conversation that generates relevant notifications.", visibility: "members", status: "published", tags: [],
		});
		const root = await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "Mentioning a member in this policy thread.", mentionUserId: secondMember.id });
		expect(await countUnreadNotifications(env, secondMember)).toBe(1);
		expect(await listNotifications(env, secondMember)).toEqual([expect.objectContaining({ type: "mention", postId: post.id, commentId: root.id })]);
		expect(await countUnreadNotifications(env, siteAdmin)).toBe(1);

		await createComment(env, secondMember, { postId: post.id, parentCommentId: root.id, body: "Replying to the thread author.", mentionUserId: activeUser.id });
		const activeNotifications = await listNotifications(env, activeUser);
		expect(activeNotifications).toHaveLength(1);
		expect(activeNotifications[0]).toMatchObject({ type: "mention" });
		const mentionCount = await env.DB.prepare("SELECT count(*) AS count FROM post_mentions").first<number>("count");
		expect(mentionCount).toBe(2);
	});

	it("marks individual and all notifications read without changing another inbox", async () => {
		await seedSiteAdmin();
		await seedUser();
		await seedSecondMember();
		const post = await createPost(env, siteAdmin, {
			organizationId: null, section: "update", title: "Inbox controls", body: "A post used to validate notification read controls.", visibility: "members", status: "published", tags: [],
		});
		await createComment(env, activeUser, { postId: post.id, parentCommentId: null, body: "First notification for the author." });
		await createComment(env, secondMember, { postId: post.id, parentCommentId: null, body: "Second notification for the author." });
		const inbox = await listNotifications(env, siteAdmin);
		expect(inbox).toHaveLength(2);
		await markNotificationRead(env, siteAdmin.id, inbox[0]!.id);
		expect(await countUnreadNotifications(env, siteAdmin)).toBe(1);
		await markNotificationRead(env, activeUser.id, inbox[1]!.id);
		expect(await countUnreadNotifications(env, siteAdmin)).toBe(1);
		await markAllNotificationsRead(env, siteAdmin.id);
		expect(await countUnreadNotifications(env, siteAdmin)).toBe(0);
	});
});
