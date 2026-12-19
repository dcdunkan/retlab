import { command, getRequestEvent, query } from "$app/server";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import { api } from "$lib/server";
import * as auth from "$lib/server/auth";
import { db, schema, sessionCacheTag } from "$lib/server/db";
import { buildEtlabHeaders, buildEtlabUrl } from "$lib/server/etlab";
import type { ClientSettingsState } from "$lib/server/schema";
import { error } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";
import z from "zod";
import { settingsSchema } from "./settings-schema";

function resolveImageUrl(rawUrl: string | undefined, baseUrl: string): string {
	if (!rawUrl || rawUrl.trim() === "") return "";
	try {
		return new URL(rawUrl, baseUrl).toString();
	} catch {
		return rawUrl;
	}
}

function toInt(value: string | number | undefined, fallback = 0): number {
	if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
	if (typeof value === "string") {
		const parsed = Number.parseInt(value, 10);
		if (Number.isFinite(parsed)) return parsed;
	}
	return fallback;
}

export const updateTweaks = command(settingsSchema, async (data) => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}

	const sessionUser = event.locals.sessionUser;

	const updated: ClientSettingsState = {
		attendancePercentMax: data.attendancePercentMax,
		attendancePercentMin: data.attendancePercentMin,
		expandAttendanceSubjects: data.expandAttendanceSubjects,
		invalidAttendanceMarker: data.invalidAttendanceMarker,
		showAttendanceBarByDefault: data.showAttendanceBarByDefault
	};

	await db
		.insert(schema.settings)
		.values({
			collegeId: sessionUser.college.id,
			accountUsername: sessionUser.account.username,
			...updated
			// other by default nulls will be NULL
		})
		.onConflictDoUpdate({
			set: updated,
			target: [schema.settings.collegeId, schema.settings.accountUsername]
		});
});

export const getSessions = query(async () => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}
	const sessionUser = event.locals.sessionUser;

	await db
		.select({
			id: schema.sessions.id,
			deviceInfo: schema.sessions.deviceInfo,
			deviceType: schema.sessions.deviceType,
			createdAt: schema.sessions.createdAt
		})
		.from(schema.sessions)
		.where(
			and(
				eq(schema.sessions.collegeId, sessionUser.college.id),
				eq(schema.sessions.accountUsername, sessionUser.account.username)
			)
		)
		.$withCache();

	return await db.query.sessions.findMany({
		where: and(
			eq(schema.sessions.collegeId, sessionUser.college.id),
			eq(schema.sessions.accountUsername, sessionUser.account.username)
		),
		columns: {
			id: true,
			deviceInfo: true,
			deviceType: true,
			createdAt: true
		}
	});
});

export const refreshHardCache = command(async () => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}
	const sessionUser = event.locals.sessionUser;

	const response = await api.get<etlabV1.ProfileResponse>(
		buildEtlabUrl(sessionUser.college.baseUrl, ETLAB_V1_ENDPOINTS.PROFILE),
		{ headers: buildEtlabHeaders(sessionUser.session.accessToken, sessionUser.college.slug) }
	);
	if (response.ok) {
		const parsed: etlabV1.ProfileResponse = await response.json();
		if (parsed.login == false) {
			return error(401, "Seems logged out?");
		} else {
			const [updatedAccount] = await db
				.update(schema.accounts)
				.set({
					profileName: String(
						parsed.name || parsed.profile_name || sessionUser.account.profileName
					).trim(),
					imageUrl: resolveImageUrl(parsed.url, sessionUser.college.baseUrl),

					batchId: toInt(parsed.batch_id, 0),
					semesterId: toInt(parsed.sem_id, 0),
					semesterName: String(parsed.curnt_sem || parsed.sem_name || ""),
					courseName: String(parsed.course || ""),

					lastUpdatedAt: new Date()
				})
				.where(
					and(
						eq(schema.accounts.collegeId, sessionUser.college.id),
						eq(schema.accounts.username, sessionUser.account.username)
					)
				)
				.returning();

			await db.$cache.invalidate({ tags: [sessionCacheTag(sessionUser.session.id)] });

			return updatedAccount.lastUpdatedAt;
		}
	} else {
		return error(500, `Profile API returned ${response.status}`);
	}
});

export const logoutSession = command(z.object({ session_id: z.string() }), async (args) => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}

	const sessionUser = event.locals.sessionUser;
	const [session] = await db
		.delete(schema.sessions)
		.where(eq(schema.sessions.id, args.session_id))
		.returning();

	await api.post(buildEtlabUrl(sessionUser.college.baseUrl, ETLAB_V1_ENDPOINTS.LOGOUT), {
		headers: buildEtlabHeaders(session.accessToken, sessionUser.college.slug),
		json: {}
	});
});

export const logoutCurrentSession = command(async () => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}

	const sessionUser = event.locals.sessionUser;
	await db.delete(schema.sessions).where(eq(schema.sessions.id, sessionUser.session.id));
	await api.post(buildEtlabUrl(sessionUser.college.baseUrl, ETLAB_V1_ENDPOINTS.LOGOUT), {
		headers: buildEtlabHeaders(sessionUser.session.accessToken, sessionUser.college.slug),
		json: {}
	});

	auth.deleteTokenCookies(event);
	// event.locals.sessionId = null;
	// event.locals.sessionUser = null;

	return { logout: true };
});

export const destroyAccount = command(async () => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}

	const sessionUser = event.locals.sessionUser;

	const sessions = await db
		.select({ accessToken: schema.sessions.accessToken })
		.from(schema.sessions)
		.where(
			and(
				eq(schema.sessions.collegeId, sessionUser.college.id),
				eq(schema.sessions.accountUsername, sessionUser.account.username)
			)
		);
	await db
		.delete(schema.accounts)
		.where(
			and(
				eq(schema.accounts.collegeId, sessionUser.college.id),
				eq(schema.accounts.username, sessionUser.account.username)
			)
		);

	await db.$cache.invalidate({ tags: [sessionCacheTag(sessionUser.session.id)] });

	await Promise.all(
		sessions.map((session) => {
			return api.post(buildEtlabUrl(sessionUser.college.baseUrl, ETLAB_V1_ENDPOINTS.LOGOUT), {
				headers: buildEtlabHeaders(session.accessToken, sessionUser.college.slug),
				json: {}
			});
		})
	);

	auth.deleteTokenCookies(event);
	// event.locals.sessionId = null;
	// event.locals.sessionUser = null;

	return { logout: true };
});

export const changeAccountDisplayName = command(
	z.object({
		displayName: z
			.string()
			.trim()
			.min(1, "Display name cannot be empty")
			.max(24, "Display name must be atmost 24 characters long")
			.regex(/^[a-zA-Z0-9 ]+$/u, "Display name contains invalid characters!")
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");
		const sessionUser = event.locals.sessionUser;

		if (sessionUser.account.displayName === args.displayName)
			return error(400, "It's the same as your current display name!");

		const [updated] = await db
			.update(schema.accounts)
			.set({
				displayName: args.displayName
			})
			.where(
				and(
					eq(schema.accounts.username, sessionUser.account.username),
					eq(schema.accounts.collegeId, sessionUser.college.id)
				)
			)
			.returning({
				displayName: schema.accounts.displayName
			});

		if (updated == null) return error(400, "Something went wrong while updating display name!");

		await db.$cache.invalidate({ tags: [sessionCacheTag(sessionUser.session.id)] });

		return {
			displayName: updated.displayName
		};
	}
);
