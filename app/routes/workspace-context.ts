import { redirect } from "react-router";

import type { Route } from "./+types/workspace-context";
import { sanitizeReturnTo } from "~/lib/auth";
import { requireAuthenticatedUser } from "~/lib/auth.server";
import { requireSameOrigin } from "~/lib/http.server";
import { serializeWorkspaceContextCookie } from "~/lib/workspace-context.server";
import { listMemberAffiliations } from "~/models/posts.server";

export async function action({ request, context }: Route.ActionArgs) {
	requireSameOrigin(request);
	const user = await requireAuthenticatedUser(request, context.cloudflare.env);
	const formData = await request.formData();
	const requestedValue = formData.get("workspace");
	const affiliations = await listMemberAffiliations(context.cloudflare.env, user);
	const affiliationId = typeof requestedValue === "string" && requestedValue !== "general"
		? affiliations.find((affiliation) => affiliation.id === requestedValue)?.id ?? null
		: null;
	return redirect(sanitizeReturnTo(formData.get("returnTo")), {
		headers: { "Set-Cookie": serializeWorkspaceContextCookie(request, affiliationId) },
	});
}
