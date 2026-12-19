import { form, getRequestEvent } from "$app/server";
import { DAY, MINUTE } from "$lib";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import { api } from "$lib/server";
import * as auth from "$lib/server/auth";
import { db, schema } from "$lib/server/db";
import { getDeviceInfo } from "$lib/server/device-info";
import { buildEtlabHeaders, buildEtlabUrl } from "$lib/server/etlab";
import type { Account } from "$lib/server/schema";
import type { JWTPayloadData } from "$lib/types";
import { invalid, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { isHTTPError, isKyError } from "ky";
import { loginSchema } from "./login-schema";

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

export const loginForm = form(loginSchema, async (data, issue) => {
	const event = getRequestEvent();

	data.collegeId = Number(data.collegeId);

	const college = await db.query.colleges.findFirst({
		where: eq(schema.colleges.id, data.collegeId)
	});
	if (college == null) {
		invalid(issue.collegeId("Could not find college"));
	}

	const loginDetails = await api
		.post<etlabV1.LoginResponse>(buildEtlabUrl(college.baseUrl, ETLAB_V1_ENDPOINTS.LOGIN), {
			headers: buildEtlabHeaders(undefined, college.slug),
			json: {
				institute_id: college.slug,
				username: data.username,
				password: data.password
			} satisfies etlabV1.LoginRequest,
			timeout: 30 * 1000
		})
		.json()
		.catch((err) => {
			if (isKyError(err) && isHTTPError(err)) {
				invalid(issue(`Couldn't login, returned ${err.response.status}`));
			} else {
				console.error(err);
				invalid(issue("Couldn't login: Something went wrong"));
			}
		});

	const token = loginDetails.token ?? loginDetails.access_token;

	if (typeof loginDetails.error === "string" && loginDetails.error !== "") {
		invalid(issue(loginDetails.error));
	} else if (loginDetails.login !== true || !token) {
		invalid(issue("Couldn't authorize with Etlab instance"));
	}

	const username = String(loginDetails.uname || data.username).trim();
	const profileName = String(loginDetails.profile_name || username).trim();

	const updated: Omit<
		Account,
		"username" | "collegeId" | "createdAt" | "displayName" | "onboardedAt" | "onboardingSkipped"
	> = {
		profileName,
		imageUrl: resolveImageUrl(loginDetails.url, college.baseUrl),
		batchId: toInt(loginDetails.batch_id, 0),
		courseName: String(loginDetails.course || ""),
		semesterId: toInt(loginDetails.sem_id, 0),
		semesterName: String(loginDetails.sem_name || loginDetails.curnt_sem || ""),
		lastUpdatedAt: new Date()
	};

	const [account] = await db
		.insert(schema.accounts)
		.values({
			collegeId: data.collegeId,
			username,
			createdAt: new Date(),
			displayName: profileName,
			onboardedAt: null,
			onboardingSkipped: false,
			...updated
		})
		.onConflictDoUpdate({
			set: { ...updated },
			target: [schema.accounts.collegeId, schema.accounts.username]
		})
		.returning({
			collegeId: schema.accounts.collegeId,
			username: schema.accounts.username
		});

	const userAgent = event.request.headers.get("User-Agent");
	const deviceInfo = getDeviceInfo(userAgent);
	const [session] = await db
		.insert(schema.sessions)
		.values({
			collegeId: account.collegeId,
			accountUsername: account.username,
			accessToken: token,
			deviceType: deviceInfo.type,
			deviceInfo: deviceInfo.label
		})
		.returning({ id: schema.sessions.id });

	const tokenPayload: JWTPayloadData = { sessionId: session.id };
	const accessToken = await auth.createAccessToken(tokenPayload);
	event.cookies.set(auth.ACCESS_TOKEN_COOKIE_NAME, accessToken, {
		path: "/",
		expires: new Date(Date.now() + 10 * MINUTE),
		secure: import.meta.env.PROD
	});
	const refreshToken = await auth.createRefreshToken(tokenPayload);
	event.cookies.set(auth.REFRESH_TOKEN_COOKIE_NAME, refreshToken, {
		path: "/",
		expires: new Date(Date.now() + 60 * DAY),
		secure: import.meta.env.PROD
	});

	redirect(307, "/");
});
