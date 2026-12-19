import { DAY, SECOND } from "$lib";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1.js";
import { makeSessionBoundProxy } from "$lib/server/etlab.js";
import {
	type ClientNotificationServerSettingsState,
	type ClientSettingsState
} from "$lib/server/schema.js";
import { error } from "@sveltejs/kit";

export const load = async (event) => {
	if (event.locals.sessionUser == null) {
		return error(401, "Unauthorized");
	}
	const sessionUser = event.locals.sessionUser;

	const etproxy = makeSessionBoundProxy(event.locals.sessionUser);

	const semesters = await etproxy<etlabV1.SemesterItem[]>(
		{
			method: "GET",
			endpoint: ETLAB_V1_ENDPOINTS.SEMESTER_LIST
		},
		{ readL1Cached: true, L1ExpiryInSeconds: (2 * DAY) / SECOND }
	);

	const toInt = (val: string | number | undefined) => {
		if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val);
		if (typeof val === "string") {
			const parsed = Number.parseInt(val, 10);
			if (Number.isFinite(parsed)) return parsed;
		}
		return 0;
	};

	const processedSemesters =
		semesters.ok && Array.isArray(semesters.data)
			? semesters.data.map((semester, index) => ({
					id: toInt(semester.id),
					course_id: toInt(semester.course_id),
					name: semester.name,
					position: semester.position != null ? toInt(semester.position) : index + 1,
					elective: toInt(semester.elective),
					program_elective: toInt(semester.program_elective),
					mooc_status: toInt(semester.mooc_status),
					additional_elective: toInt(semester.additional_elective)
				}))
			: [];

	return {
		// todo: expose explicit stuff only
		semesters: processedSemesters,
		sessionUser: {
			session: {
				id: sessionUser.session.id,
				deviceInfo: sessionUser.session.deviceInfo,
				deviceType: sessionUser.session.deviceType,
				createdAt: sessionUser.session.createdAt
			},
			account: {
				username: sessionUser.account.username,
				semesterId: sessionUser.account.semesterId,
				profileName: sessionUser.account.profileName,
				displayName: sessionUser.account.displayName,
				lastUpdatedAt: sessionUser.account.lastUpdatedAt
			},
			college: {
				id: sessionUser.college.id,
				slug: sessionUser.college.slug,
				name: sessionUser.college.name,
				baseUrl: sessionUser.college.baseUrl
			},
			notificationServerSettings:
				sessionUser.notificationServerSettings == null
					? null
					: ({
							url: sessionUser.notificationServerSettings.url,
							vapidKey: sessionUser.notificationServerSettings.vapidKey
						} satisfies ClientNotificationServerSettingsState),
			settings:
				sessionUser.settings == null
					? null
					: ({
							attendancePercentMax: sessionUser.settings.attendancePercentMax,
							attendancePercentMin: sessionUser.settings.attendancePercentMin,
							expandAttendanceSubjects: sessionUser.settings.expandAttendanceSubjects,
							invalidAttendanceMarker: sessionUser.settings.invalidAttendanceMarker,
							showAttendanceBarByDefault: sessionUser.settings.showAttendanceBarByDefault
						} satisfies ClientSettingsState)
		}
	};
};
