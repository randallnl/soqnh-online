import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import postDetailSource from "../app/routes/post-detail.tsx?raw";

// Exercise the actual route SQL against D1, including its authorization guard.
const coverUpdate = postDetailSource.match(/`(UPDATE events SET image_url[\s\S]*?)`/)?.[1];
if (!coverUpdate) throw new Error("Event cover update query was not found");

beforeAll(async () => {
	await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

it.each([
	{ role: "site_admin", status: "draft", sameOrganization: true, changes: 1 },
	{ role: "contributor", status: "draft", sameOrganization: true, changes: 1 },
	{ role: "org_admin", status: "published", sameOrganization: true, changes: 1 },
	{ role: "viewer", status: "draft", sameOrganization: true, changes: 0 },
	{ role: "contributor", status: "draft", sameOrganization: false, changes: 0 },
	{ role: "org_admin", status: "draft", sameOrganization: false, changes: 0 },
	{ role: "site_admin", status: "archived", sameOrganization: true, changes: 0 },
])("saves event cover for $role / $status / same organization $sameOrganization", async ({ role, status, sameOrganization, changes }) => {
	const id = crypto.randomUUID();
	const userId = crypto.randomUUID();
	const organizationId = crypto.randomUUID();
	const otherOrganizationId = crypto.randomUUID();
	await env.DB.batch([
		env.DB.prepare("INSERT INTO users (id, email, status) VALUES (?, ?, 'active')").bind(userId, `${userId}@example.org`),
		env.DB.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, 'Event host', ?)").bind(organizationId, organizationId),
		env.DB.prepare("INSERT INTO organizations (id, name, slug) VALUES (?, 'Other host', ?)").bind(otherOrganizationId, otherOrganizationId),
		env.DB.prepare("INSERT INTO posts (id, author_user_id, organization_id, section, title, body, status) VALUES (?, ?, ?, 'event', 'Clothing swap', 'Event details', ?)").bind(id, userId, organizationId, status),
		env.DB.prepare("INSERT INTO events (post_id, starts_at, moderation_status) VALUES (?, '2026-12-19T10:00', 'pending')").bind(id),
	]);
	if (role !== "site_admin") {
		await env.DB.prepare("INSERT INTO organization_memberships (organization_id, user_id, role) VALUES (?, ?, ?)")
			.bind(sameOrganization ? organizationId : otherOrganizationId, userId, role).run();
	}
	const imageUrl = `https://example.org/event-covers/${id}.png`;
	const result = await env.DB.prepare(coverUpdate).bind(imageUrl, id, role === "site_admin" ? 1 : 0, userId).run();
	expect(result.meta.changes).toBe(changes);
	expect(await env.DB.prepare("SELECT image_url, moderation_status FROM events WHERE post_id = ?").bind(id).first())
		.toEqual({ image_url: changes ? imageUrl : null, moderation_status: "pending" });
});
