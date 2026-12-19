import { getRequestEvent, query } from "$app/server";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import { L1_CACHE_ARGS } from "$lib/server";
import { makeSessionBoundProxy, parseAssignmentsResponse } from "$lib/server/etlab";
import { error } from "@sveltejs/kit";
import z from "zod";

// note: _l1 = use L1 cache (redis)

export const getDueAssignments = query(
	z.object({
		...L1_CACHE_ARGS.shape
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) {
			return error(401, "Unauthorized");
		}
		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const semId = sessionUser.account.semesterId;
		const endpoint =
			semId > 0
				? `${ETLAB_V1_ENDPOINTS.ASSIGNMENTS}?sem_id=${encodeURIComponent(semId)}`
				: ETLAB_V1_ENDPOINTS.ASSIGNMENTS;

		const assignments = await etproxy<etlabV1.AssignmentsResponse>(
			{
				method: "GET",
				endpoint
			},
			{ readL1Cached: args._l1 }
		);

		if (!assignments.ok) {
			return error(assignments.statusCode, assignments.message);
		}

		return parseAssignmentsResponse(
			assignments.data,
			new URL(sessionUser.college.baseUrl).origin
		).filter((assignment) => assignment._parsed.is_due);
	}
);
