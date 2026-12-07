import { useEffect, useRef, useState } from "react";
import { Form, Link, NavLink, Outlet, redirect, useLocation } from "react-router";
import type { ShouldRevalidateFunctionArgs } from "react-router";

import type { Route } from "./+types/dashboard-layout";
import { Icon, type IconName } from "~/components/icon";
import { IdentityAvatar } from "~/components/identity-avatar";
import { requireAuthenticatedUser } from "~/lib/auth.server";
import { resolveWorkspaceContext } from "~/lib/workspace-context.server";
import { mediaUrl } from "~/lib/media";
import { listManagedOrganizations } from "~/models/organizations.server";
import { countUnreadNotifications } from "~/models/notifications.server";
import { listMemberAffiliations } from "~/models/posts.server";
import { isOwnProfileComplete } from "~/models/profiles.server";

type NavigationItem = {
	label: string;
	to: string;
	icon: IconName;
};

const primaryNavigation: NavigationItem[] = [
	{ label: "Overview", to: "/home", icon: "dashboard" },
	{ label: "Events", to: "/events", icon: "calendar" },
	{ label: "Projects", to: "/projects", icon: "clipboard" },
	{ label: "Community Feed", to: "/updates", icon: "message" },
];

const communityNavigation: NavigationItem[] = [
	{ label: "Search", to: "/search", icon: "search" },
	{ label: "Organizations", to: "/organizations", icon: "building" },
	{ label: "Members", to: "/members", icon: "people" },
	{ label: "Notifications", to: "/notifications", icon: "bell" },
	{ label: "How to use this site", to: "/how-to-use", icon: "sparkles" },
];

const adminNavigation: NavigationItem[] = [
	{ label: "Admin overview", to: "/admin", icon: "dashboard" },
	{ label: "Event scraper", to: "/admin/scraper", icon: "sparkles" },
	{ label: "Homepage spotlights", to: "/admin/spotlights", icon: "sparkles" },
	{ label: "Organization admin", to: "/admin/organizations", icon: "building" },
	{ label: "Manage affiliations", to: "/admin/affiliations", icon: "people" },
	{ label: "Member access", to: "/admin/members", icon: "people" },
	{ label: "Invitations", to: "/admin/invitations", icon: "user" },
	{ label: "Audit log", to: "/admin/audit", icon: "activity" },
];

function NavigationGroup({
	label,
	items,
	onNavigate,
	unreadCount,
}: {
	label: string;
	items: NavigationItem[];
	onNavigate: () => void;
	unreadCount: number;
}) {
	return (
		<div className="nav-group">
			<p className="nav-label">{label}</p>
			{items.map((item) => (
				<NavLink
					className={({ isActive }) =>
						`nav-item${isActive ? " nav-item--active" : ""}`
					}
					end={item.to === "/home"}
					key={item.to}
					onClick={onNavigate}
					to={item.to}
				>
					<Icon name={item.icon} size={18} />
					<span>{item.label}</span>
					{item.label === "Notifications" && unreadCount > 0 && (
						<span className="nav-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
					)}
				</NavLink>
			))}
		</div>
	);
}

export async function loader({ request, context }: Route.LoaderArgs) {
	const user = await requireAuthenticatedUser(request, context.cloudflare.env);
	const [identity, profileComplete] = await Promise.all([
		context.cloudflare.env.DB.prepare("SELECT avatar_object_key AS avatarObjectKey FROM users WHERE id = ?1").bind(user.id).first<{ avatarObjectKey: string | null }>(),
		isOwnProfileComplete(context.cloudflare.env, user),
	]);
	if (!profileComplete && new URL(request.url).pathname !== "/profile") {
		throw redirect("/profile?onboarding=1");
	}
	if (!profileComplete) {
		return { user: { ...user, avatarObjectKey: identity?.avatarObjectKey ?? null }, managedOrganizations: [], affiliations: [], workspace: resolveWorkspaceContext(request, []), unreadCount: 0, profileComplete };
	}
	const [managedOrganizations, affiliations, unreadCount] = await Promise.all([
		listManagedOrganizations(context.cloudflare.env, user),
		listMemberAffiliations(context.cloudflare.env, user),
		countUnreadNotifications(context.cloudflare.env, user),
	]);
	return { user: { ...user, avatarObjectKey: identity?.avatarObjectKey ?? null }, managedOrganizations, affiliations, workspace: resolveWorkspaceContext(request, affiliations), unreadCount, profileComplete };
}

export function shouldRevalidate({ currentUrl, nextUrl, formMethod, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
	if (
		currentUrl.pathname === "/affiliations" &&
		nextUrl.pathname === "/affiliations" &&
		currentUrl.search !== nextUrl.search &&
		(!formMethod || formMethod.toUpperCase() === "GET")
	) return false;
	return defaultShouldRevalidate;
}

export default function DashboardLayout({ loaderData }: Route.ComponentProps) {
	const [menuOpen, setMenuOpen] = useState(false);
	const [createMenuOpen, setCreateMenuOpen] = useState(false);
	const createMenuRef = useRef<HTMLDivElement>(null);
	const searchInputRef = useRef<HTMLInputElement>(null);
	const { user } = loaderData;
	const workspace = loaderData.workspace;
	const workspaceLogo = mediaUrl(loaderData.affiliations.find((item) => item.id === workspace.affiliationId)?.logoObjectKey);
	const managedNavigation: NavigationItem[] = loaderData.managedOrganizations.map((organization) => ({
		label: organization.name,
		to: `/organizations/${organization.slug}/manage`,
		icon: "settings",
	}));
	const location = useLocation();
	const currentPage =
		[...primaryNavigation, ...communityNavigation, ...managedNavigation, ...adminNavigation].find(
			(item) => item.to === location.pathname,
		)?.label ?? "Overview";
	useEffect(() => {
		const focusSearch = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && event.key.toLocaleLowerCase() === "k" && searchInputRef.current?.offsetParent !== null) {
				event.preventDefault();
				searchInputRef.current?.focus();
			}
		};
		document.addEventListener("keydown", focusSearch);
		return () => document.removeEventListener("keydown", focusSearch);
	}, []);
	useEffect(() => {
		if (!createMenuOpen) return;
		const closeOnPointerDown = (event: PointerEvent) => {
			if (!createMenuRef.current?.contains(event.target as Node)) setCreateMenuOpen(false);
		};
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === "Escape") setCreateMenuOpen(false);
		};
		document.addEventListener("pointerdown", closeOnPointerDown);
		document.addEventListener("keydown", closeOnEscape);
		return () => {
			document.removeEventListener("pointerdown", closeOnPointerDown);
			document.removeEventListener("keydown", closeOnEscape);
		};
	}, [createMenuOpen]);
	if (!loaderData.profileComplete) {
		return <div className="onboarding-frame">
			<header className="onboarding-header">
				<span className="brand-lockup brand-lockup--dark"><img alt="" className="brand-logo" src="/brand/queerlective-round.png" /><span><strong>NH Connect</strong><small>Community Network</small></span></span>
				<Form action="/logout" method="post"><button className="button button--secondary button--compact" type="submit">Sign out</button></Form>
			</header>
			<main className="onboarding-main" id="main-content"><Outlet /></main>
		</div>;
	}

	return (
		<div className="app-frame" data-workspace-tone={workspace.tone}>
			<a className="skip-link" href="#main-content">
				Skip to content
			</a>
			{menuOpen && (
				<button
					aria-label="Close navigation"
					className="sidebar-scrim"
					onClick={() => setMenuOpen(false)}
					type="button"
				/>
			)}
			<aside className={`sidebar${menuOpen ? " sidebar--open" : ""}`}>
				<div className="sidebar-header">
					<Link className="brand-lockup" to="/home" onClick={() => setMenuOpen(false)}>
						<img alt="" className="brand-logo" src="/brand/queerlective-round.png" />
						<span>
							<strong>NH Connect</strong>
							<small>{workspace.kind === "general" ? "General workspace" : workspace.name}</small>
						</span>
					</Link>
					<button
						aria-label="Close navigation"
						className="icon-button sidebar-close"
						onClick={() => setMenuOpen(false)}
						type="button"
					>
						<Icon name="x" />
					</button>
				</div>

				<nav aria-label="Main navigation" className="sidebar-navigation">
					<NavigationGroup
						items={primaryNavigation}
						label="Workspace"
						onNavigate={() => setMenuOpen(false)}
						unreadCount={loaderData.unreadCount}
					/>
					{managedNavigation.length > 0 && (
						<NavigationGroup
							items={managedNavigation}
							label="Manage organizations"
							onNavigate={() => setMenuOpen(false)}
							unreadCount={loaderData.unreadCount}
						/>
					)}
					<NavigationGroup
						items={communityNavigation}
						label="Community"
						onNavigate={() => setMenuOpen(false)}
						unreadCount={loaderData.unreadCount}
					/>
					{user.siteRole === "site_admin" && (
						<NavigationGroup
							items={adminNavigation}
							label="Administration"
							onNavigate={() => setMenuOpen(false)}
							unreadCount={loaderData.unreadCount}
						/>
					)}
				</nav>

				<div className="sidebar-callout">
					<span className="callout-icon">
						<Icon name="sparkles" size={17} />
					</span>
					<div>
						<strong>{workspace.name}</strong>
						<p>{workspace.kind === "general" ? "Shared with every member" : "Affiliation-specific space"}</p>
					</div>
				</div>

				<div className="sidebar-account">
					<NavLink className="profile-card" to="/profile" onClick={() => setMenuOpen(false)}>
						<IdentityAvatar className="avatar" name={user.name || user.email} objectKey={user.avatarObjectKey} />
						<span className="profile-copy">
							<strong>{user.name || user.email}</strong>
							<small>{user.siteRole === "site_admin" ? "Site administrator" : "Member"}</small>
						</span>
						<Icon name="chevron-right" size={16} />
					</NavLink>
					<Form action="/logout" method="post">
						<button className="sidebar-signout" type="submit">Sign out</button>
					</Form>
				</div>
			</aside>

			<div className="app-content">
				<header className="topbar">
					<div className="topbar-start">
						<button
							aria-label="Open navigation"
							className="icon-button menu-button"
							onClick={() => setMenuOpen(true)}
							type="button"
						>
							<Icon name="menu" />
						</button>
						<p className="mobile-page-title">{currentPage}</p>
						<Form action="/workspace-context" className="workspace-context-switcher" method="post">
							{workspaceLogo && <img className="workspace-affiliation-logo" src={workspaceLogo} alt="" />}
							<input name="returnTo" type="hidden" value={`${location.pathname}${location.search}`} />
							<label htmlFor="workspace-context-select"><span>Current workspace</span>
								<select aria-label="Current workspace" id="workspace-context-select" name="workspace" onChange={(event) => event.currentTarget.form?.requestSubmit()} value={workspace.kind === "affiliation" ? workspace.affiliationId : "general"}>
									<option value="general">General workspace · all members</option>
									{loaderData.affiliations.map((affiliation) => <option key={affiliation.id} value={affiliation.id}>{affiliation.name} · affiliation</option>)}
								</select>
							</label>
							<button className="sr-only" type="submit">Switch workspace</button>
						</Form>
					</div>
					<Form action="/search" className="search-box" method="get" role="search">
						<label className="sr-only" htmlFor="topbar-search">Search the workspace</label>
						<button aria-label="Search" className="search-box-submit" type="submit"><Icon name="search" size={18} /></button>
						<input defaultValue={location.pathname === "/search" ? new URLSearchParams(location.search).get("q") ?? "" : ""} id="topbar-search" key={`${location.pathname}:${location.search}`} maxLength={100} name="q" placeholder="Search people, organizations, posts…" ref={searchInputRef} type="search" />
						<kbd>⌘ K</kbd>
					</Form>
					<div className="topbar-actions">
						<Link aria-label="Notifications" className="icon-button notification-button" to="/notifications">
							<Icon name="bell" />
							{loaderData.unreadCount > 0 && <span />}
						</Link>
						<div className="create-menu" ref={createMenuRef}>
							<button aria-expanded={createMenuOpen} aria-haspopup="menu" className="button button--primary button--compact create-menu-trigger" onClick={() => setCreateMenuOpen((open) => !open)} type="button">
								<Icon name="plus" size={17} />
								<span>Create</span>
							</button>
							{createMenuOpen && <div aria-label="Create new content" className="create-menu-popover" role="menu">
								<p>Create something</p>
								<Link onClick={() => setCreateMenuOpen(false)} role="menuitem" to="/posts/new?section=updates"><span className="create-menu-icon create-menu-icon--update"><Icon name="message" size={18} /></span><span><strong>Community update</strong><small>Share news, a question, or a win</small></span></Link>
								<Link onClick={() => setCreateMenuOpen(false)} role="menuitem" to="/posts/new?section=projects"><span className="create-menu-icon create-menu-icon--project"><Icon name="clipboard" size={18} /></span><span><strong>Project</strong><small>Coordinate a focused piece of work</small></span></Link>
								<Link onClick={() => setCreateMenuOpen(false)} role="menuitem" to="/posts/new?section=events"><span className="create-menu-icon create-menu-icon--event"><Icon name="calendar" size={18} /></span><span><strong>Event</strong><small>Add an event for moderation</small></span></Link>
							</div>}
						</div>
					</div>
				</header>

				<main id="main-content" className="main-content">
					<Outlet />
				</main>
			</div>
		</div>
	);
}
