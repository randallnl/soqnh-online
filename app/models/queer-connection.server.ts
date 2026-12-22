import type { GatheringProgram } from "~/lib/gatherings";
import { januaryPoster } from "../lib/queer-connection";

const spotlightFormUrl = "https://forms.monday.com/forms/180942e567708c19aab73997a7aadb6e?r=use1";

// Public, reviewed content only. Keep links absent until the workflows are confirmed.
export const queerConnection: GatheringProgram = {
	name: "NH Queer Connection",
	schedule: [
		{ startsAt: januaryPoster.startsAt },
		{ startsAt: "2027-02-08T18:00:00-05:00" },
		{ startsAt: "2027-03-08T18:00:00-05:00" },
	],
	registrationUrl: "https://us06web.zoom.us/meeting/register/bEFOngo-RZa_knKacFtG-w",
	surveyUrl: "https://wkf.ms/4BLgQbj",
	artistFormUrl: spotlightFormUrl,
	communityFormUrl: spotlightFormUrl,
	feedback: {
		attribution: "Community responses from December 7, 2026.",
		quotes: [
			"new friends :)",
			"opportunities to play music together",
			"ways to get to know one another personally",
			"exploring NH cultural things as a group (museums, historic houses, etc.)",
			"want to learn about cool things other folks in nh are doing",
			"options outside of Manchester/Nashua/southern tier",
		],
	},
};
