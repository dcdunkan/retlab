import { MiB } from "$lib";
import { ETLAB_V1_ENDPOINTS } from "$lib/etlab-v1";
import { makeSessionBoundProxy } from "$lib/server/etlab";
import { error, json } from "@sveltejs/kit";

export const POST = async (event) => {
	if (event.locals.sessionUser == null) return error(401, "Unauthorized");

	const input = await event.request.formData();

	const inputFile = input.get("file");
	if (inputFile == null || !(inputFile instanceof File) || inputFile.size === 0) {
		return error(400, "File looks sus...");
	}
	if (inputFile.size > 5 * MiB) {
		return error(400, "Too large to upload through Ret!");
	}
	if (!isSupportedContentType(inputFile.type)) {
		return error(400, "Unsupported file type: " + inputFile.type);
	}

	const assignmentId = input.get("assignment");
	if (typeof assignmentId !== "string" || assignmentId.trim().length === 0) {
		return error(400, "Which assignment?");
	}

	const etproxy = makeSessionBoundProxy(event.locals.sessionUser);
	const formData = new FormData();
	formData.set("file", inputFile, inputFile.name);

	const response = await etproxy(
		{
			endpoint: ETLAB_V1_ENDPOINTS.UPLOAD_ASSIGNMENT(assignmentId.trim()),
			method: "POST",
			type: "multipart",
			body: formData
		},
		{ readL1Cached: false, readL2Cached: false, writeL1Cache: false, writeL2Cache: false }
	);

	if (response.ok) {
		return json({ uploaded: true });
	}
	return error(response.statusCode, response.message ?? "Failed to upload assignment");
};

function isSupportedContentType(type: string): boolean {
	return (
		// https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/MIME_types/Common_types
		type.startsWith("image/") ||
		type === "application/pdf" ||
		type.startsWith("text/") ||
		[
			"application/msword", // .doc
			"application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
			"application/vnd.ms-powerpoint", // .ppt
			"application/vnd.openxmlformats-officedocument.presentationml.presentation", // .pptx
			"application/vnd.ms-excel", // .xls
			"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" // .xlsx
		].includes(type)
	);
}
