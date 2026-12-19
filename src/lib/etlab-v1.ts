export const ETLAB_V1_BASE_URL = "https://api2.students.etlab.app/api/v1/";

export const ETLAB_V1_ENDPOINTS = {
	INSTITUTES: "institutes",
	LOGIN: "login",
	LOGOUT: "logout",
	PROFILE: "profile",
	ATTENDANCE_BY_SUBJECT: "attendancebysubject",
	ATTENDANCE_BY_DAY: "attendancebyday",
	ATTENDANCE_DUTY_LEAVE: "attendance/duty-leave",
	SEMESTER_LIST: "semesterlist",
	EVALUATIONS: "evaluations",
	RESULTS: "results",
	RESULT_INTERNAL: "resultinternal",
	ASSIGNMENTS: "assignments",
	UPLOAD_ASSIGNMENT: (id: string | number) => `uploadassignment/${encodeURIComponent(String(id))}`,
	DELETE_ASSIGNMENT: "deleteassignment",
	ACADEMIC_ANALYSIS: "academicanalysis",
	SURVEYS: "surveys"
} as const;

export namespace etlabV1 {
	export type Institute = {
		id: string;
		name: string;
	};

	export type LoginRequest = {
		institute_id: string;
		username: string;
		password: string;
	};

	export type LoginResponse = {
		login?: boolean;
		error?: string;
		token?: string;
		access_token?: string;
		must_change_password?: boolean;
		uname?: string;
		profile_name?: string;
		course?: string;
		sem_id?: string | number;
		sem_name?: string;
		curnt_sem?: string;
		batch_id?: string | number;
		url?: string;
		isktu?: boolean;
		academic_year?: string;
		start_year?: string | number;
		end_year?: string | number;
		hostel?: number;
		institute_id?: string;
		user_type?: string;
	};

	export type SemesterItem = {
		id: number | string;
		name: string;
		course_id?: string | number;
		position?: string | number;
		elective?: string | number;
		program_elective?: string | number;
		mooc_status?: string | number;
		additional_elective?: string | number;
	};

	export type ProfileResponse = {
		login?: boolean;
		error?: string;
		uname?: string;
		username?: string;
		admission_no?: string;
		reg_no?: string;
		profile_name?: string;
		name?: string;
		course?: string;
		sem_id?: string | number;
		sem_name?: string;
		curnt_sem?: string;
		batch_id?: string | number;
		url?: string;
	};

	export type SubjectAttendance = {
		key?: string;
		code?: string;
		display_code?: string;
		subject_code?: string;
		subject: string;
		teacher_name?: string;
		class_attended?: string | number;
		total_classes?: string | number;
		percentage?: string | number;
		total_subject?: string;
		total_dutyleave?: string;
		regular_hours?: string | number;
		regular_present_hours?: string | number;
		special_class_hours?: string | number;
		special_class_present_hours?: string | number;
		absent_hours?: string | number;
		leave_hours?: string | number;
		duty_leave_hours?: string | number;
		medical_leave_hours?: string | number;
		placement_leave_hours?: string | number;
		training_leave_hours?: string | number;
		event_leave_hours?: string | number;
		on_duty_hours?: string | number;
		special_leave_hours?: string | number;
		internship_hours?: string | number;
		attendance_locked?: boolean;
		is_split_aggregate?: boolean;
		split_components?: unknown[];
	};

	export type AttendanceBySubjectResponse =
		| SubjectAttendance[]
		| {
				login?: boolean;
				error?: string;
				data?: SubjectAttendance[];
				subjects?: SubjectAttendance[];
		  };

	export type AttendanceByDayRequest = {
		month: number;
		year: number;
		semester?: number;
	};

	export type DayPeriod = {
		hour?: number | string;
		sub?: string;
		subject?: string;
		subject_type?: string;
		status?: string;
		attendance?: string;
		counts_as_present?: boolean;
		attendance_type?: string;
		source?: string;
		covered_topics?: string;
	};

	export type CalendarDayMeta = {
		date: string;
		day?: string;
		holiday?: boolean;
		holiday_name?: string;
		label?: string;
		[key: string]: unknown;
	};

	export type AttendanceSummary = {
		present?: number;
		absent?: number;
		leave?: number;
		total?: number;
		percentage?: number;
		regular_hours?: number;
		regular_present_hours?: number;
		duty_leave?: number;
		duty_leave_percentage?: number;
		percentage_with_duty_leave?: number;
		percentage_without_duty_leave?: number;
		extra_classes?: number;
		special_class_hours?: number;
		special_class_present_hours?: number;
		medical_leave?: number;
		placement_leave?: number;
		on_duty?: number;
		special_leave?: number;
		training_leave?: number;
		event_leave?: number;
		internship?: number;
		half_day_mode?: boolean;
	};

	export type AttendanceByDayResponse =
		| {
				login?: boolean;
				error?: string;
				days?: Record<string, DayPeriod[]>;
				calendar_days?: CalendarDayMeta[];
				monthly_summary?: AttendanceSummary;
				semester_summary?: AttendanceSummary;
				semester_start_date?: string;
				semester_end_date?: string;
		  }
		| Record<string, DayPeriod[] | boolean | string | undefined>;

	export type ResultInternalItem = {
		subject: string;
		code?: string;
		subject_name?: string;
		subject_type?: string;
		slot?: string;
		mark?: string | number;
		obtained_mark?: string | number;
		final_mark?: string | number;
		max_mark?: string | number;
		grade?: string;
	};

	export type ResultModuleTestItem = {
		subject: string;
		name: string;
		mark?: string | number;
		max_mark?: string | number;
		status?: string;
	};

	export type ResultAssignmentItem = {
		subject: string;
		name: string;
		max_mark?: string | number;
		obtained_mark?: string | number;
		status?: string;
	};

	export type ResultsResponse = {
		login?: boolean;
		error?: string;
		assignments?: ResultAssignmentItem[];
		module_tests?: ResultModuleTestItem[];
		internals?: ResultInternalItem[];
		self_studies?: unknown[];
		self_study_label?: string;
	};

	export type AssignmentItem = {
		id: number | string;
		subject: string;
		title: string;
		details?: string;
		issue_date?: string;
		last_date?: string;
		semester?: string;
		status?: string;
		can_download?: boolean;
		can_submit?: boolean;
		upload?: boolean;
		can_delete_submission?: boolean;
		submission_mode?: string;
		submission_kinds?: string[];
		url?: string;
		uploaded_file?: string;
	};

	export type AssignmentsResponse =
		| AssignmentItem[]
		| {
				login?: boolean;
				error?: string;
				assignments?: AssignmentItem[];
				data?: AssignmentItem[];
		  };

	export type AcademicAnalysisSeriesExam = {
		exam_name?: string;
		exam_id?: number;
		mark?: number;
		maximum_mark?: number;
		class_avg?: number;
		rank?: number;
		date?: string;
		is_absent?: number;
	};

	export type AcademicAnalysisSubject = {
		subject_name?: string;
		subject_full_name?: string;
		code?: string;
		subject_type?: string;
		slot?: string;
		attendance?: {
			present?: number;
			total?: number;
			percent?: number;
		};
		internal_mark?: number;
		university_mark?: number;
		grade?: string;
		is_passed?: number;
		result?: string;
		credit?: number;
		gpa?: number;
		attempts?: number;
		series_exams?: AcademicAnalysisSeriesExam[];
	};

	export type AcademicAnalysisSemester = {
		position?: number;
		semester?: string;
		sgpa?: number;
		gpa?: number;
		credit?: number;
		is_passed?: number;
		result?: string;
		attendance?: {
			present?: number;
			total?: number;
			percent?: number;
		};
		cumulative_cgpa?: number;
		cumulative_credit?: number;
		total_backlogs?: number;
		subjects?: AcademicAnalysisSubject[];
	};

	export type AcademicAnalysisResponse = {
		login?: boolean;
		error?: string;
		name?: string;
		cgpa?: number;
		earned_credit?: number;
		total_credit?: number;
		total_backlogs?: number;
		semesters?: AcademicAnalysisSemester[];
	};

	export type SeriesExamItem = {
		id?: number;
		subject: string;
		subject_id?: number;
		subject_code?: string;
		subject_name?: string;
		subject_type?: string;
		title?: string;
		date?: string;
		period?: string;
		maximum_mark?: string | number;
		mark?: string | number;
		status?: string;
		exam_type?: string;
	};

	export type EvaluationsResponse = {
		login?: boolean;
		error?: string;
		eval_types?: string[];
		assignments?: unknown[];
		homeworks?: unknown[];
		self_studies?: unknown[];
		tutorials?: unknown[];
		class_projects?: unknown[];
		seminars?: unknown[];
		internal_marks?: unknown;
		module_tests?: unknown[];
		series_exams?: SeriesExamItem[];
	};
}
