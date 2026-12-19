import { getRequestEvent, query } from "$app/server";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import type { attendance } from "$lib/generated/models";
import { makeSessionBoundProxy } from "$lib/server/etlab";
import { error } from "@sveltejs/kit";
import z from "zod";

function toNum(value: string | number | undefined, fallback = 0): number {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const parsed = Number.parseFloat(value);
		if (Number.isFinite(parsed)) return parsed;
	}
	return fallback;
}

function parseFraction(value: string | undefined): [number, number] | null {
	if (typeof value !== "string" || !value.includes("/")) return null;
	const [a, b] = value.split("/").map((x) => Number.parseFloat(x.trim()));
	if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
	return [a, b];
}

function normalizeDateKey(raw: string): string {
	const trimmed = raw.trim();
	const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
	return match ? match[1] : trimmed;
}

function isPeriodPresent(period: etlabV1.DayPeriod): boolean {
	if (typeof period.counts_as_present === "boolean") return period.counts_as_present;
	const status = String(period.status ?? period.attendance ?? "")
		.trim()
		.toLowerCase();
	return status === "present" || status === "duty leave" || status === "on duty";
}

export const getAttendance = query(async () => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) return error(401, "Unauthorized");

	const sessionUser = event.locals.sessionUser;
	const etproxy = makeSessionBoundProxy(sessionUser);

	const semId = sessionUser.account.semesterId;
	const endpoint =
		semId > 0
			? `${ETLAB_V1_ENDPOINTS.ATTENDANCE_BY_SUBJECT}?sem_id=${encodeURIComponent(semId)}`
			: ETLAB_V1_ENDPOINTS.ATTENDANCE_BY_SUBJECT;

	const attendanceData = await etproxy<etlabV1.AttendanceBySubjectResponse>({
		endpoint,
		method: "GET"
	});

	if (!attendanceData.ok) {
		return error(attendanceData.statusCode, attendanceData.message);
	}

	const raw = attendanceData.data;
	const subjects = Array.isArray(raw) ? raw : (raw.data ?? raw.subjects ?? []);

	return subjects.map((subject) => {
		const legacyDuty = parseFraction(subject.total_dutyleave);
		const legacyNormal = parseFraction(subject.total_subject);

		const dutyAttended = legacyDuty ? legacyDuty[0] : toNum(subject.class_attended);
		const dutyClasses = legacyDuty ? legacyDuty[1] : toNum(subject.total_classes);

		const dutyLeaveHours = toNum(subject.duty_leave_hours);
		const normalAttended = legacyNormal
			? legacyNormal[0]
			: Math.max(0, dutyAttended - dutyLeaveHours);
		const normalClasses = legacyNormal ? legacyNormal[1] : dutyClasses;

		return {
			name: subject.subject,
			code: subject.display_code || subject.code || subject.subject_code || "",
			normal: {
				attended: normalAttended,
				classes: normalClasses
			},
			duty_leave: {
				attended: dutyAttended,
				classes: dutyClasses
			}
		};
	});
});

export const getMonthlyAttendance = query(
	z.object({
		month: z.int().min(1).max(12),
		year: z.int().min(2020).max(2050)
	}),
	async (args) => {
		const event = getRequestEvent();
		if (event.locals.sessionUser == null) return error(401, "Unauthorized");

		const sessionUser = event.locals.sessionUser;
		const etproxy = makeSessionBoundProxy(sessionUser);

		const body: etlabV1.AttendanceByDayRequest = {
			month: args.month,
			year: args.year,
			...(sessionUser.account.semesterId > 0 ? { semester: sessionUser.account.semesterId } : {})
		};

		const attendanceData = await etproxy<etlabV1.AttendanceByDayResponse>({
			endpoint: ETLAB_V1_ENDPOINTS.ATTENDANCE_BY_DAY,
			method: "POST",
			type: "json",
			body
		});

		if (!attendanceData.ok) return error(attendanceData.statusCode, attendanceData.message);

		const raw = attendanceData.data;
		const isWrapped =
			raw != null &&
			typeof raw === "object" &&
			!Array.isArray(raw) &&
			("days" in raw || "monthly_summary" in raw || "semester_summary" in raw);

		const daysMap: Record<string, etlabV1.DayPeriod[]> = {};
		const holidayByDate = new Map<string, boolean>();

		if (isWrapped) {
			const wrapped = raw as {
				days?: Record<string, etlabV1.DayPeriod[]>;
				calendar_days?: etlabV1.CalendarDayMeta[];
			};
			if (wrapped.days && typeof wrapped.days === "object") {
				for (const [dateKey, periods] of Object.entries(wrapped.days)) {
					if (Array.isArray(periods)) {
						daysMap[normalizeDateKey(dateKey)] = periods;
					}
				}
			}
			if (Array.isArray(wrapped.calendar_days)) {
				for (const meta of wrapped.calendar_days) {
					const isHoliday =
						meta?.holiday === true ||
						(typeof meta?.holiday_name === "string" && meta.holiday_name.trim() !== "");
					if (meta && typeof meta.date === "string" && isHoliday) {
						holidayByDate.set(normalizeDateKey(meta.date), true);
					}
				}
			}
		} else if (raw != null && typeof raw === "object") {
			for (const [key, value] of Object.entries(raw)) {
				if (key === "login" || key === "error") continue;
				if (Array.isArray(value)) {
					daysMap[normalizeDateKey(key)] = value;
				}
			}
		}

		const allDates = new Set<string>([...Object.keys(daysMap), ...holidayByDate.keys()]);
		const result: Record<
			string,
			{
				date: string;
				holiday: boolean;
				periods: attendance.AttendancePeriod[];
				totalPeriods: number | undefined;
			}
		> = {};

		for (const date of allDates) {
			const rawPeriods = daysMap[date] ?? [];
			const periods: attendance.AttendancePeriod[] = rawPeriods
				.filter((period) => {
					const subjectName = String(period.sub ?? period.subject ?? "").trim();
					return subjectName !== "";
				})
				.map((period) => ({
					hour: Number(period.hour || 0),
					subject: String(period.sub ?? period.subject ?? "").trim(),
					attendance: isPeriodPresent(period) ? "present" : "absent",
					topic_cov:
						typeof period.covered_topics === "string" && period.covered_topics.trim() !== ""
							? [period.covered_topics.trim()]
							: []
				}))
				.sort((a, b) => (a.hour ?? 0) - (b.hour ?? 0));

			const holiday = holidayByDate.get(date) === true;
			if (!holiday && periods.length === 0) continue;

			result[date] = {
				date,
				holiday,
				periods,
				totalPeriods: periods.length > 0 ? periods.length : undefined
			};
		}

		return result;
	}
);
