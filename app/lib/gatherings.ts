import { z } from "zod";

type Gathering = {
	startsAt: string;
	artist?: string;
	organization?: string;
};

export type GatheringProgram = {
	name: string;
	schedule: Gathering[];
	registrationUrl?: string;
	surveyUrl?: string;
	artistFormUrl?: string;
	communityFormUrl?: string;
	feedback: {
		attribution: string;
		quotes: string[];
		summary?: string;
	};
};

function formUrl(value?: string) {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
	} catch {
		return null;
	}
}

const timestamp = z.iso.datetime({ offset: true });

export function publicGathering(program: GatheringProgram, now = Date.now()) {
	const next = program.schedule
		.filter(({ startsAt }) => timestamp.safeParse(startsAt).success && Date.parse(startsAt) > now)
		.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];

	return {
		name: program.name,
		next: next ? {
			startsAt: next.startsAt,
			date: new Intl.DateTimeFormat("en-US", {
				dateStyle: "full", timeZone: "America/New_York",
			}).format(new Date(next.startsAt)),
			time: new Intl.DateTimeFormat("en-US", {
				hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: "America/New_York",
			}).format(new Date(next.startsAt)),
			artist: next.artist,
			organization: next.organization,
		} : null,
		registrationUrl: formUrl(program.registrationUrl),
		surveyUrl: formUrl(program.surveyUrl),
		artistFormUrl: formUrl(program.artistFormUrl),
		communityFormUrl: formUrl(program.communityFormUrl),
		feedback: program.feedback,
	};
}
