import type { Route } from "./+types/home";
import { Link } from "react-router";

import { Icon, type IconName } from "~/components/icon";
import { OrganizationIdentity } from "~/components/identity-avatar";
import { requireAuthenticatedUser } from "~/lib/auth.server";
import {
	routeSectionForDatabase,
	sectionDefinitions,
} from "~/lib/content";
import { mediaUrl } from "~/lib/media";
import { resolveWorkspaceContext } from "~/lib/workspace-context.server";
import { getDashboardData } from "~/models/dashboard.server";
import { canModerateEvents } from "~/models/events.server";
import { listMemberAffiliations } from "~/models/posts.server";

export function meta(_args: Route.MetaArgs) {
	return [
		{ title: "Overview · NH Connect" },
		{
			name: "description",
			content: "Community activity, events, projects, and ecosystem health.",
		},
	];
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await requireAuthenticatedUser(request, context.cloudflare.env);
	const affiliations = await listMemberAffiliations(context.cloudflare.env, user);
	const workspace = resolveWorkspaceContext(request, affiliations);
	const [dashboard, eventModerator] = await Promise.all([
		getDashboardData(context.cloudflare.env, user, { workspaceAffiliationId: workspace.affiliationId }),
		canModerateEvents(context.cloudflare.env, user),
	]);
	return { user, dashboard, workspace, eventModerator, generatedAt: new Date().toISOString() };
}

const services: Array<{
	label: string;
	status: string;
	icon: IconName;
}> = [
	{ label: "D1 database", status: "Connected", icon: "activity" },
	{ label: "R2 assets", status: "Configured", icon: "clipboard" },
	{ label: "Email sending", status: "Configured", icon: "message" },
];

const feedColors = {
	legislation: "plum",
	event: "gold",
	project: "green",
	update: "blue",
} as const;

function parseStoredTimestamp(value: string) {
	return new Date(
		/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
			? `${value.replace(" ", "T")}Z`
			: value,
	);
}

function formatDashboardDate(value: string) {
	return new Intl.DateTimeFormat("en-US", {
		weekday: "long",
		month: "long",
		day: "numeric",
		timeZone: "America/New_York",
	}).format(new Date(value));
}

function formatPostDate(value: string) {
	return new Intl.DateTimeFormat("en-US", {
		month: "short",
		day: "numeric",
		timeZone: "America/New_York",
	}).format(parseStoredTimestamp(value));
}

function formatRelativeTime(value: string, relativeTo: string) {
	const elapsedMinutes = Math.max(
		0,
		Math.floor(
			(new Date(relativeTo).getTime() - parseStoredTimestamp(value).getTime()) /
				60_000,
		),
	);
	if (elapsedMinutes < 1) return "now";
	if (elapsedMinutes < 60) return `${elapsedMinutes}m`;
	const hours = Math.floor(elapsedMinutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	return days < 7 ? `${days}d` : formatPostDate(value);
}

function getEventDateParts(value: string) {
	const local = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
	const date = local
		? new Date(
				Date.UTC(
					Number(local[1]),
					Number(local[2]) - 1,
					Number(local[3]),
					Number(local[4]),
					Number(local[5]),
				),
			)
		: new Date(value);
	const timeZone = local ? "UTC" : "America/New_York";
	return {
		month: new Intl.DateTimeFormat("en-US", {
			month: "short",
			timeZone,
		}).format(date).toUpperCase(),
		day: new Intl.DateTimeFormat("en-US", {
			day: "numeric",
			timeZone,
		}).format(date),
		time: new Intl.DateTimeFormat("en-US", {
			hour: "numeric",
			minute: "2-digit",
			timeZone,
		}).format(date),
	};
}

function excerpt(value: string) {
	const normalized = value.replace(/\s+/g, " ").trim();
	return normalized.length > 150
		? `${normalized.slice(0, 147).trimEnd()}…`
		: normalized;
}

function initials(name: string | null) {
	return (name || "Member")
		.split(/\s+/)
		.slice(0, 2)
		.map((part) => part[0])
		.join("")
		.toUpperCase();
}

export default function Home({ loaderData }: Route.ComponentProps) {
	const { dashboard } = loaderData;
	const attentionTotal = dashboard.attentionItems.reduce((total, item) => total + (item.count ?? 1), 0);
	const networkStats: Array<{
		label: string;
		value: number;
		icon: IconName;
		color: string;
		to: string;
	}> = [
		{
			label: "Active members",
			value: dashboard.counts.activeMembers,
			icon: "people",
			color: "green",
			to: "/members",
		},
		{
			label: "Organizations",
			value: dashboard.counts.organizations,
			icon: "building",
			color: "blue",
			to: "/organizations",
		},
	];

	return (
		<div className="dashboard-page">
			<section className="page-heading dashboard-heading">
				<div>
					<div className="heading-kicker">
						<p className="eyebrow">{formatDashboardDate(loaderData.generatedAt)}</p>
						<span className="data-mode data-mode--live">
							<span />
							Live network data
						</span>
					</div>
					<h1>Welcome back, {loaderData.user.name?.split(/\s+/)[0] || "friend"}.</h1>
					<p>{loaderData.workspace.kind === "general" ? "Content shared with everyone in the General workspace." : `Content shared specifically with ${loaderData.workspace.name}.`}</p>
					<span className="workspace-view-pill"><Icon name={loaderData.workspace.kind === "general" ? "dashboard" : "people"} size={14} />{loaderData.workspace.name}</span>
				</div>
				<Link className="button button--secondary heading-action" to="/events">
					<Icon name="calendar" size={17} />
					View calendar
				</Link>
			</section>

			<div className="dashboard-columns">
				<div className="dashboard-primary">
					<section className="panel feed-panel">
						<div className="panel-heading">
							<div>
								<p className="eyebrow">Community pulse</p>
								<h2>Latest in {loaderData.workspace.name}</h2>
							</div>
							<Link to="/updates">See Community Feed</Link>
						</div>
						{dashboard.pulse.length === 0 ? (
							<div className="empty-state empty-state--compact dashboard-empty-state">
								<Icon name="message" size={25} />
								<strong>No published activity yet</strong>
								<p>Posts, comments, and support reactions shared in this workspace will appear here.</p>
							</div>
						) : (
							<div className="feed-list">
								{dashboard.pulse.map((post) => {
									const routeSection = routeSectionForDatabase(post.section);
									const section = sectionDefinitions[routeSection];
									const thumbnailUrl = mediaUrl(post.thumbnailObjectKey) ?? post.thumbnailUrl;
									const to = `/posts/${post.id}${post.kind === "comment" ? "#comment-" + post.itemId : ""}`;
									const actor = post.actorName || "A member";
									const label = post.kind === "comment" ? `${actor} commented on` : post.kind === "support" ? `${actor} supported` : `New ${post.section === "update" ? "community update" : post.section}`;
									return (
										<article className="feed-item" key={`${post.kind}:${post.itemId}`}>
											<span className={`feed-icon feed-icon--${feedColors[post.section]}`}>
												<Icon name={post.kind === "support" ? "heart" : post.kind === "comment" ? "message" : section.icon} size={20} />
											</span>
											<div>
												<p className="feed-type">{label}</p>
												<h3><Link to={to}>{post.title}</Link></h3>
												{post.preview && <p>{excerpt(post.preview)}</p>}
												<div className="dashboard-attribution">
													{post.organizationName && post.organizationSlug && <Link aria-label={`View ${post.organizationName}`} className="dashboard-organization-logo" to={`/organizations/${post.organizationSlug}`}><OrganizationIdentity logoObjectKey={post.organizationLogoObjectKey} name={post.organizationName} /></Link>}
													<small>
														{post.kind === "post"
															? <>Posted by {post.actorName || "a member"}{post.organizationName && <> for {post.organizationName}</>}</>
															: post.organizationName || section.title}
														{" · "}{formatRelativeTime(post.createdAt, loaderData.generatedAt)}
													</small>
												</div>
											</div>
											{thumbnailUrl && (
												<Link aria-label={`Open ${post.title}`} className="feed-thumbnail" to={to}>
													<img alt="" loading="lazy" referrerPolicy={post.thumbnailObjectKey ? undefined : "no-referrer"} src={thumbnailUrl} />
												</Link>
											)}
											<Link aria-label={`Open ${post.title}`} className="icon-button subtle-button" to={to}>
												<Icon name="chevron-right" size={18} />
											</Link>
										</article>
									);
								})}
							</div>
						)}
					</section>

					<section className="panel action-center-panel">
						<div className="panel-heading">
							<div><p className="eyebrow">Your action center</p><h2>What needs your attention</h2></div>
							{attentionTotal > 0 && <span aria-label={`${attentionTotal} items need attention`} className="action-center-total">{attentionTotal}</span>}
						</div>
						{dashboard.attentionItems.length === 0 ? <div className="action-center-clear"><span><Icon name="sparkles" size={20} /></span><div><strong>You’re all caught up</strong><p>No pending actions need your attention right now.</p></div></div> : <div className="action-center-grid">{dashboard.attentionItems.map((item) => <Link className={`action-center-item action-center-item--${item.tone}`} key={item.id} to={item.to}><span className="action-center-icon"><Icon name={item.id === "notifications" ? "bell" : item.id === "profile" ? "user" : item.id === "event-review" ? "calendar" : item.id.includes("review") ? "clipboard" : item.id === "organization" ? "building" : "activity"} size={19} /></span><div><strong>{item.title}</strong><p>{item.detail}</p></div>{item.count !== null && <b>{item.count}</b>}<Icon className="action-center-arrow" name="chevron-right" size={17} /></Link>)}</div>}
					</section>

					{loaderData.user.siteRole === "site_admin" && (
						<section className="panel service-panel">
							<div className="panel-heading">
								<div>
									<p className="eyebrow">Foundation status</p>
									<h2>Cloudflare services</h2>
								</div>
								<a href="/health">Open health check</a>
							</div>
							<div className="service-grid">
								{services.map((service) => (
									<div className="service-item" key={service.label}>
										<span><Icon name={service.icon} size={18} /></span>
										<div><strong>{service.label}</strong><small>{service.status}</small></div>
										<i aria-label="Ready" />
									</div>
								))}
							</div>
						</section>
					)}
				</div>

				<aside className="dashboard-secondary">
					<section className="panel compact-panel">
						<div className="panel-heading">
							<h2>Upcoming events</h2>
							<Link to="/events">View all</Link>
						</div>
						{dashboard.upcomingEvents.length === 0 ? (
							<div className="empty-state empty-state--compact dashboard-empty-state">
								<Icon name="calendar" size={24} />
								<strong>No upcoming events</strong>
							</div>
						) : (
							<div className="event-list">
								{dashboard.upcomingEvents.map((event) => {
									const date = getEventDateParts(event.startsAt);
									const thumbnailUrl = mediaUrl(event.thumbnailObjectKey) ?? event.thumbnailUrl;
									return (
										<article className="event-row" key={event.postId}>
											<time dateTime={event.startsAt}>
												<span>{date.month}</span>
												<strong>{date.day}</strong>
											</time>
											<div>
												<h3><Link to={`/posts/${event.postId}`}>{event.title}</Link></h3>
												<p>{date.time}{event.locationName ? ` · ${event.locationName}` : ""}</p>
												{event.organizationName && event.organizationSlug && <Link className="dashboard-event-host" to={`/organizations/${event.organizationSlug}`}><span className="dashboard-organization-logo"><OrganizationIdentity logoObjectKey={event.organizationLogoObjectKey} name={event.organizationName} /></span><span>{event.organizationName}</span></Link>}
											</div>
											{thumbnailUrl && <Link aria-label={`Open ${event.title}`} className="event-row-thumbnail" to={`/posts/${event.postId}`}><img alt="" loading="lazy" referrerPolicy={event.thumbnailObjectKey ? undefined : "no-referrer"} src={thumbnailUrl} /></Link>}
										</article>
									);
								})}
							</div>
						)}
					</section>

					<section className="panel compact-panel">
						<div className="panel-heading">
							<h2>Responses to you</h2>
							<Link to="/notifications">See all</Link>
						</div>
						{dashboard.recentActivity.length === 0 ? (
							<div className="empty-state empty-state--compact dashboard-empty-state">
								<Icon name="activity" size={24} />
								<strong>No new responses</strong>
								<p>Replies and comments on your posts will appear here.</p>
							</div>
						) : (
							<div className="activity-list">
								{dashboard.recentActivity.map((item, index) => {
									const thumbnailUrl = mediaUrl(item.thumbnailObjectKey) ?? item.thumbnailUrl;
									return <article className="activity-row" key={item.commentId}>
										{thumbnailUrl ? <Link aria-label={`Open ${item.postTitle}`} className="activity-thumbnail" to={`/posts/${item.postId}#comment-${item.commentId}`}><img alt="" loading="lazy" referrerPolicy={item.thumbnailObjectKey ? undefined : "no-referrer"} src={thumbnailUrl} /></Link> : <span className={`mini-avatar mini-avatar--${["violet", "blue", "rose"][index % 3]}`}>{initials(item.authorName)}</span>}
										<p><strong>{item.authorName || "Member"}</strong> commented on <Link to={`/posts/${item.postId}#comment-${item.commentId}`}>{item.postTitle}</Link></p>
										<time dateTime={item.createdAt}>{formatRelativeTime(item.createdAt, loaderData.generatedAt)}</time>
									</article>;
								})}
							</div>
						)}
					</section>

					<section aria-label="Network snapshot" className="panel compact-panel network-snapshot-panel">
						<div className="panel-heading">
							<div><p className="eyebrow">At a glance</p><h2>Network snapshot</h2></div>
						</div>
						<div className="network-snapshot-grid">
							{networkStats.map((stat) => (
								<Link className="network-snapshot-item" key={stat.label} to={stat.to}>
									<span className={`stat-icon stat-icon--${stat.color}`}><Icon name={stat.icon} size={17} /></span>
									<span><strong>{stat.value}</strong><small>{stat.label}</small></span>
									<Icon name="chevron-right" size={15} />
								</Link>
							))}
						</div>
					</section>
				</aside>
			</div>
		</div>
	);
}
