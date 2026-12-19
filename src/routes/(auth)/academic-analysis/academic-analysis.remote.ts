import { getRequestEvent, query } from "$app/server";
import type { AcademicAnalysis } from "$lib/academic-analysis";
import { ETLAB_V1_ENDPOINTS, type etlabV1 } from "$lib/etlab-v1";
import { makeSessionBoundProxy } from "$lib/server/etlab";
import { error } from "@sveltejs/kit";

function toNum(value: unknown, fallback = 0): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export const getAcademicAnalysis = query(async (): Promise<AcademicAnalysis.Semester[]> => {
	const event = getRequestEvent();
	if (event.locals.sessionUser == null) return error(401, "Unauthorized");

	const sessionUser = event.locals.sessionUser;
	const etproxy = makeSessionBoundProxy(sessionUser);

	const res = await etproxy<etlabV1.AcademicAnalysisResponse>({
		endpoint: ETLAB_V1_ENDPOINTS.ACADEMIC_ANALYSIS,
		method: "GET"
	});

	if (!res.ok) {
		return error(res.statusCode, res.message);
	}

	const semesters = Array.isArray(res.data.semesters) ? res.data.semesters : [];

	return semesters.map((sem): AcademicAnalysis.Semester => {
		const subjects = Array.isArray(sem.subjects) ? sem.subjects : [];

		return {
			semester: String(sem.semester ?? ""),
			totalAttendance: {
				attended: toNum(sem.attendance?.present),
				classes: toNum(sem.attendance?.total)
			},
			sgpa: toNum(sem.sgpa ?? sem.gpa),
			earnedCredits: toNum(sem.credit),
			cumulativeCredit: toNum(sem.cumulative_credit),
			cgpa: toNum(sem.cumulative_cgpa),
			result: String(sem.result ?? ""),
			subjects: subjects.map((sub): AcademicAnalysis.SemesterSubject => {
				const subjectName = String(sub.subject_full_name || sub.subject_name || "");
				const seriesExams = Array.isArray(sub.series_exams) ? sub.series_exams : [];

				return {
					code: String(sub.code ?? ""),
					name: subjectName,
					attendance: {
						attended: toNum(sub.attendance?.present),
						classes: toNum(sub.attendance?.total)
					},
					internalMarks: toNum(sub.internal_mark),
					grade: String(sub.grade ?? ""),
					earnedCredits: toNum(sub.credit),
					result: String(sub.result ?? ""),
					chances: toNum(sub.attempts),
					gpa: toNum(sub.gpa),
					seriesExams: seriesExams.map(
						(exam, idx): AcademicAnalysis.SemesterSubjectSeriesExam => ({
							slNo: idx + 1,
							name: String(exam.exam_name ?? ""),
							subject: subjectName,
							marks: {
								obtained: toNum(exam.mark),
								max: toNum(exam.maximum_mark)
							},
							classAverage: {
								obtained: toNum(exam.class_avg),
								max: toNum(exam.maximum_mark)
							},
							classRank: toNum(exam.rank)
						})
					)
				};
			})
		};
	});
});
