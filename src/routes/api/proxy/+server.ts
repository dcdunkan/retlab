import { ETLAB_V1_ENDPOINTS } from "$lib/etlab-v1.js";
import { db, schema } from "$lib/server/db.js";
import { proxyEtRequest } from "$lib/server/etlab.js";
import { verifyNsToken } from "$lib/server/index.js";
import { redis } from "$lib/server/redis";
import { error, json } from "@sveltejs/kit";
import { and, eq } from "drizzle-orm";
import z from "zod";

// note regarding cache levels: L1 is Redis cache. L2 is DB cache.

// todo: write cron for clearing expired L2 entries every 24h

const BEARER_PREFIX = "Bearer ";
const ALLOWED_ENDPOINTS: string[] = [
	ETLAB_V1_ENDPOINTS.SURVEYS,
	ETLAB_V1_ENDPOINTS.EVALUATIONS,
	ETLAB_V1_ENDPOINTS.RESULTS,
	ETLAB_V1_ENDPOINTS.RESULT_INTERNAL,
	ETLAB_V1_ENDPOINTS.ATTENDANCE_BY_SUBJECT
];
const PROXY_REQUEST_SCHEMA = z
	.object({
		collegeId: z.int(),
		accountUsername: z.string().nonempty().max(64),
		endpoint: z.string().nonempty().max(128),
		method: z.enum(["GET", "POST"]),
		body: z.unknown().optional()
	})
	.strict();

const RATE_LIMIT_WINDOW_IN_S = 5 * 60;
const MAX_REQ_PER_WINDOW = 20;

export const POST = async (event) => {
	const authTokenHeader = event.request.headers.get("authorization");
	if (typeof authTokenHeader !== "string" || !authTokenHeader.startsWith(BEARER_PREFIX))
		return error(401, "Unauthorized");
	const authToken = authTokenHeader.slice(BEARER_PREFIX.length);
	const verified = await verifyNsToken(authToken);
	if (verified == null) return error(401, "Unauthorized, could not verify token"); // todo: undo

	if (redis) {
		const key = `prl:${authToken}`;
		const [count] = await redis
			.pipeline()
			.incr(key)
			.expire(key, RATE_LIMIT_WINDOW_IN_S, "NX") // NX = only set if not exists
			.exec();
		if (count > MAX_REQ_PER_WINDOW) return error(429, "Too many requests within the window");
	}

	const parsed = await event.request
		.json()
		.then((data) => PROXY_REQUEST_SCHEMA.parse(data))
		.catch(() => error(400, "Failed to parse the proxy request data"));

	const endpointPath = parsed.endpoint.split("?")[0].replace(/^\/+/, "");
	if (!ALLOWED_ENDPOINTS.includes(endpointPath))
		return error(400, "This endpoint is not allowed to proxy through");

	const notificationServerSettings = await db.query.notificationServerSettings.findFirst({
		where: and(
			eq(schema.notificationServerSettings.collegeId, parsed.collegeId),
			eq(schema.notificationServerSettings.accountUsername, parsed.accountUsername),
			eq(schema.notificationServerSettings.authToken, authToken)
		),
		columns: {
			etlabAccessToken: true
		},
		with: {
			account: {
				columns: {},
				with: {
					college: {
						columns: {
							baseUrl: true,
							slug: true
						}
					}
				}
			}
		}
	});
	if (notificationServerSettings == null)
		return error(401, "This account have not configured a notification server");

	const proxyResponse = await proxyEtRequest(
		{
			collegeBaseUrl: notificationServerSettings.account.college.baseUrl,
			collegeSlug: notificationServerSettings.account.college.slug,
			collegeId: parsed.collegeId,
			username: parsed.accountUsername
		},
		notificationServerSettings.etlabAccessToken,
		{
			endpoint: parsed.endpoint,
			method: parsed.method,
			body: parsed.body
		},
		{ readL1Cached: false }
	);

	if (proxyResponse.ok) {
		return json(
			{
				cacheStatus: proxyResponse.cacheStatus,
				fetchedAt: proxyResponse.fetchedAt,
				data: proxyResponse.data
			},
			{ status: 200, headers: { "Cache-Control": "max-age=60" } }
		);
	} else {
		console.error(proxyResponse.message);
		return error(proxyResponse.statusCode, proxyResponse.message);
	}
};
