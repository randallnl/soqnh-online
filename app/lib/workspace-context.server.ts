import type { PostAffiliationOption } from "~/models/posts.server";

const COOKIE_NAME = "nhconnect_workspace";
const COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export type WorkspaceContext =
	| {
		kind: "general";
		affiliationId: null;
		slug: null;
		name: "General workspace";
		tone: "general";
	}
	| {
		kind: "affiliation";
		affiliationId: string;
		slug: string;
		name: string;
		tone: "plum" | "blue" | "green" | "gold" | "rose";
	};

function readCookie(request: Request) {
	const header = request.headers.get("Cookie");
	if (!header) return null;
	for (const part of header.split(";")) {
		const separator = part.indexOf("=");
		if (separator === -1 || part.slice(0, separator).trim() !== COOKIE_NAME) continue;
		try {
			return decodeURIComponent(part.slice(separator + 1).trim());
		} catch {
			return null;
		}
	}
	return null;
}

function affiliationTone(slug: string): "plum" | "blue" | "green" | "gold" | "rose" {
	const tones = ["plum", "blue", "green", "gold", "rose"] as const;
	const hash = Array.from(slug).reduce((total, character) => ((total * 31) + character.charCodeAt(0)) >>> 0, 0);
	return tones[hash % tones.length];
}

export function resolveWorkspaceContext(
	request: Request,
	affiliations: PostAffiliationOption[],
): WorkspaceContext {
	const value = readCookie(request);
	if (value?.startsWith("affiliation:")) {
		const affiliationId = value.slice("affiliation:".length);
		const affiliation = affiliations.find((candidate) => candidate.id === affiliationId);
		if (affiliation) return {
			kind: "affiliation",
			affiliationId: affiliation.id,
			slug: affiliation.slug,
			name: affiliation.name,
			tone: affiliationTone(affiliation.slug),
		};
	}
	return { kind: "general", affiliationId: null, slug: null, name: "General workspace", tone: "general" };
}

export function serializeWorkspaceContextCookie(request: Request, affiliationId: string | null) {
	const value = encodeURIComponent(affiliationId ? `affiliation:${affiliationId}` : "general");
	const attributes = [
		`${COOKIE_NAME}=${value}`,
		"Path=/",
		"HttpOnly",
		"SameSite=Lax",
		`Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
	];
	if (new URL(request.url).protocol === "https:") attributes.push("Secure");
	return attributes.join("; ");
}
