import { Link } from "react-router";
import { isJanuaryGathering, januaryPoster } from "~/lib/queer-connection";
import { Icon } from "~/components/icon";
import { initials } from "~/lib/media";
import { organizationCategoryLabel, organizationCategoryTone, parseOrganizationCategories } from "~/lib/organization-categories";
import type { PublicCalendarEvent, PublicOrganizationSummary } from "~/models/public-directory.server";

function safeHttpUrl(value: string | null) {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
	} catch {
		return null;
	}
}

function formatEventDateTime(value: string) {
	const local = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
	const date = local
		? new Date(Date.UTC(Number(local[1]), Number(local[2]) - 1, Number(local[3]), Number(local[4]), Number(local[5])))
		: new Date(value);
	return new Intl.DateTimeFormat("en-US", {
		weekday: "short",
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZone: local ? "UTC" : "America/New_York",
	}).format(date);
}

export function PublicEventPreview({ events }: { events: PublicCalendarEvent[] }) {
	return <div className="public-home-event-grid">{events.map((event) => {
		const eventUrl = safeHttpUrl(event.registrationUrl) || safeHttpUrl(event.externalUrl) || safeHttpUrl(event.sourceUrl);
		const imageUrl = safeHttpUrl(event.imageUrl) ?? (isJanuaryGathering(event, event.organizationSlug) ? januaryPoster.imageUrl : null);
		const contents = <>
			<div className="public-upcoming-event-image">{imageUrl ? <img alt="" loading="lazy" referrerPolicy="no-referrer" src={imageUrl} /> : <Icon name="calendar" size={28} />}</div>
			<div className="public-upcoming-event-body"><p>{formatEventDateTime(event.startsAt)}</p><h3>{event.title}</h3><span className="public-home-event-host"><span>{event.organizationHasLogo ? <img alt="" loading="lazy" src={`/directory/${encodeURIComponent(event.organizationSlug)}/media/logo`} /> : initials(event.organizationName, "Organization")}</span>{event.organizationName}</span>{eventUrl && <strong>View event <Icon name="chevron-right" size={15} /></strong>}</div>
		</>;
		return eventUrl
			? <a className="public-upcoming-event-card" href={eventUrl} key={`${event.organizationSlug}-${event.startsAt}-${event.title}`} rel="noopener noreferrer" target="_blank">{contents}</a>
			: <article className="public-upcoming-event-card" key={`${event.organizationSlug}-${event.startsAt}-${event.title}`}>{contents}</article>;
	})}</div>;
}

export function PublicOrganizationPreview({ organizations }: { organizations: PublicOrganizationSummary[] }) {
	return <div className="public-directory-grid public-home-organization-grid">{organizations.map((organization) => {
		const categories = parseOrganizationCategories(organization.category);
		return <Link className="public-directory-card" key={organization.slug} to={`/directory/${organization.slug}`}>
			<div className={`public-directory-card-cover${organization.hasProfilePhoto ? " public-directory-card-cover--photo" : ""}`}>{organization.hasProfilePhoto && <img alt="" loading="lazy" src={`/directory/${encodeURIComponent(organization.slug)}/media/photo`} />}</div>
			<div className="public-directory-card-body"><span className="public-directory-logo">{organization.hasLogo ? <img alt="" loading="lazy" src={`/directory/${encodeURIComponent(organization.slug)}/media/logo`} /> : initials(organization.name, "Organization")}</span><h3>{organization.name}</h3><p>{organization.summary || "An affirming organization in New Hampshire’s community ecosystem."}</p>{categories.length > 0 && <div className="public-directory-tags">{categories.slice(0, 3).map((category) => <span className={`organization-category-chip organization-category-tone--${organizationCategoryTone(category)}`} key={category} title={category}>{organizationCategoryLabel(category)}</span>)}</div>}</div>
			<footer><span>{organization.operatesStatewide === 1 ? "Statewide" : [organization.townCity, organization.region].filter(Boolean).join(" · ") || "New Hampshire"}</span><span>View profile <Icon name="chevron-right" size={16} /></span></footer>
		</Link>;
	})}</div>;
}
