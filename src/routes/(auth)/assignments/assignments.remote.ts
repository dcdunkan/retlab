import { command, getRequestEvent, query } from "$app/server";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import { L1_CACHE_ARGS } from "$lib/server";
import { makeSessionBoundProxy, parseAssignmentsResponse } from "$lib/server/etlab";
import { error } from "@sveltejs/kit";
import z from "zod";

export const getAssignments = query(
	z.object({
		semester_id: z.number(),
		...L1_CACHE_ARGS.shape
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) {
			return error(401, "Unauthorized");
		}
		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const endpoint =
			args.semester_id > 0
				? `${ETLAB_V1_ENDPOINTS.ASSIGNMENTS}?sem_id=${encodeURIComponent(args.semester_id)}`
				: ETLAB_V1_ENDPOINTS.ASSIGNMENTS;

		const assignments = await etproxy<etlabV1.AssignmentsResponse>(
			{
				endpoint,
				method: "GET"
			},
			{ readL1Cached: args._l1 }
		);

		if (!assignments.ok) {
			return error(assignments.statusCode, assignments.message);
		}

		return parseAssignmentsResponse(assignments.data, new URL(sessionUser.college.baseUrl).origin);
	}
);

export const getAssignmentResults = query(
	z.object({
		semester_id: z.number()
	}),
	async (arg) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) {
			return error(401, "Unauthorized");
		}

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const endpoint =
			arg.semester_id > 0
				? `${ETLAB_V1_ENDPOINTS.RESULTS}?sem_id=${encodeURIComponent(arg.semester_id)}`
				: ETLAB_V1_ENDPOINTS.RESULTS;

		const resultsReq = await etproxy<etlabV1.ResultsResponse>({
			endpoint,
			method: "GET"
		});

		if (!resultsReq.ok) {
			return error(resultsReq.statusCode, resultsReq.message);
		}

		const items = Array.isArray(resultsReq.data.assignments) ? resultsReq.data.assignments : [];

		return items.map((item) => ({
			subject: item.subject ?? "",
			name: item.name ?? "",
			max_mark: item.max_mark != null ? String(item.max_mark) : "",
			obtained_mark: item.obtained_mark != null ? String(item.obtained_mark) : "",
			status: item.status ?? ""
		}));
	}
);

export const deleteAssignment = command(
	z.object({
		assignmentId: z.string().nonempty().max(256)
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);
		const parsedId = Number.parseInt(args.assignmentId, 10);

		const response = await etproxy(
			{
				endpoint: ETLAB_V1_ENDPOINTS.DELETE_ASSIGNMENT,
				method: "POST",
				type: "json",
				body: {
					assignment_id: Number.isFinite(parsedId) ? parsedId : args.assignmentId
				}
			},
			{ readL1Cached: false, readL2Cached: false, writeL1Cache: false, writeL2Cache: false }
		);

		if (!response.ok) return error(response.statusCode, response.message);
		return { deleted: true };
	}
);
