import { redirect } from "react-router";

import type { Route } from "./+types/affiliation-feed";
import { requireAuthenticatedUser } from "~/lib/auth.server";

export async function loader({ request, context }: Route.LoaderArgs) {
	await requireAuthenticatedUser(request, context.cloudflare.env);
	throw redirect("/home");
}
