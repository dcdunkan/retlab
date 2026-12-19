import { env } from "$env/dynamic/private";
import * as schema from "$lib/server/schema";
import { upstashCache } from "drizzle-orm/cache/upstash";
import { drizzle } from "drizzle-orm/node-postgres";

if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

const cache =
	env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
		? upstashCache({
				url: env.UPSTASH_REDIS_REST_URL,
				token: env.UPSTASH_REDIS_REST_TOKEN,
				global: false,
				config: { ex: 60 }
			})
		: undefined;

const db = drizzle(env.DATABASE_URL, {
	...(cache ? { cache } : {}),
	schema: schema,
	casing: "snake_case"
});

export function sessionCacheTag(sessionId: schema.Session["id"]) {
	return `dz:s:${sessionId}`;
}

export { db, schema };
