import {
	bearer,
	DAY,
	hexSha256,
	normalizeJson,
	parseServerDateString,
	PROXY_RESPONSE_CACHE_STATUS
} from "$lib";
import type { assignment } from "$lib/generated/models";
import type { ResponseCacheStatus } from "$lib/types";
import { waitUntil } from "@vercel/functions";
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { redis } from "./redis";

const SUBJECT_CODE_NAME_SEPARATOR = " - ";
const COMBINED_MARK_SEPARATOR = " / ";

export type ParsedAssignmentResponse = {
	_parsed: {
		issue_date: Date;
		last_date: Date;
		has_uploaded: boolean;
		is_due: boolean;
	};
	can_download?: boolean;
	can_submit?: boolean;
	details: string;
	id: string;
	issue_date: string;
	last_date: string;
	semester: string;
	status: string;
	subject: string;
	title: string;
	upload?: boolean;
	uploaded_file: string;
	url: string;
}[];

export function parseAssignmentsResponse(
	response: assignment.AssignmentResponse,
	collegeBaseUrlOrigin: string
): ParsedAssignmentResponse {
	return response.assignments.map((assignment) => {
		// console.log(assignment.subject, assignment.title, assignment.uploaded_file);
		// const hasUploaded =
		// 	assignment.uploaded_file !== "" && assignment.uploaded_file !== collegeBaseUrlOrigin;
		const hasUploaded =
			!!assignment.uploaded_file &&
			new URL(assignment.uploaded_file, collegeBaseUrlOrigin).pathname.replace(/\/$/, "") !== "";
		const isDue = assignment.can_submit && (!assignment.upload || !hasUploaded);

		// const issueDate = parseServerDateString(assignment.issue_date);
		// const lastDate = parseServerDateString(assignment.last_date);

		return {
			...assignment,
			// todo: parse subject to code & name
			_parsed: {
				issue_date: parseServerDateString(assignment.issue_date),
				last_date: parseServerDateString(assignment.last_date),
				has_uploaded: hasUploaded,
				is_due: !!isDue
			}
		};
	});
}

const FRESH_CACHE_EXPIRY_IN_S = 30;
const STALE_CACHE_EXPIRY = 14 * DAY;

type ProxySuccess<T> = {
	ok: true;
	cacheStatus: ResponseCacheStatus;
	fetchedAt: number;
	data: T;
};
type ProxyError = {
	ok: false;
	message: string;
	statusCode: number;
};
type ProxyResponse<T> = ProxyError | ProxySuccess<T>;
type ProxyRequest = {
	method: "GET" | "POST";
	endpoint: string;
	type?: "json" | "x-www-form-urlencoded" | "multipart";
	body?: unknown;
};
type ProxyRequestOptions = {
	readL1Cached?: boolean;
	L1ExpiryInSeconds?: number;
	readL2Cached?: boolean;
	writeL1Cache?: boolean;
	writeL2Cache?: boolean;
};

export function buildEtlabHeaders(token?: string, instituteSlug?: string): Record<string, string> {
	const headers: Record<string, string> = {};
	if (token) headers.Authorization = bearer(token);
	if (instituteSlug) headers["X-Institute-ID"] = instituteSlug;
	return headers;
}

export function buildEtlabUrl(baseUrl: string, endpoint: string): string {
	const normalizedBase = baseUrl.replace(/\/?$/, "/");
	const normalizedEndpoint = endpoint.replace(/^\/+/, "");
	return new URL(normalizedEndpoint, normalizedBase).toString();
}

export function makeSessionBoundProxy(
	sessionUser: NonNullable<App.Locals["sessionUser"]>
): <T>(req: ProxyRequest, options?: ProxyRequestOptions) => Promise<ProxyResponse<T>> {
	return <T>(req: ProxyRequest, options?: ProxyRequestOptions) => {
		return proxyEtRequest<T>(
			{
				collegeBaseUrl: sessionUser.college.baseUrl,
				collegeId: sessionUser.college.id,
				collegeSlug: sessionUser.college.slug,
				username: sessionUser.account.username
			},
			sessionUser.session.accessToken,
			req,
			options
		);
	};
}

export async function proxyEtRequest<T>(
	user: {
		collegeId: number;
		collegeSlug?: string;
		username: string;
		collegeBaseUrl: string;
	},
	etlabAccessToken: string,
	req: ProxyRequest,
	options?: ProxyRequestOptions
): Promise<ProxyResponse<T>> {
	const opts: ProxyRequestOptions = {
		readL1Cached: true,
		L1ExpiryInSeconds: FRESH_CACHE_EXPIRY_IN_S,
		readL2Cached: true,
		writeL1Cache: true,
		writeL2Cache: true,
		...options
	};

	const now = Date.now();
	const cacheKey = await hexSha256(
		JSON.stringify({
			c: user.collegeId,
			u: user.username,
			e: req.endpoint,
			...(req.body != null ? { b: normalizeJson(req.body) } : {})
		})
	);

	if (opts.readL1Cached && redis) {
		const cached = await redis.get<{ data: T; fetchedAt: number }>(`pc:${cacheKey}`);
		if (cached != null) {
			return {
				ok: true,
				cacheStatus: PROXY_RESPONSE_CACHE_STATUS.Cached,
				fetchedAt: cached.fetchedAt,
				data: cached.data
			};
		}
	}

	const headers = buildEtlabHeaders(etlabAccessToken, user.collegeSlug);
	let body: BodyInit | undefined = undefined;
	if (req.method !== "GET" && req.body != null) {
		if (req.type === "x-www-form-urlencoded") {
			body = new URLSearchParams(req.body as Record<string, string>);
		} else if (req.type === "multipart") {
			if (req.body instanceof FormData) {
				body = req.body;
			} else {
				throw new Error("multipart body must be an instance of FormData");
			}
		} else {
			headers["Content-Type"] = "application/json";
			body = JSON.stringify(req.body);
		}
	}

	const response = await fetch(buildEtlabUrl(user.collegeBaseUrl, req.endpoint), {
		headers,
		method: req.method,
		...(body != null ? { body: body } : {})
	});

	if (response.status === 400 || response.status === 401 || response.status === 403) {
		return {
			ok: false,
			statusCode: response.status,
			message: "Etlab request failed with status: " + response.status
		};
	}

	let parsedJson = null;
	try {
		const jsonData = await response.json();
		if (jsonData != null && typeof jsonData === "object" && !Array.isArray(jsonData)) {
			if (jsonData.login === false) {
				// if the request was unauthenticated, its not a good idea to let the contents to be exposed
				return {
					ok: false,
					statusCode: 401,
					message: "Etlab response indicates the user is unauthorized"
				};
			}
			// todo: better throwing and logging
			if (jsonData.success === false) throw 1; // if for some damn reason
			if (typeof jsonData.error === "string" && jsonData.error !== "") throw 1; // if any error messages are present
		}
		parsedJson = jsonData;
	} catch {
		// ignore
	}

	if (response.ok && parsedJson != null) {
		// store in both caches and then return the result
		if (opts.writeL1Cache && redis) {
			await redis.set(
				`pc:${cacheKey}`,
				{ data: parsedJson, fetchedAt: now },
				{ ex: opts.L1ExpiryInSeconds ?? FRESH_CACHE_EXPIRY_IN_S }
			);
		}

		if (opts.writeL2Cache) {
			const updatedData = {
				cachedAt: new Date(now),
				data: parsedJson
			};

			waitUntil(
				db
					.insert(schema.staleProxyCache)
					.values({
						key: cacheKey,
						...updatedData
					})
					.onConflictDoUpdate({
						target: [schema.staleProxyCache.key],
						set: updatedData
					})
					.catch(console.error)
			);
		}

		return {
			ok: true,
			cacheStatus: PROXY_RESPONSE_CACHE_STATUS.Fresh,
			fetchedAt: now,
			data: parsedJson
		};
	} else if (opts.readL2Cached) {
		const cached = await db.query.staleProxyCache.findFirst({
			where: eq(schema.staleProxyCache.key, cacheKey)
		});
		if (cached != null) {
			if (cached.cachedAt.getTime() + STALE_CACHE_EXPIRY >= now) {
				return {
					ok: true,
					cacheStatus: PROXY_RESPONSE_CACHE_STATUS.Stale,
					fetchedAt: cached.cachedAt.getTime(),
					data: cached.data as T
				};
			}
			await db
				.delete(schema.staleProxyCache)
				.where(eq(schema.staleProxyCache.key, cacheKey))
				.catch(console.error);
		}
		// no cached data in L2 either, error
	}

	return {
		ok: false,
		statusCode: 500,
		message: "Failed to make proxy call to Etlab"
	};
}

export function parseSubjectString(str: string): {
	code?: string;
	name: string;
} {
	const sepIndex = str.indexOf(SUBJECT_CODE_NAME_SEPARATOR);
	if (sepIndex == -1) return { code: undefined, name: str.trim() }; // todo: confirm which one is actually undefined here
	return {
		code: str.slice(0, sepIndex).trim(),
		name: str.slice(sepIndex + SUBJECT_CODE_NAME_SEPARATOR.length)
	};
}

export function parseCombinedMarkString(str: string): {
	obtained?: string;
	total: string;
} {
	const sepIndex = str.indexOf(COMBINED_MARK_SEPARATOR);
	if (sepIndex == -1) return { obtained: undefined, total: str.trim() }; // todo: confirm which one is actually undefined here
	return {
		obtained: str.slice(0, sepIndex).trim(),
		total: str.slice(sepIndex + COMBINED_MARK_SEPARATOR.length)
	};
}
