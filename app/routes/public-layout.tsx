import { useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";

import { Icon } from "~/components/icon";

import { dashboardRegions, regionPath } from "~/lib/regions";

export default function PublicLayout() {
	const [menuOpen, setMenuOpen] = useState(false);
	const location = useLocation();
	const homeActive = location.pathname === "/";
	const directoryActive = location.pathname === "/directory" || location.pathname.startsWith("/directory/");
	const calendarActive = location.pathname === "/calendar";
	return <div className="public-site">
		<a className="skip-link" href="#public-main">Skip to main content</a>

		<header className={`public-header${menuOpen ? " public-header--open" : ""}`}>
			<Link aria-label="NH Connect home" className="public-brand" onClick={() => setMenuOpen(false)} to="/">
				<img alt="" src="/brand/nh-connect.png" />
				<span><strong>NH Connect</strong><small>By Queerlective</small></span>
			</Link>
			<button aria-expanded={menuOpen} aria-label={menuOpen ? "Close public navigation" : "Open public navigation"} className="public-menu-button" onClick={() => setMenuOpen((open) => !open)} type="button">
				<Icon name={menuOpen ? "x" : "menu"} size={22} />
			</button>
			<nav aria-label="Public navigation" className="public-primary-nav">
				<Link aria-current={homeActive ? "page" : undefined} className={homeActive ? "public-nav-active" : undefined} onClick={() => setMenuOpen(false)} to="/">Home</Link>
				<NavLink className={({ isActive }) => isActive ? "public-nav-active" : undefined} onClick={() => setMenuOpen(false)} to="/about">About</NavLink>
				<details className="public-region-menu" key={location.pathname + String(menuOpen)}>
					<summary>Regions</summary>
					<div>{dashboardRegions.map((region) => <Link key={region} to={regionPath(region)} aria-current={location.pathname === regionPath(region) ? "page" : undefined} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setMenuOpen(false); }}>{region}</Link>)}</div>
				</details>
				<Link aria-current={calendarActive ? "page" : undefined} className={calendarActive ? "public-nav-active" : undefined} onClick={() => setMenuOpen(false)} to="/calendar">Community Calendar</Link>
				<Link aria-current={directoryActive ? "page" : undefined} className={directoryActive ? "public-nav-active" : undefined} onClick={() => setMenuOpen(false)} to="/directory">Directory</Link>
				<NavLink className={({ isActive }) => isActive ? "public-nav-active" : undefined} onClick={() => setMenuOpen(false)} to="/queer-connection">NH Queer Connection</NavLink>
				<Link className="button button--primary button--compact" onClick={() => setMenuOpen(false)} to="/login?returnTo=/home">Member sign in</Link>
			</nav>
		</header>
		<main id="public-main"><Outlet /></main>
		<footer className="public-footer">
			<div><strong>NH Connect</strong><p>A public guide to affirming organizations, businesses, and community events across New Hampshire.</p></div>
			<div><span>Built and stewarded by Queerlective</span><Link to="/login?returnTo=/home">Member workspace</Link></div>
		</footer>
	</div>;
}
