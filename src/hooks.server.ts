import { DAY, SECOND } from "$lib";
import * as auth from "$lib/server/auth";
import { db, schema, sessionCacheTag } from "$lib/server/db";
import { redirect } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";

export const handle = async ({ event, resolve }) => {
	if (event.url.pathname === "/the-end") {
		return resolve(event);
	}
	if (event.url.pathname.startsWith("/docs")) {
		return resolve(event);
	}
	if (event.url.pathname === "/api/proxy") {
		return resolve(event);
	}

	event.locals.sessionUser = null;
	event.locals.sessionId = null;

	// if there is an unexpired access token cookie, verify it
	try {
		const accessTokenCookie = event.cookies.get(auth.ACCESS_TOKEN_COOKIE_NAME);
		if (accessTokenCookie == null) throw new Error("pass to catch");
		const { payload } = await auth.verifyAccessToken(accessTokenCookie);
		event.locals.sessionId = payload.sessionId;
	} catch {
		// if the access token verification fails, then try the refresh token
		const refreshTokenCookie = event.cookies.get(auth.REFRESH_TOKEN_COOKIE_NAME);

		if (refreshTokenCookie != null) {
			try {
				const { payload } = await auth.verifyRefreshToken(refreshTokenCookie);
				await auth.setTokenCookies(event, payload.sessionId);
				event.locals.sessionId = payload.sessionId;
			} catch {
				auth.deleteTokenCookies(event);
				event.locals.sessionId = null;
			}
		}
	}

	// if the user has been authenticated:
	if (event.locals.sessionId != null) {
		if (event.route.id == "/login") {
			return redirect(307, "/");
		}

		const [dbSession] = await db
			.select({
				session: {
					id: schema.sessions.id,
					accessToken: schema.sessions.accessToken,
					deviceInfo: schema.sessions.deviceInfo,
					deviceType: schema.sessions.deviceType,
					createdAt: schema.sessions.createdAt
				},
				account: {
					username: schema.accounts.username,
					semesterId: schema.accounts.semesterId,
					lastUpdatedAt: schema.accounts.lastUpdatedAt,
					profileName: schema.accounts.profileName,
					displayName: schema.accounts.displayName,
					onboardedAt: schema.accounts.onboardedAt,
					onboardingSkipped: schema.accounts.onboardingSkipped
				},
				college: {
					id: schema.colleges.id,
					slug: schema.colleges.slug,
					name: schema.colleges.name,
					baseUrl: schema.colleges.baseUrl
				},
				settings: {
					attendancePercentMax: schema.settings.attendancePercentMax,
					attendancePercentMin: schema.settings.attendancePercentMin,
					expandAttendanceSubjects: schema.settings.expandAttendanceSubjects,
					invalidAttendanceMarker: schema.settings.invalidAttendanceMarker,
					showAttendanceBarByDefault: schema.settings.showAttendanceBarByDefault
				},
				notificationServerSettings: {
					url: schema.notificationServerSettings.url,
					apiKey: schema.notificationServerSettings.apiKey,
					authToken: schema.notificationServerSettings.authToken,
					vapidKey: schema.notificationServerSettings.vapidKey,
					etlabAccessToken: schema.notificationServerSettings.etlabAccessToken
				}
			})
			.from(schema.sessions)
			.innerJoin(
				schema.accounts,
				and(
					eq(schema.accounts.username, schema.sessions.accountUsername),
					eq(schema.accounts.collegeId, schema.sessions.collegeId)
				)
			)
			.innerJoin(schema.colleges, eq(schema.colleges.id, schema.accounts.collegeId))
			.leftJoin(
				schema.settings,
				and(
					eq(schema.settings.accountUsername, schema.accounts.username),
					eq(schema.settings.collegeId, schema.accounts.collegeId)
				)
			)
			.leftJoin(
				schema.notificationServerSettings,
				and(
					eq(schema.notificationServerSettings.accountUsername, schema.accounts.username),
					eq(schema.notificationServerSettings.collegeId, schema.accounts.collegeId)
				)
			)
			.where(eq(schema.sessions.id, event.locals.sessionId))
			.limit(1)
			.$withCache({
				tag: sessionCacheTag(event.locals.sessionId),
				config: { ex: (1 * DAY) / SECOND }
			});

		if (dbSession == null) {
			auth.deleteTokenCookies(event);
			event.locals.sessionId = null;
			return redirect(307, "/login");
		}

		if (event.route.id === "/(auth)/hello") {
			if (dbSession.account.onboardedAt != null) {
				return redirect(307, "/");
			}
		} else if (!dbSession.account.onboardingSkipped && dbSession.account.onboardedAt == null) {
			return redirect(307, "/hello");
		}

		event.locals.sessionUser = {
			session: dbSession.session,
			account: dbSession.account,
			college: dbSession.college,
			settings: dbSession.settings,
			notificationServerSettings: dbSession.notificationServerSettings
		};
		return resolve(event);
	} else {
		if (event.url.pathname.startsWith("/api")) {
			return resolve(event);
		}
		if (event.url.pathname.startsWith("/canvas")) {
			return resolve(event);
		}
		if (event.route.id === "/docs") {
			return resolve(event);
		}
		if (event.route.id === "/login") {
			return resolve(event);
		}
		return redirect(307, "/login");
	}
};
