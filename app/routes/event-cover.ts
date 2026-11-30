import type { Route } from "./+types/event-cover";
import { requireAuthenticatedUser } from "~/lib/auth.server";
import { eventPostIdSchema } from "~/lib/event-review";
import { getPostById } from "~/models/posts.server";

export async function loader({ request, context, params }: Route.LoaderArgs) {
	const env = context.cloudflare.env;
	const match = /^(.+)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(?:png|jpg|webp|gif)$/.exec(params.filename);
	const notFound = () => new Response("Not found", { status: 404 });
	if (!match || !eventPostIdSchema.safeParse(match[1]).success) throw notFound();
	const id = match[1];
	const key = `event-covers/${params.filename}`;
	const row = await env.DB.prepare(
		`SELECT (p.status = 'published' AND p.visibility = 'members' AND e.moderation_status = 'approved'
		 AND o.status = 'active' AND o.directory_status = 'published'
		 AND NOT EXISTS (SELECT 1 FROM post_affiliations a WHERE a.post_id = p.id)) AS isPublic
		 FROM events e JOIN posts p ON p.id = e.post_id LEFT JOIN organizations o ON o.id = p.organization_id
		 WHERE p.section = 'event' AND p.id = ? AND e.image_url = ?`
	).bind(id, new URL("/" + key, env.APP_ORIGIN).href).first<{ isPublic: number | null }>();
	if (!row) throw notFound();
	if (!row.isPublic && !await getPostById(env, await requireAuthenticatedUser(request, env), id)) throw notFound();
	const object = await env.ASSETS.get(key);
	if (!object) throw notFound();
	const headers = new Headers();
	object.writeHttpMetadata(headers);
	headers.set("Cache-Control", "private, no-store");
	headers.set("X-Content-Type-Options", "nosniff");
	return new Response(object.body, { headers });
}
