import type { MetaDescriptor } from "react-router";

const publicOrigin = "https://weconnectnh.org";

type PagePreview = {
	path: string;
	title: string;
	description: string;
	hero: {
		imageUrl: string;
		imageAlt: string;
		width?: number;
		height?: number;
	};
};

export function publicPageMeta({ path, title, description, hero }: PagePreview): MetaDescriptor[] {
	const url = new URL(path, publicOrigin).href;
	const image = new URL(hero.imageUrl, publicOrigin).href;
	return [
		{ title },
		{ name: "description", content: description },
		{ tagName: "link", rel: "canonical", href: url },
		{ property: "og:type", content: "website" },
		{ property: "og:site_name", content: "NH Connect" },
		{ property: "og:url", content: url },
		{ property: "og:title", content: title },
		{ property: "og:description", content: description },
		{ property: "og:image", content: image },
		{ property: "og:image:alt", content: hero.imageAlt },
		...(hero.width && hero.height ? [
			{ property: "og:image:width", content: String(hero.width) },
			{ property: "og:image:height", content: String(hero.height) },
		] : []),
		{ name: "twitter:card", content: "summary_large_image" },
		{ name: "twitter:title", content: title },
		{ name: "twitter:description", content: description },
		{ name: "twitter:image", content: image },
		{ name: "twitter:image:alt", content: hero.imageAlt },
	];
}
