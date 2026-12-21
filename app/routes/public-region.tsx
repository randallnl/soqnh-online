import { Link } from "react-router";
import { PublicEventPreview, PublicOrganizationPreview } from "~/components/public-preview-grids";
import type { Route } from "./+types/public-region";
import { dashboardRegions, regionPath } from "~/lib/regions";
import { listPublishedCalendarEvents, listPublishedOrganizations } from "~/models/public-directory.server";

const regionalArt = {
	"Great North Woods": "tracks",
	"North Country": "tracks",
	"White Mountains": "ski-lift",
	"Lakes Region": "lakes",
	"Dartmouth-Lake Sunapee Region": "kayaks",
	"Monadnock Region": "mountain",
	"Merrimack Valley": "state-house",
	Seacoast: "tugboats",
} satisfies Record<typeof dashboardRegions[number], string>;

export async function loader({ params, context }: Route.LoaderArgs) {
	const region = dashboardRegions.find((name) => regionPath(name) === "/regions/" + params.region);
	if (!region) throw new Response("Region not found", { status: 404 });
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
	const end = new Date(today + "T00:00:00Z");
	end.setUTCDate(end.getUTCDate() + 30);
	const [all, events] = await Promise.all([
		listPublishedOrganizations(context.cloudflare.env),
		listPublishedCalendarEvents(context.cloudflare.env, today, end.toISOString().slice(0, 10), region),
	]);
	return { region, organizations: all.filter((org) => org.region?.trim() === region).slice(0, 6), events: events.slice(0, 6) };
}

export function meta({ data }: Route.MetaArgs) {
	return [{ title: (data?.region ?? "Region") + " · NH Connect" }];
}

export default function PublicRegion({ loaderData: { region, organizations, events } }: Route.ComponentProps) {
	const query = "?region=" + encodeURIComponent(region);
	return <>
		<header className="region-hero" data-art={regionalArt[region]}>
			<div className="region-hero-art" style={{ backgroundImage: `url("/images/region-${regionalArt[region]}.webp")` }} />
			<div className="region-hero-copy">
				<p className="eyebrow">NH Connect / Regional guide</p>
				<h1>{region}</h1>
				<p>Meet the organizations working here and find your next community gathering.</p>
			</div>
		</header>
		<div className="public-calendar-page public-region-page">
		<section className="public-home-section" aria-labelledby="regional-organizations">
			<header><div><p className="eyebrow">Local directory</p><h2 id="regional-organizations">Meet your neighbors</h2></div>
				<Link to={"/directory" + query}>Browse the regional directory →</Link></header>
			{organizations.length ? <PublicOrganizationPreview organizations={organizations} /> : <p className="region-empty">No public directory listings in this region yet.</p>}
		</section>
		<section className="public-home-section" aria-labelledby="regional-events">
			<header><div><p className="eyebrow">Community Calendar</p><h2 id="regional-events">The next 30 days</h2></div>
				<Link to={"/calendar" + query}>Explore the regional calendar →</Link></header>
			{events.length ? <PublicEventPreview events={events} /> : <p className="region-empty">No public events from regional hosts in the next 30 days.</p>}
		</section>
		</div>
	</>;
}
