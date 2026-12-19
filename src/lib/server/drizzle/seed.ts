import "dotenv/config";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../schema";

type NewInstitute = {
	id: string;
	name: string;
};

const ETLAB_API_BASE_URL = (
	process.env.ETLAB_API_BASE_URL || "https://api2.students.etlab.app/api/v1/"
).replace(/\/?$/, "/");

const db = drizzle(process.env.DATABASE_URL!, {
	schema: schema,
	casing: "snake_case"
});

const institutesUrl = new URL("institutes", ETLAB_API_BASE_URL).toString();
const response = await fetch(institutesUrl);
if (!response.ok) {
	throw new Error(`Failed to fetch institutes from ${institutesUrl}: ${response.status}`);
}

const currentInstitutes = (await response.json()) as NewInstitute[];
const currentBySlug = new Map(
	currentInstitutes
		.filter((inst) => inst && typeof inst.id === "string" && inst.id.trim() !== "")
		.map((inst) => [inst.id.trim(), { id: inst.id.trim(), name: inst.name.trim() }])
);

console.log(`Fetched ${currentBySlug.size} institutes from ${institutesUrl}`);

await db.transaction(async (tx) => {
	const existingList = await tx.query.colleges.findMany();
	const existingBySlug = new Map(existingList.map((c) => [c.slug, c]));

	let nextId = existingList.reduce((max, c) => Math.max(max, c.id), 0) + 1;

	const toDelete: number[] = [];
	for (const existing of existingList) {
		if (!currentBySlug.has(existing.slug)) {
			toDelete.push(existing.id);
		}
	}

	const toCreate: { id: number; slug: string; name: string; baseUrl: string }[] = [];
	const toUpdate: { id: number; name: string; baseUrl: string }[] = [];

	for (const [slug, inst] of currentBySlug) {
		const existing = existingBySlug.get(slug);
		if (existing == null) {
			toCreate.push({
				id: nextId++,
				slug,
				name: inst.name,
				baseUrl: ETLAB_API_BASE_URL
			});
		} else if (existing.baseUrl !== ETLAB_API_BASE_URL || existing.name !== inst.name) {
			toUpdate.push({
				id: existing.id,
				name: inst.name,
				baseUrl: ETLAB_API_BASE_URL
			});
		}
	}

	if (toDelete.length > 0) {
		await tx.delete(schema.colleges).where(inArray(schema.colleges.id, toDelete));
	}

	if (toCreate.length > 0) {
		await tx.insert(schema.colleges).values(toCreate).onConflictDoNothing();
	}

	await Promise.all(
		toUpdate.map((college) =>
			tx
				.update(schema.colleges)
				.set({
					name: college.name,
					baseUrl: college.baseUrl
				})
				.where(eq(schema.colleges.id, college.id))
		)
	);

	console.log(
		`Seeded colleges: ${toCreate.length} created, ${toUpdate.length} updated, ${toDelete.length} deleted`
	);
});

process.exit(0);
