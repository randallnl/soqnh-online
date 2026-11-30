import { z } from "zod";

import type { AuthenticatedUser } from "../lib/auth.server";
import { scraperParsers } from "../lib/scraper";

const optionalString = (maximum: number) =>
	z.preprocess(
		(value) => (typeof value === "string" ? value.trim() : ""),
		z.string().max(maximum),
	);

export const scraperRecordSchema = z.object({
	partner: z.string().trim().min(1).max(120),
	title: z.string().trim().min(1).max(240),
	start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	end_date: optionalString(10),
	start_time: optionalString(8),
	end_time: optionalString(8),
	location: optionalString(500),
	description: optionalString(4000),
	image_url: optionalString(2048),
	url: optionalString(2048),
	source_url: optionalString(2048),
	kind: optionalString(40),
	scraped_at: optionalString(80),
});

export const scraperPayloadSchema = z.object({
	records: z.array(z.unknown()).max(500),
});

type ScraperRecord = z.infer<typeof scraperRecordSchema>;
type ImportOutcome = "imported" | "updated" | "duplicate" | "invalid";

type ExistingImportedEvent = {
	postId: string;
	status: string;
	moderationStatus: string;
	title: string;
	body: string;
	startsAt: string;
	endsAt: string | null;
	locationName: string | null;
	registrationUrl: string | null;
	sourceUrl: string | null;
	externalUrl: string | null;
	imageUrl: string | null;
};

export type ScraperRunRecord = {
	id: string;
	triggerType: "manual" | "callback";
	status: "running" | "succeeded" | "failed";
	initiatedByName: string | null;
	partnersCount: number;
	scrapedCount: number;
	submittedCount: number;
	importedCount: number;
	updatedCount: number;
	skippedCount: number;
	failureCount: number;
	errorMessage: string | null;
	startedAt: string;
	finishedAt: string | null;
};

export type ScraperImportRecord = {
	id: string;
	organizationId: string | null;
	organizationName: string | null;
	postId: string | null;
	outcome: ImportOutcome;
	title: string | null;
	startsAt: string | null;
	sourceUrl: string | null;
	reason: string | null;
	createdAt: string;
};

export type ScraperOrganizationSource = {
	id: string;
	name: string;
	eventSourceUrl: string;
	eventParser: typeof scraperParsers[number];
};

function normalizeTime(value: string) {
	if (!value) return "00:00";
	const match = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i.exec(value.trim());
	if (!match) return null;
	let hour = Number(match[1]);
	const minute = Number(match[2]);
	const meridiem = match[3]?.toUpperCase();
	if (minute > 59) return null;
	if (meridiem) {
		if (hour < 1 || hour > 12) return null;
		if (hour === 12) hour = 0;
		if (meridiem === "PM") hour += 12;
	} else if (hour > 23) {
		return null;
	}
	return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function combineDateTime(date: string, time: string) {
	const normalizedTime = normalizeTime(time);
	if (!normalizedTime) return null;
	const value = `${date}T${normalizedTime}`;
	const parsed = new Date(`${value}:00Z`);
	if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
		return null;
	}
	return value;
}

function cleanUrl(value: string) {
	if (!value) return null;
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
	} catch {
		return null;
	}
}

const monthNumberByName: Record<string, string> = {
	jan: "01", january: "01", feb: "02", february: "02", mar: "03", march: "03",
	apr: "04", april: "04", may: "05", jun: "06", june: "06", jul: "07", july: "07",
	aug: "08", august: "08", sep: "09", sept: "09", september: "09", oct: "10", october: "10",
	nov: "11", november: "11", dec: "12", december: "12",
};

function sourceTextConflictsWithStartDate(record: ScraperRecord) {
	const [expectedYear, expectedMonth, expectedDay] = record.start_date.split("-");
	const matchingYears = [...record.description.matchAll(
		/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)?(?:day|sday|nesday|rsday|urday)?[,]?\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),\s*(\d{4})\b/gi,
	)]
		.filter((match) => monthNumberByName[match[1].toLowerCase()] === expectedMonth
			&& String(Number(match[2])).padStart(2, "0") === expectedDay)
		.map((match) => match[3]);
	return matchingYears.length > 0 && !matchingYears.includes(expectedYear);
}

async function sha256(value: string) {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function importedEventChanged(
	existing: ExistingImportedEvent,
	input: {
		record: ScraperRecord;
		startsAt: string;
		endsAt: string | null;
		externalUrl: string | null;
		sourceUrl: string | null;
		imageUrl: string | null;
	},
) {
	return existing.title !== input.record.title
		|| existing.body !== input.record.description
		|| existing.startsAt !== input.startsAt
		|| existing.endsAt !== input.endsAt
		|| existing.locationName !== (input.record.location || null)
		|| existing.registrationUrl !== input.externalUrl
		|| existing.sourceUrl !== input.sourceUrl
		|| existing.externalUrl !== input.externalUrl
		|| existing.imageUrl !== input.imageUrl;
}

async function recordImport(
	env: Env,
	input: {
		runId: string | null;
		organizationId: string | null;
		postId: string | null;
		externalId: string | null;
		outcome: ImportOutcome;
		title: string | null;
		startsAt: string | null;
		sourceUrl: string | null;
		reason: string | null;
		payload: unknown;
	},
) {
	await env.DB.prepare(
		`INSERT INTO scraper_imports
		 (id, run_id, organization_id, post_id, external_id, outcome, title,
		  starts_at, source_url, reason, payload_json, created_at)
		 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
	)
		.bind(
			crypto.randomUUID(), input.runId, input.organizationId, input.postId,
			input.externalId, input.outcome, input.title, input.startsAt,
			input.sourceUrl, input.reason, JSON.stringify(input.payload),
			new Date().toISOString(),
		)
		.run();
}

async function updateImportedEvent(
	env: Env,
	input: {
		postId: string;
		externalId: string;
		record: ScraperRecord;
		startsAt: string;
		endsAt: string | null;
		externalUrl: string | null;
		sourceUrl: string | null;
		imageUrl: string | null;
	},
) {
	const now = new Date().toISOString();
	await env.DB.batch([
		env.DB.prepare(
			`UPDATE posts SET title = ?1, body = ?2, status = 'draft', updated_at = ?3,
			 archived_at = NULL WHERE id = ?4`,
		).bind(input.record.title, input.record.description, now, input.postId),
		env.DB.prepare(
			`UPDATE events SET starts_at = ?1, ends_at = ?2, location_name = ?3,
			 registration_url = ?4, source_url = ?5, external_url = ?6,
			 external_id = ?7, scraped_at = ?8,
			 image_url = CASE WHEN instr(image_url, ?11) = 1 THEN image_url ELSE ?9 END,
			 moderation_status = 'pending', reviewed_by_user_id = NULL,
			 reviewed_at = NULL, rejection_reason = NULL WHERE post_id = ?10`,
		).bind(
			input.startsAt, input.endsAt, input.record.location || null,
			input.externalUrl, input.sourceUrl, input.externalUrl, input.externalId,
			input.record.scraped_at || now, input.imageUrl, input.postId,
			new URL("/event-covers/" + input.postId + "-", env.APP_ORIGIN).href,
		),
		env.DB.prepare("DELETE FROM post_affiliations WHERE post_id = ?1").bind(input.postId),
	]);
}

export async function listScraperPartners(env: Env) {
	const result = await env.DB.prepare(
		`SELECT name, event_source_url AS url, event_parser AS parser
		 FROM organizations
		 WHERE status = 'active'
		   AND event_scraping_enabled = 1
		   AND event_source_url IS NOT NULL
		   AND event_parser IS NOT NULL
		 ORDER BY name COLLATE NOCASE`,
	).all<{ name: string; url: string; parser: string }>();
	return result.results;
}

export async function importScraperRecords(
	env: Env,
	records: unknown[],
	runId: string | null,
	options: { requeueRejected?: boolean } = {},
) {
	await env.DB.prepare(
		`INSERT INTO users
		 (id, email, name, site_role, status, created_at, updated_at, profile_visibility)
		 VALUES ('system:event-scraper', 'event-scraper@system.local', 'Event scraper',
		         'member', 'active', ?1, ?1, 'hidden')
		 ON CONFLICT(id) DO NOTHING`,
	)
		.bind(new Date().toISOString())
		.run();

	const counts: Record<ImportOutcome, number> = {
		imported: 0,
		updated: 0,
		duplicate: 0,
		invalid: 0,
	};

	for (const raw of records) {
		const parsed = scraperRecordSchema.safeParse(raw);
		if (!parsed.success) {
			counts.invalid += 1;
			await recordImport(env, {
				runId, organizationId: null, postId: null, externalId: null,
				outcome: "invalid", title: typeof raw === "object" && raw && "title" in raw && typeof raw.title === "string" ? raw.title.slice(0, 240) : null,
				startsAt: null, sourceUrl: null,
				reason: parsed.error.issues[0]?.message ?? "Invalid scraper record",
				payload: raw,
			});
			continue;
		}

		const record = parsed.data;
		const organization = await env.DB.prepare(
			`SELECT id FROM organizations
			 WHERE name = ?1 COLLATE NOCASE AND status = 'active' LIMIT 1`,
		)
			.bind(record.partner)
			.first<{ id: string }>();
		const startsAt = combineDateTime(record.start_date, record.start_time);
		const externalUrl = cleanUrl(record.url);
		const sourceUrl = cleanUrl(record.source_url) ?? externalUrl;
		const imageUrl = cleanUrl(record.image_url);
		const endDate = record.end_date || record.start_date;
		const endsAt = record.end_date || record.end_time
			? combineDateTime(endDate, record.end_time || record.start_time)
			: null;
		let invalidReason: string | null = null;
		if (!organization) invalidReason = "No active organization matches the partner name";
		else if ((record.kind || "event") !== "event") invalidReason = "Record is not an event";
		else if (!startsAt) invalidReason = "Start date or time is invalid";
		else if (sourceTextConflictsWithStartDate(record)) invalidReason = "Start date year conflicts with the event source text";
		else if ((record.end_date || record.end_time) && !endsAt) invalidReason = "End date or time is invalid";
		else if (endsAt && endsAt < startsAt) invalidReason = "End date or time precedes the start";

		if (invalidReason || !organization || !startsAt) {
			counts.invalid += 1;
			await recordImport(env, {
				runId, organizationId: organization?.id ?? null, postId: null,
				externalId: null, outcome: "invalid", title: record.title, startsAt,
				sourceUrl, reason: invalidReason, payload: record,
			});
			continue;
		}

		const externalId = await sha256(
			`${organization.id}|${externalUrl ?? sourceUrl ?? ""}|${record.title.toLowerCase()}|${record.start_date}`,
		);
		const exact = await env.DB.prepare(
			`SELECT p.id AS postId, p.status, p.title, p.body,
			        e.moderation_status AS moderationStatus, e.starts_at AS startsAt,
			        e.ends_at AS endsAt, e.location_name AS locationName,
			        e.registration_url AS registrationUrl, e.source_url AS sourceUrl,
			        e.external_url AS externalUrl, e.image_url AS imageUrl
			 FROM events AS e JOIN posts AS p ON p.id = e.post_id
			 WHERE e.external_id = ?1 LIMIT 1`,
		)
			.bind(externalId)
			.first<ExistingImportedEvent>();

		if (exact?.moderationStatus === "approved") {
			counts.duplicate += 1;
			await recordImport(env, {
				runId, organizationId: organization.id, postId: exact.postId,
				externalId, outcome: "duplicate", title: record.title, startsAt,
				sourceUrl, reason: "An approved import already has this scraper identity",
				payload: record,
			});
			continue;
		}

		if (exact?.moderationStatus === "rejected" && !options.requeueRejected && !importedEventChanged(exact, {
			record, startsAt, endsAt, externalUrl, sourceUrl,
			imageUrl: exact.imageUrl?.startsWith(new URL("/event-covers/" + exact.postId + "-", env.APP_ORIGIN).href) ? exact.imageUrl : imageUrl,
		})) {
			counts.duplicate += 1;
			await recordImport(env, {
				runId, organizationId: organization.id, postId: exact.postId,
				externalId, outcome: "duplicate", title: record.title, startsAt,
				sourceUrl, reason: "A rejected import is unchanged since review",
				payload: record,
			});
			continue;
		}

		if (exact) {
			await updateImportedEvent(env, {
				postId: exact.postId, externalId,
				record, startsAt, endsAt, externalUrl, sourceUrl, imageUrl,
			});
			counts.updated += 1;
			await recordImport(env, {
				runId, organizationId: organization.id, postId: exact.postId,
				externalId, outcome: "updated", title: record.title, startsAt,
				sourceUrl, reason: null, payload: record,
			});
			continue;
		}

		const likelyDuplicate = await env.DB.prepare(
			`SELECT p.id AS postId, p.author_user_id AS authorUserId,
			 e.moderation_status AS moderationStatus,
			 CASE WHEN lower(trim(p.title)) = lower(trim(?2))
			           AND substr(e.starts_at, 1, 10) = ?3 THEN 1 ELSE 0 END AS titleDateMatch,
			 (SELECT count(*) FROM posts AS url_post
			  JOIN events AS url_event ON url_event.post_id = url_post.id
			  WHERE url_post.organization_id = ?1
			    AND url_post.section = 'event'
			    AND url_post.author_user_id = 'system:event-scraper'
			    AND ?4 IS NOT NULL
			    AND (url_event.external_url = ?4 OR url_event.registration_url = ?4)) AS urlMatchCount,
			 EXISTS(
			   SELECT 1 FROM scraper_imports AS current_import
			   WHERE current_import.post_id = p.id AND current_import.run_id = ?5
			 ) AS importedInCurrentRun
			 FROM posts AS p JOIN events AS e ON e.post_id = p.id
			 WHERE p.organization_id = ?1 AND p.section = 'event'
			   AND (
			     (lower(trim(p.title)) = lower(trim(?2)) AND substr(e.starts_at, 1, 10) = ?3)
			     OR (?4 IS NOT NULL AND (e.external_url = ?4 OR e.registration_url = ?4))
			   )
			 ORDER BY titleDateMatch DESC LIMIT 1`,
		)
			.bind(organization.id, record.title, record.start_date, externalUrl, runId)
			.first<{
				postId: string;
				authorUserId: string;
				moderationStatus: string;
				titleDateMatch: number;
				urlMatchCount: number;
				importedInCurrentRun: number;
			}>();
		if (likelyDuplicate) {
			const canSafelyReplace = likelyDuplicate.titleDateMatch === 1 || (
				runId !== null && likelyDuplicate.urlMatchCount === 1 && likelyDuplicate.importedInCurrentRun === 0
			);
			if (canSafelyReplace && likelyDuplicate.authorUserId === "system:event-scraper" && likelyDuplicate.moderationStatus !== "approved") {
				await updateImportedEvent(env, {
					postId: likelyDuplicate.postId, externalId,
					record, startsAt, endsAt, externalUrl, sourceUrl, imageUrl,
				});
				counts.updated += 1;
				await recordImport(env, {
					runId, organizationId: organization.id, postId: likelyDuplicate.postId,
					externalId, outcome: "updated", title: record.title, startsAt,
					sourceUrl, reason: null, payload: record,
				});
				continue;
			}
			counts.duplicate += 1;
			await recordImport(env, {
				runId, organizationId: organization.id, postId: likelyDuplicate.postId,
				externalId, outcome: "duplicate", title: record.title, startsAt,
				sourceUrl, reason: "A likely event match already exists",
				payload: record,
			});
			continue;
		}

		const postId = crypto.randomUUID();
		const now = new Date().toISOString();
		await env.DB.batch([
			env.DB.prepare(
				`INSERT INTO posts
				 (id, organization_id, author_user_id, section, title, body, visibility,
				  status, created_at, updated_at, archived_at)
				 VALUES (?1, ?2, 'system:event-scraper', 'event', ?3, ?4, 'members',
				         'draft', ?5, ?5, NULL)`,
			).bind(postId, organization.id, record.title, record.description, now),
			env.DB.prepare(
				`INSERT INTO events
				 (post_id, starts_at, ends_at, location_name, location_url,
				  registration_url, source_url, external_url, external_id, scraped_at,
				  image_url, moderation_status, reviewed_by_user_id, reviewed_at, rejection_reason)
				 VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6, ?7, ?8, ?9, ?10,
				         'pending', NULL, NULL, NULL)`,
			).bind(postId, startsAt, endsAt, record.location || null, externalUrl,
				sourceUrl, externalUrl, externalId, record.scraped_at || now, imageUrl),
		]);
		counts.imported += 1;
		await recordImport(env, {
			runId, organizationId: organization.id, postId, externalId,
			outcome: "imported", title: record.title, startsAt, sourceUrl,
			reason: null, payload: record,
		});
	}

	return {
		imported: counts.imported + counts.updated,
		new: counts.imported,
		updated: counts.updated,
		skipped: counts.duplicate + counts.invalid,
		duplicates: counts.duplicate,
		invalid: counts.invalid,
	};
}

export async function createManualScraperRun(env: Env, actor: AuthenticatedUser) {
	const id = crypto.randomUUID();
	const now = new Date().toISOString();
	await env.DB.prepare(
		`INSERT INTO scraper_runs
		 (id, trigger_type, status, initiated_by_user_id, started_at, created_at, updated_at)
		 VALUES (?1, 'manual', 'running', ?2, ?3, ?3, ?3)`,
	)
		.bind(id, actor.id, now)
		.run();
	return id;
}

export async function finishManualScraperRun(
	env: Env,
	runId: string,
	result: Record<string, unknown>,
) {
	const number = (key: string) => {
		const value = result[key];
		return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
	};
	const failures = Array.isArray(result.failures) ? result.failures.length : 0;
	const now = new Date().toISOString();
	await env.DB.prepare(
		`UPDATE scraper_runs SET status = 'succeeded', partners_count = ?1,
		 scraped_count = ?2, submitted_count = ?3, imported_count = ?4,
		 updated_count = ?5, skipped_count = ?6, failure_count = ?7,
		 result_json = ?8, finished_at = ?9, updated_at = ?9 WHERE id = ?10`,
	)
		.bind(number("partners"), number("scraped"), number("submitted"),
			number("imported"), number("updated"), number("skipped"), failures,
			JSON.stringify(result), now, runId)
		.run();
}

export async function failManualScraperRun(env: Env, runId: string, message: string) {
	const now = new Date().toISOString();
	await env.DB.prepare(
		`UPDATE scraper_runs SET status = 'failed', error_message = ?1,
		 finished_at = ?2, updated_at = ?2 WHERE id = ?3`,
	)
		.bind(message.slice(0, 1000), now, runId)
		.run();
}

export async function getScraperAdministrationData(env: Env) {
	const [runs, imports, organizations, pendingEventCount] = await Promise.all([
		env.DB.prepare(
			`SELECT r.id, r.trigger_type AS triggerType, r.status,
			 u.name AS initiatedByName, r.partners_count AS partnersCount,
			 r.scraped_count AS scrapedCount, r.submitted_count AS submittedCount,
			 r.imported_count AS importedCount, r.updated_count AS updatedCount,
			 r.skipped_count AS skippedCount, r.failure_count AS failureCount,
			 r.error_message AS errorMessage, r.started_at AS startedAt,
			 r.finished_at AS finishedAt
			 FROM scraper_runs AS r LEFT JOIN users AS u ON u.id = r.initiated_by_user_id
			 ORDER BY r.started_at DESC LIMIT 25`,
		).all<ScraperRunRecord>(),
		env.DB.prepare(
			`SELECT i.id, i.organization_id AS organizationId,
			 o.name AS organizationName, i.post_id AS postId, i.outcome,
			 i.title, i.starts_at AS startsAt, i.source_url AS sourceUrl,
			 i.reason, i.created_at AS createdAt
			 FROM scraper_imports AS i
			 LEFT JOIN organizations AS o ON o.id = i.organization_id
			 ORDER BY i.created_at DESC LIMIT 100`,
		).all<ScraperImportRecord>(),
		env.DB.prepare(
			`SELECT id, name, status, event_source_url AS eventSourceUrl,
			 event_parser AS eventParser, event_scraping_enabled AS eventScrapingEnabled
			 FROM organizations ORDER BY name COLLATE NOCASE`,
		).all<{
			id: string; name: string; status: string; eventSourceUrl: string | null;
			eventParser: string | null; eventScrapingEnabled: number;
		}>(),
		env.DB.prepare(
			`SELECT count(*) AS count
			 FROM posts AS p JOIN events AS e ON e.post_id = p.id
			 WHERE p.section = 'event' AND p.status = 'draft'
			   AND e.moderation_status = 'pending'`,
		).first<number>("count"),
	]);
	return {
		runs: runs.results,
		imports: imports.results,
		organizations: organizations.results,
		pendingEventCount: pendingEventCount ?? 0,
	};
}

export async function getScraperOrganizationSource(
	env: Env,
	organizationId: string,
): Promise<ScraperOrganizationSource> {
	const organization = await env.DB.prepare(
		`SELECT id, name, status, event_source_url AS eventSourceUrl,
		 event_parser AS eventParser FROM organizations WHERE id = ?1 LIMIT 1`,
	)
		.bind(organizationId)
		.first<{
			id: string;
			name: string;
			status: string;
			eventSourceUrl: string | null;
			eventParser: string | null;
		}>();
	if (!organization) throw new Error("Organization not found.");
	if (organization.status !== "active") throw new Error("Only active organization sources can be re-scraped.");
	if (!organization.eventSourceUrl) throw new Error("Save an event source URL before re-scraping.");
	const parser = z.enum(scraperParsers).safeParse(organization.eventParser);
	if (!parser.success) throw new Error("Save a supported event parser before re-scraping.");
	return {
		id: organization.id,
		name: organization.name,
		eventSourceUrl: organization.eventSourceUrl,
		eventParser: parser.data,
	};
}

export async function updateOrganizationScraperSettings(
	env: Env,
	actor: AuthenticatedUser,
	input: {
		organizationId: string;
		eventSourceUrl: string | null;
		eventParser: typeof scraperParsers[number] | null;
		eventScrapingEnabled: boolean;
	},
) {
	if (input.eventScrapingEnabled && (!input.eventSourceUrl || !input.eventParser)) {
		throw new Error("An enabled scraper needs a source URL and parser.");
	}
	const now = new Date().toISOString();
	const results = await env.DB.batch([
		env.DB.prepare(
			`UPDATE organizations SET event_source_url = ?1, event_parser = ?2,
			 event_scraping_enabled = ?3, updated_at = ?4 WHERE id = ?5`,
		).bind(input.eventSourceUrl, input.eventParser, input.eventScrapingEnabled ? 1 : 0, now, input.organizationId),
		env.DB.prepare(
			`INSERT INTO audit_log
			 (id, actor_user_id, action, entity_type, entity_id, metadata_json, created_at)
			 SELECT ?1, ?2, 'organization.scraper_settings_updated', 'organization',
			 ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM organizations WHERE id = ?3 AND updated_at = ?5)`,
		).bind(crypto.randomUUID(), actor.id, input.organizationId, JSON.stringify({
			enabled: input.eventScrapingEnabled,
			parser: input.eventParser,
		}), now),
	]);
	if (results[0]?.meta.changes !== 1) throw new Error("Organization not found.");
}
