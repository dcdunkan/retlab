// See https://svelte.dev/docs/kit/types#app.d.ts

import type { ErrorCode } from "$lib/errors";
import "mdast";
import "mdast-util-math";
import "unified";

// for information about these interfaces
declare global {
	// defined values from vite-config, more like build variables
	const __GIT_SHA__: string;
	const __GIT_SHORT_SHA__: string;
	const __EXPERIMENTAL_WEB_TOGGLES__: ExperimentalWebToggles;
	const __DOCS_DETAILS__: DocsDetails;

	type ExperimentalWebToggles = {
		upload_assignment_mode: "app" | "web";
		delete_assignment_mode: "app" | "web";
	};
	type DocsDetails = Record<string, { lastUpdatedAt: Date }>;

	// sveltekit App
	namespace App {
		interface Error {
			code?: ErrorCode;
			message: string;
			errors?:
				| {
						type: "server-sent-validation-errors";
						errors: Record<string, string[]>;
				  }
				| {
						type: "schema-mismatch";
						input: unknown;
				  };
		}
		// i forgot why exactly I wrote this shit
		interface Error {
			code: "NotificationServer:RESPONSE_MISMATCH";
			message: string;
		}
		interface Locals {
			sessionId: string | null;
			sessionUser: {
				session: {
					id: string;
					accessToken: string;
					deviceInfo: string | null;
					deviceType: "LAPTOP" | "MOBILE" | "UNKNOWN";
					createdAt: Date;
				};
				account: {
					username: string;
					semesterId: number;
					lastUpdatedAt: Date;
					profileName: string;
					displayName: string;
					onboardedAt: Date | null;
					onboardingSkipped: boolean;
				};
				college: {
					id: number;
					slug: string;
					name: string;
					baseUrl: string;
				};
				settings: {
					attendancePercentMax: number;
					attendancePercentMin: number;
					expandAttendanceSubjects: ExpandAttendanceSubjectCardsOption;
					invalidAttendanceMarker: "double-hyphen" | "single-hyphen" | "mdash" | "ndash";
					showAttendanceBarByDefault: boolean;
				} | null;
				notificationServerSettings: {
					url: string;
					apiKey: string;
					authToken: string;
					vapidKey: string;
					etlabAccessToken: string;
				} | null;
			} | null;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	export type SessionUser = NonNullable<App.Locals["sessionUser"]>;

	export namespace Scripts {
		export type ReleaseNoteEntry = {
			tag: string;
			commitSha: string;
			commitShortSha: string;
			date: Date;
			filepath: string;
			next?: string;
			prev?: string;
		};
	}
}

export {};

// === UNIFIED STUFF

declare module "mdast" {
	interface ImageData {
		height: number;
		width: number;
		dark?: {
			url: string;
			height: number;
			width: number;
		};
	}
}

// declare module "unified" {
// 	// eslint-disable-next-line @typescript-eslint/no-empty-object-type
// 	export interface Data {}
// }
