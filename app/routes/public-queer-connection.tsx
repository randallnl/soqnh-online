import { Link } from "react-router";

import type { Route } from "./+types/public-queer-connection";
import { Icon, type IconName } from "~/components/icon";
import { publicPageMeta } from "~/lib/public-meta";
import { publicGathering } from "~/lib/gatherings";
import { gatheringTagline } from "~/lib/queer-connection";
import { queerConnection } from "~/models/queer-connection.server";
import styles from "./queer-connection.css?url";

export const links: Route.LinksFunction = () => [
	{ rel: "stylesheet", href: styles },
	{ rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Anton&family=Patrick+Hand&display=swap" },
];

const hero = {
	imageUrl: "/images/queer-connection-hero.webp",
	imageAlt: "A performer wearing a rainbow flag and holding a microphone reaches out to a crowd at an outdoor festival.",
	width: 1500,
	height: 999,
};

export function meta() {
	return publicPageMeta({
		path: "/queer-connection",
		title: "NH Queer Connection · NH Connect",
		description: "Join Queerlective for a free monthly virtual gathering. Meet people across New Hampshire, discover local artists and find ways to get involved. Allies welcome!",
		hero,
	});
}

export function headers() {
	return { "Cache-Control": "no-store" };
}

export function loader() {
	return publicGathering(queerConnection);
}

const segments: { title: string; icon: IconName; description: string; calendar?: boolean }[] = [
	{
		title: "Artist Spotlight", icon: "sparkles",
		description: "Get to know a New Hampshire creative and experience some of their work. We might listen to a musician, watch a short film, or hear from an artist about their latest project.",
	},
	{
		title: "Community Spotlight", icon: "heart",
		description: "Meet a local organization or grassroots group, learn what they’re working on, and leave with something you can actually do to support your community.",
	},
	{
		title: "What’s Happening in NH?", icon: "calendar", calendar: true,
		description: "Upcoming events, art shows, community gatherings, volunteer opportunities, and things happening around the state that you might otherwise miss.",
	},
	{
		title: "Let’s Meet Each Other", icon: "message",
		description: "We’ll break into smaller groups based on shared interests, topics, or regions so you have a chance to actually talk to people.",
	},
	{
		title: "The Raffle!", icon: "bell",
		description: "Yes, we’re doing a raffle. Who doesn’t love the possibility of winning a basket of goodies?",
	},
];

// React Router handles hash scrolling. Move keyboard focus along with it.
function focusSection(event: React.MouseEvent<HTMLAnchorElement>) {
	if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	document.getElementById(event.currentTarget.hash.slice(1))?.focus({ preventScroll: true });
}

function Registration({ url, back = false }: { url: string | null; back?: boolean }) {
	return url
		? <a className="qc-button" href={url}>Register for our next gathering <span aria-hidden="true">↗</span></a>
		: <Link className="qc-button" to="#next-gathering" onClick={focusSection}>Next gathering &amp; registration <span aria-hidden="true">{back ? "↑" : "↓"}</span></Link>;
}

function FormLink({ url, label }: { url: string | null; label: string }) {
	return url
		? <a className="qc-button" href={url}>{label} <span aria-hidden="true">↗</span></a>
		: <p className="qc-pending">{label} coming soon.</p>;
}

export default function QueerConnection({ loaderData }: Route.ComponentProps) {
	const { name, next, registrationUrl, surveyUrl, feedback, artistFormUrl, communityFormUrl } = loaderData;

	return <div className="qc">
		<section className="qc-hero">
			<div className="qc-wrap">
				<div>
					<h1 aria-label={name}>
						<svg viewBox="0 0 540 450" aria-hidden="true">
							{["NH", "QUEER", "CONNECTION"].map((word, i) => (
								<g key={word} transform={`translate(270 ${87 + i * 136}) rotate(${[-1, 1, -3][i]})`}>
									<rect x="-242" y="-73" width="484" height="146" fill={["#ff791f", "#00516e", "#e565e7"][i]} />
									<text y="49" textAnchor="middle" textLength={[110, 265, 452][i]} lengthAdjust="spacingAndGlyphs" fill={["#ffe256", "#99f06b", "#e6ffdc"][i]}>{word}</text>
								</g>
							))}
							<path fill="#ffe256" d="M26 115q0 32 26 32-26 0-26 32 0-32-26-32 26 0 26-32M510 231q0 32 26 32-26 0-26 32 0-32-26-32 26 0 26-32"/>
						</svg>
					</h1>
					<p className="qc-tagline">{gatheringTagline}</p>
				</div>
				<div>
					<div className="qc-host">
						<img className="qc-portrait" src="/images/randall-nielsen.jpg" alt="Randall Nielsen" />
						<p>Hosted by<br /><strong>Randall of Queerlective</strong></p>
					</div>
					<p>Hi, I’m Randall! I’d love for you to come hang out with us on Zoom. We’ll meet a local artist, hear what’s happening around New Hampshire and spend some time getting to know each other. And yes, there’s a raffle!</p>
					{next && <time dateTime={next.startsAt}>{next.date} · {next.time}</time>}
					<div className="qc-actions">
						<Registration url={registrationUrl} />
						<Link className="qc-text-link" to="#community-input" onClick={focusSection}>{surveyUrl ? "Share your ideas" : "What we heard"}</Link>
					</div>
					<p className="qc-facts">Free to attend <b aria-hidden="true">✦</b> 60 minutes <b aria-hidden="true">✦</b> Allies welcome</p>
				</div>
			</div>
		</section>

		<section className="qc-next" id="next-gathering" tabIndex={-1} aria-labelledby="qc-next-title">
			<div className="qc-wrap">
				<div className="qc-date">
					<Icon name="calendar" size={58} />
					<div>
						<h2 className="qc-label" id="qc-next-title">Our next gathering</h2>
						{next
							? <time dateTime={next.startsAt}>{next.date} · {next.time}</time>
							: <p>Date and time coming soon.</p>}
						<p>On Zoom · Second Monday of each month</p>
						{next?.artist && <p>Featured artist · {next.artist}</p>}
						{next?.organization && <p>Featured organization · {next.organization}</p>}
					</div>
				</div>
				<div>
					{registrationUrl ? <Registration url={registrationUrl} /> : <h3>Registration coming soon</h3>}
					<p>Sign up once and we’ll send you an invitation to each month’s gathering.</p>
				</div>
			</div>
		</section>

		<section className="qc-wrap qc-split qc-why">
			<figure>
				<img loading="lazy" src="/images/manchester-parade-quilt-hero.jpg" alt="Queerlective community members carrying a parade quilt through Manchester" />
				<figcaption>Photo by Steven Hamilton</figcaption>
			</figure>
			<div className="qc-copy">
				<h2>There’s a lot to love about New Hampshire.</h2>
				<p><strong>But sometimes it takes knowing the right people to find out about it.</strong></p>
				<p>There are artists making incredible work, small community groups doing big things, and people who would love to have someone to go to a local event with. Unfortunately, the way our society is structured can make it really easy to become isolated from our communities.</p>
				<p>We want to help change that.</p>
				<p>NH Queer Connection is an opportunity to spend an hour each month getting to know the people who call New Hampshire home.</p>
				<p>Maybe you’ll discover a locally produced queer film series, find someone to explore a museum with, or get connected to a group doing work you care about.</p>
				<p>Our goal is to make sure you make connections! What you do with those connections is up to you, although we’re hoping we can help with that part too.</p>
			</div>
		</section>

		<section className="qc-show">
			<div className="qc-wrap">
				<h2>What happens at a gathering?</h2>
				<div className="qc-segments">
					{segments.map(({ title, icon, description, calendar }) => <div key={title}>
						<Icon name={icon} size={32} />
						<h3>{title}</h3>
						<p>{description}</p>
						{calendar && <Link className="qc-text-link" to="/calendar">Browse the calendar</Link>}
					</div>)}
				</div>
			</div>
		</section>

		<section className="qc-wrap qc-split qc-invite">
			<div>
				<h2>Do I have to be queer to join?</h2>
				<p className="qc-intro">Nope! Allies are absolutely welcome.</p>
			</div>
			<div className="qc-copy">
				<p>Most of our programming will be through a queer lens, and when we talk about queer community, we do so with an intersectional understanding of identity. Our experiences with gender and sexuality are intertwined with race, disability, class, culture, and other parts of who we are.</p>
				<p>We want queer and trans people of color to have a meaningful role in shaping what we do and whose work we highlight.</p>
				<p>These gatherings are primarily designed for everyday community members. You don’t need to be an organizer or have any previous experience with advocacy to participate.</p>
				<p>If you’re already involved with a community organization, we hope this will also be a useful way to hear what’s happening outside your usual circles and get to know people doing work in other parts of the state.</p>
			</div>
		</section>

		<section className="qc-input" id="community-input" tabIndex={-1} aria-labelledby="qc-input-title">
			<div className="qc-wrap qc-split">
				<div className="qc-copy">
					<h2 id="qc-input-title">What would you like to see from this space?</h2>
					<p>We’re treating our first three monthly gatherings, from January through March 2027, as a pilot. We’ll try some things, see what works, and probably discover a few things we hadn’t thought of.</p>
					<p>We’d love to know what you’re looking for, even if you haven’t attended a gathering yet.</p>
					<p>We’ll also be sharing what we learn from your feedback and how we’re using it to make decisions about future gatherings.</p>
					{surveyUrl
						? <div>
							<a className="qc-button" href={surveyUrl}>Take our community input survey <span aria-hidden="true">↗</span></a>
							<p className="qc-survey-detail">It takes about 2–3 minutes. Email is optional.</p>
						</div>
						: <p className="qc-pending">Our 2–3 minute community input survey is coming soon.</p>}
					{feedback.summary && <div><h3>What we’re learning</h3><p>{feedback.summary}</p></div>}
				</div>
				<div>
					<p>We asked this question during our introductory gathering in December. Here’s some of what we heard.</p>
					<div className="qc-notes">{feedback.quotes.map((quote) => <blockquote key={quote}>“{quote.replaceAll("/", "/\u200b")}”</blockquote>)}</div>
					<small>{feedback.attribution}</small>
				</div>
			</div>
		</section>

		<div className="qc-wrap qc-split qc-story">
			<section className="qc-copy">
				<h2>A little bit of our story</h2>
				<p>One of our first steps toward building a more connected New Hampshire was the development and release of State of Queer, Queerlective’s printed guide to LGBTQIA+ community life across the state.</p>
				<p>We learned a lot about the people, organizations, and resources that exist here. We also realized how much more we could do to help people actually connect with them.</p>
				<p>That’s why we’re developing <Link className="qc-text-link" to="/">NH Connect</Link>, our online community hub, and launching NH Queer Connection as a regular opportunity for people to meet one another.</p>
				<p>NH Queer Connection also builds on the work of the NH Queer Consortium. We’re especially grateful to Bethany Murabito for spearheading that effort and creating a space for people across New Hampshire to come together.</p>
				<p>Queerlective is leading this next chapter with administrative support from our friends at NH Outright.</p>
			</section>
			<section className="qc-copy">
				<h2>Wouldn’t it be cool if we went on field trips?</h2>
				<p><strong>We think so!</strong></p>
				<p>As we build relationships through these monthly gatherings, we’d love to find ways to support more in-person connections. Imagine getting a group together to visit a museum, attend a performance, explore another part of New Hampshire, or work on a community project.</p>
				<p>We’d also love to see other gatherings develop around shared identities and experiences, and create more opportunities for community organizers to work together across regions.</p>
				<p>There’s a lot we’d like to do. For now, we’re starting by getting to know each other.</p>
			</section>
		</div>

		<div className="qc-wrap qc-split qc-spots">
			<section className="qc-copy">
				<h2>Are you making something cool?</h2>
				<p>We’re looking for local artists, musicians, filmmakers, performers, and other creatives who would like to share their work with people across New Hampshire.</p>
				<FormLink url={artistFormUrl} label="Artist spotlight interest form" />
			</section>
			<section className="qc-copy">
				<h2>Doing something for your community?</h2>
				<p>We’d love to feature organizations and grassroots groups that have tangible opportunities for community members to get involved.</p>
				<FormLink url={communityFormUrl} label="Community spotlight interest form" />
			</section>
		</div>

		<section className="qc-close">
			<div className="qc-wrap qc-copy">
				<h2>Come hang out with us!</h2>
				<p>You never know who you might meet or what you might discover about New Hampshire.</p>
				<Registration url={registrationUrl} back />
				<p>Led by Queerlective, with administrative support from NH Outright.</p>
			</div>
		</section>
	</div>;
}
