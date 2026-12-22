export const januaryPoster = {
	imageUrl: "/images/nh-queer-connection-2027-01.png",
	imageAlt: "NH Queer Connection with Randall of Queerlective, January 11, 2027, 6–7 p.m. Eastern on Zoom. Free to attend.",
	startsAt: "2027-01-11T18:00:00-05:00",
};

export const gatheringTagline = "Your queer neighbors are closer than you think.";

export function isJanuaryGathering(event: { title: string; startsAt: string }, slug: string) {
	return slug === "queerlective" && event.title === "NH Queer Connection"
		&& event.startsAt.slice(0, 16) === januaryPoster.startsAt.slice(0, 16);
}
