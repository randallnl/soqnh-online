import { expect, it } from "vitest";
import { publicPageMeta } from "../app/lib/public-meta";

const page = { path: "/", title: "NH Connect", description: "Find community across New Hampshire." };

it("uses absolute URLs and the same accessible hero for both preview formats", () => {
	const hero = { imageUrl: "/images/photo.webp", imageAlt: "An outdoor festival", width: 1500, height: 999 };
	const tags = publicPageMeta({ ...page, path: "/queer-connection", hero });
	const url = "https://weconnectnh.org/queer-connection";
	const image = "https://weconnectnh.org/images/photo.webp";
	expect(tags).toEqual(expect.arrayContaining([
		{ tagName: "link", rel: "canonical", href: url },
		{ property: "og:url", content: url },
		{ property: "og:image", content: image },
		{ property: "og:image:alt", content: hero.imageAlt },
		{ property: "og:image:width", content: "1500" },
		{ property: "og:image:height", content: "999" },
		{ name: "twitter:card", content: "summary_large_image" },
		{ name: "twitter:image", content: image },
		{ name: "twitter:image:alt", content: hero.imageAlt },
	]));
});

it("keeps the public spotlight media URL without inventing dimensions", () => {
	const tags = publicPageMeta({ ...page, hero: { imageUrl: "/spotlights/one/media", imageAlt: "Concert" } });
	expect(tags).toContainEqual({ property: "og:image", content: "https://weconnectnh.org/spotlights/one/media" });
	expect(tags.some((tag) => "property" in tag && ["og:image:width", "og:image:height"].includes(String(tag.property)))).toBe(false);
});
