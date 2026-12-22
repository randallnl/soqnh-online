import { Link } from "react-router";

import type { Route } from "./+types/public-home";
import { publicPageMeta } from "~/lib/public-meta";
import { januaryPoster, gatheringTagline } from "~/lib/queer-connection";
import { queerConnection } from "~/models/queer-connection.server";
import { Icon } from "~/components/icon";
import { PublicHeroCarousel, type PublicHeroSlide } from "~/components/public-hero-carousel";
import { PublicEventPreview, PublicOrganizationPreview } from "~/components/public-preview-grids";
import { listPublishedOrganizations, listPublishedUpcomingCalendarEvents } from "~/models/public-directory.server";
import { listActivePublicSpotlights } from "~/models/public-spotlights.server";

const DIRECTORY_PREVIEW_LIMIT = 6;

function todayInNewHampshire() {
	const parts = new Intl.DateTimeFormat("en-CA", {
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		timeZone: "America/New_York",
	}).formatToParts(new Date());
	const value = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value ?? "";
	return `${value("year")}-${value("month")}-${value("day")}`;
}

const defaultHero = {
	id: "default",
	isSpotlight: false,
	eyebrow: "NH Connect by Queerlective",
	headline: "Find community. Share space. Stay connected.",
	message: "Discover affirming organizations, businesses, resources, and gatherings across New Hampshire.",
	imageAlt: "Queerlective community members carrying a parade quilt through Manchester",
	imageUrl: "/images/manchester-parade-quilt-hero.jpg",
	width: 2400,
	height: 1143,
	photoCredit: "Photo by Steven Hamilton",
	primaryButtonLabel: "Explore the directory",
	primaryButtonUrl: "/directory",
	secondaryButtonLabel: "View community events",
	secondaryButtonUrl: "/calendar",
};

export function meta({ loaderData }: Route.MetaArgs) {
	return publicPageMeta({
		path: "/",
		title: "NH Connect · Find community across New Hampshire",
		description: "Explore affirming organizations and community events across New Hampshire through Queerlective's NH Connect.",
		hero: loaderData?.slides[0] ?? defaultHero,
	});
}

export function headers() {
	return { "Cache-Control": "no-store" };
}

export async function loader({ context }: Route.LoaderArgs) {
	const [organizations, upcomingEvents, spotlights] = await Promise.all([
		listPublishedOrganizations(context.cloudflare.env),
		listPublishedUpcomingCalendarEvents(context.cloudflare.env, todayInNewHampshire()),
		listActivePublicSpotlights(context.cloudflare.env),
	]);
	const slides: PublicHeroSlide[] = spotlights.map((spotlight) => ({
		id: spotlight.id,
		isSpotlight: true,
		eyebrow: spotlight.eyebrow,
		headline: spotlight.headline,
		message: spotlight.message,
		imageUrl: `/spotlights/${encodeURIComponent(spotlight.id)}/media`,
		imageAlt: spotlight.imageAlt,
		photoCredit: spotlight.photoCredit,
		primaryButtonLabel: spotlight.primaryButtonLabel,
		primaryButtonUrl: spotlight.primaryButtonUrl,
		secondaryButtonLabel: spotlight.secondaryButtonLabel,
		secondaryButtonUrl: spotlight.secondaryButtonUrl,
	}));
	if (!slides.length) slides.push(defaultHero);
	if (Date.now() < Date.parse(januaryPoster.startsAt) && queerConnection.registrationUrl
		&& !slides.some(slide => slide.headline.toLowerCase().includes("nh queer connection"))) {
		slides.unshift({
			id: "nh-queer-connection-january-2027",
			isSpotlight: true,
			eyebrow: "January 11, 2027 · 6–7 PM Eastern",
			headline: queerConnection.name,
			message: gatheringTagline + " Join Randall from Queerlective for a free hour on Zoom. Allies welcome!",
			imageUrl: januaryPoster.imageUrl,
			imageAlt: januaryPoster.imageAlt,
			photoCredit: null,
			primaryButtonLabel: "Register on Zoom",
			primaryButtonUrl: queerConnection.registrationUrl,
			secondaryButtonLabel: "About the gathering",
			secondaryButtonUrl: "/queer-connection",
		});
	}
	return {
		organizationCount: organizations.length,
		organizations: organizations.slice(0, DIRECTORY_PREVIEW_LIMIT),
		upcomingEvents,
		slides,
	};
}

export default function PublicHome({ loaderData }: Route.ComponentProps) {
	return <>
		<PublicHeroCarousel slides={loaderData.slides} />

		<div className="public-home-content">
			<section aria-label="Explore NH Connect" className="public-home-paths">
				<Link to="/directory"><span className="public-home-path-icon"><Icon name="building" size={25} /></span><div><p className="eyebrow">Public directory</p><h2>Find people doing the work</h2><p>Explore {loaderData.organizationCount} participating {loaderData.organizationCount === 1 ? "organization" : "organizations"}, businesses, services, and community spaces.</p><strong>Browse the directory <Icon name="chevron-right" size={16} /></strong></div></Link>
				<Link to="/calendar"><span className="public-home-path-icon public-home-path-icon--calendar"><Icon name="calendar" size={25} /></span><div><p className="eyebrow">Community calendar</p><h2>See what is happening next</h2><p>Find public events shared by participating organizations from around New Hampshire.</p><strong>Open the calendar <Icon name="chevron-right" size={16} /></strong></div></Link>
			</section>

			{loaderData.upcomingEvents.length > 0 && <section className="public-home-section">
				<header><div><p className="eyebrow">Coming up</p><h2>Gather with community</h2></div><Link to="/calendar">View the Community Calendar <Icon name="chevron-right" size={16} /></Link></header>
				<PublicEventPreview events={loaderData.upcomingEvents} />
			</section>}

			{loaderData.organizations.length > 0 && <section className="public-home-section">
				<header><div><p className="eyebrow">From the directory</p><h2>Meet participating organizations</h2></div><Link to="/directory">Explore all organizations <Icon name="chevron-right" size={16} /></Link></header>
				<PublicOrganizationPreview organizations={loaderData.organizations} />
			</section>}
		</div>
	</>;
}
