import { expect, it } from "vitest";
import { publicGathering } from "../app/lib/gatherings";
import { queerConnection } from "../app/models/queer-connection.server";

const now = Date.parse("2026-05-12T12:00Z");
const base = { ...queerConnection, schedule: [] };

it("omits dates and form destinations when unconfigured", () => {
	expect(publicGathering({ name: base.name, schedule: [], feedback: base.feedback }, now)).toMatchObject({
		next: null, registrationUrl: null, surveyUrl: null, artistFormUrl: null, communityFormUrl: null,
	});
});

it("selects only the earliest confirmed future gathering and formats it in New Hampshire time", () => {
	const result = publicGathering({ ...base, schedule: [
		{ startsAt: "2026-09-01T19:00:00-04:00", artist: "Later" },
		{ startsAt: "2026-05-12T12:00Z" },
		{ startsAt: "2026-05-12T19:00" },
		{ startsAt: "2026-05-32T19:00Z" },
		{ startsAt: "2026-06-02T00:00Z", organization: "Test group" },
	] }, now);
	expect(result.next?.date).toBe("Monday, June 1, 2026");
	expect(result.next?.time).toMatch(/8:00\sPM EDT/);
	expect(result.next?.organization).toBe("Test group");
	expect(result.next?.artist).toBeUndefined();
	expect(result).not.toHaveProperty("schedule");
});

it("keeps approved links independent of the schedule and rejects unsafe form links", () => {
	expect(publicGathering({
		...base, registrationUrl: "https://example.org/register", surveyUrl: "javascript:alert(1)",
		artistFormUrl: "http://example.org", communityFormUrl: "https://user:pass@example.org",
	}, now)).toMatchObject({
		next: null, registrationUrl: "https://example.org/register", surveyUrl: null, artistFormUrl: null, communityFormUrl: null,
	});
});
