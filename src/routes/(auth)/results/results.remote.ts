import { getRequestEvent, query } from "$app/server";
import { strictNum } from "$lib";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import {
	makeSessionBoundProxy,
	parseCombinedMarkString,
	parseSubjectString
} from "$lib/server/etlab";
import { error } from "@sveltejs/kit";
import z from "zod";

function toMarkString(value: string | number | undefined): string {
	if (typeof value === "number" && Number.isFinite(value)) return value.toString();
	if (typeof value === "string") return value;
	return "";
}

function matchesSession(title: string | undefined, session: number): boolean {
	if (!title) return false;
	const match = /\b(\d+)\b/.exec(title);
	return match ? Number.parseInt(match[1], 10) === session : false;
}

export const getSessionalResults = query(
	z.object({
		semester_id: z.int(),
		session: z.int().min(1).max(8)
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const resultsReq = await etproxy<etlabV1.EvaluationsResponse>({
			endpoint: `${ETLAB_V1_ENDPOINTS.EVALUATIONS}?sem_id=${encodeURIComponent(args.semester_id)}`,
			method: "GET"
		});

		if (!resultsReq.ok) {
			return error(resultsReq.statusCode, resultsReq.message);
		}

		const seriesExams = Array.isArray(resultsReq.data.series_exams)
			? resultsReq.data.series_exams
			: [];

		return seriesExams
			.filter((exam) => matchesSession(exam.title, args.session))
			.map((result) => {
				const maxMarkStr = toMarkString(result.maximum_mark);
				const obtainedMarkStr = toMarkString(result.mark);
				const parsedSubject = parseSubjectString(result.subject);

				return {
					subject: result.subject,
					max_mark: maxMarkStr,
					obtained_mark: obtainedMarkStr,
					_parsed: {
						subject: {
							code: result.subject_code || parsedSubject.code,
							name: result.subject_name || parsedSubject.name
						},
						maxMark: strictNum(maxMarkStr),
						obtainedMark: strictNum(obtainedMarkStr)
					}
				};
			});
	}
);

export const getInternalResults = query(
	z.object({
		semester_id: z.int()
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const resultsReq = await etproxy<etlabV1.ResultInternalItem[]>({
			endpoint: `${ETLAB_V1_ENDPOINTS.RESULT_INTERNAL}?sem_id=${encodeURIComponent(args.semester_id)}`,
			method: "GET"
		});

		if (!resultsReq.ok) {
			return error(resultsReq.statusCode, resultsReq.message);
		}

		const items = Array.isArray(resultsReq.data) ? resultsReq.data : [];

		return items.map((result) => {
			const maxMarkStr = toMarkString(result.max_mark);
			const obtainedMarkStr = toMarkString(
				result.obtained_mark ?? result.mark ?? result.final_mark
			);
			const parsedSubject = parseSubjectString(result.subject);

			return {
				subject: result.subject,
				max_mark: maxMarkStr,
				obtained_mark: obtainedMarkStr,
				_parsed: {
					subject: {
						code: result.code || parsedSubject.code,
						name: result.subject_name || parsedSubject.name
					},
					maxMark: strictNum(maxMarkStr),
					obtainedMark: strictNum(obtainedMarkStr)
				}
			};
		});
	}
);

export const getModuleTestResults = query(
	z.object({
		semester_id: z.int()
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const resultsReq = await etproxy<etlabV1.ResultsResponse>({
			endpoint: `${ETLAB_V1_ENDPOINTS.RESULTS}?sem_id=${encodeURIComponent(args.semester_id)}`,
			method: "GET"
		});

		if (!resultsReq.ok) {
			return error(resultsReq.statusCode, resultsReq.message);
		}

		const moduleTests = Array.isArray(resultsReq.data.module_tests)
			? resultsReq.data.module_tests
			: [];

		return moduleTests.map((result) => {
			const obtainedStr = toMarkString(result.mark);
			const totalStr = toMarkString(result.max_mark);
			const combinedMark = result.status || (totalStr ? `${obtainedStr} / ${totalStr}` : obtainedStr);

			return {
				name: result.name,
				subject: result.subject,
				mark: combinedMark,
				_parsed: {
					subject: parseSubjectString(result.subject),
					mark:
						obtainedStr !== "" && totalStr !== ""
							? { obtained: obtainedStr, total: totalStr }
							: parseCombinedMarkString(combinedMark)
				}
			};
		});
	}
);
