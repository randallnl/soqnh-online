import { Link } from "react-router";
import type { Route } from "./+types/public-region";
import { dashboardRegions, regionPath } from "~/lib/regions";
import { listPublishedCalendarEvents, listPublishedOrganizations } from "~/models/public-directory.server";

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
	return <div className="public-calendar-page public-region-page">
		<header className="public-calendar-heading"><div><p className="eyebrow">Region dashboard</p><h1>{region}</h1><p>Explore local organizations and upcoming events from hosts in this region.</p></div></header>
		<section><h2>Organizations</h2>
			{organizations.length ? <ul>{organizations.map((org) => <li key={org.slug}><Link to={"/directory/" + encodeURIComponent(org.slug)}>{org.name}</Link>{org.townCity && <> · {org.townCity}</>}</li>)}</ul> : <p>No public directory listings in this region yet.</p>}
			<Link to={"/directory" + query}>Browse the regional directory →</Link>
		</section>
		<section><h2>Events in the next 30 days</h2>
			{events.length ? <ul>{events.map((event, index) => <li key={index}><strong>{event.title}</strong> · {event.startsAt.slice(0, 10)} · {event.organizationName}</li>)}</ul> : <p>No public events from regional hosts in the next 30 days.</p>}
			<Link to={"/calendar" + query}>Open the regional calendar →</Link>
		</section>
	</div>;
}
