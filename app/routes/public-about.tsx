import { Link } from "react-router";
import { publicPageMeta } from "~/lib/public-meta";

const hero = {
	imageUrl: "/images/manchester-parade-quilt-hero.jpg",
	imageAlt: "Neighbors carrying a rainbow quilt through downtown Manchester.",
};

export function meta() {
	return publicPageMeta({
		path: "/about",
		title: "About NH Connect · From State of Queer to NH Connect",
		description: "How Queerlective’s printed State of Queer guide grew into NH Connect, and how we plan to use both to help people find community in New Hampshire.",
		hero,
	});
}

export default function PublicAbout() {
	return <article className="connect-about">
		<header>
			<div className="spotlight-poster-copy">
				<p className="eyebrow">About NH Connect</p>
				<h1>It started with a book.</h1>
				<p>We put together <em>State of Queer</em> to help people find LGBTQIA+ affirming places and organizations across New Hampshire. More than 150 organizations went into the directory.</p>
				<p>But what happens if an organization moves two weeks after we go to print?</p>
			</div>
			<figure className="spotlight-poster-photo">
				<div><img src={hero.imageUrl} alt={hero.imageAlt} /></div>
				<figcaption>Photo by Steven Hamilton</figcaption>
			</figure>
		</header>
		<div className="connect-roadmap">
			<section>
				<h2>Between editions</h2>
				<div>
					<p>That’s where NH Connect comes in. We’re Queerlective, and we built this site so you can look up a group you read about in the guide and find out what they’re doing this weekend.</p>
					<p>Try the <Link to="/directory">directory</Link> to find an organization near you, or browse the <Link to="/calendar">Community Calendar</Link> by region. You don’t need an account for either one.</p>
				</div>
			</section>
			<section id="workspace">
				<h2>For organizations</h2>
				<div>
					<p>Say you’re planning a workshop and need a space to host it. In the NH Connect workspace, you can ask around in the Community Feed. Once you’ve found a partner, you can start a project together and keep the planning in one place.</p>
					<p>The workspace is invite-only. You can share updates with everyone in the workspace or just the members of a coalition you belong to. Your organization can also update its profile and submit events for review. Joining the workspace doesn’t automatically put you in the public directory. That’s a separate choice.</p>
					<p><strong>Want an invitation?</strong> Email <a href="mailto:team@queerlective.com?subject=NH%20Connect%20workspace%20invitation">team@queerlective.com</a> with your name, your organization’s name and a little about what you’re working on. If you’re already a member, you can <Link to="/profile">request a role from your profile</Link>. An administrator will review your request.</p>
				</div>
			</section>
			<section>
				<h2>Our first year</h2>
				<div>
					<p>Finding a group online is one thing. Showing up to an event where you don’t know a single person can be a little intimidating.</p>
					<p>So we’re hosting <Link to="/queer-connection">NH Queer Connection</Link> on the second Monday of each month. Come meet people on Zoom. Maybe you’ll find someone who wants to go to that show with you!</p>
					<p>We’ll use the first few gatherings to hear what’s hard to find where you live. We’re particularly interested in what’s missing for queer and trans people of color. If the calendar looks pretty quiet in your part of the state, we want to know who we should be talking to there.</p>
				</div>
			</section>
			<section>
				<h2>Back to print</h2>
				<div>
					<p>We plan to publish <em>State of Queer</em> every other year. You can hand a copy to a friend, leave one at a library or hang on to it as a snapshot of queer life in New Hampshire.</p>
					<p>As we put together the next edition, we’ll use the public directory and what we’ve heard from you to decide where to do more outreach. We’ll check in with organizations about what they’d like to share in print.</p>
					<p>And when we meet a group through that outreach, we can invite them to join NH Connect so you don’t have to wait for the book to come out to find them.</p>
				</div>
			</section>
		</div>
	</article>;
}
