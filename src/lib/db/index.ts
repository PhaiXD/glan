import { createClient, type Client } from "@libsql/client/web";
import { drizzle } from "drizzle-orm/libsql/web";
import * as schema from "./schema";
import { BOOTSTRAP_SQL } from "./bootstrap";

type DB = ReturnType<typeof drizzle<typeof schema>>;

const g = globalThis as unknown as {
  __glanDb?: DB;
  __glanClient?: Client;
  __glanReady?: Promise<void>;
};

function initClient(): { client: Client; db: DB } {
  const url = (process.env.DATABASE_URL || "").trim();
  const authToken = (process.env.DATABASE_AUTH_TOKEN || "").trim() || undefined;

  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Add your Turso libsql:// URL and DATABASE_AUTH_TOKEN to Environment Variables and redeploy.",
    );
  }

  const client = createClient({ url, authToken });
  const db = drizzle(client, { schema });
  return { client, db };
}

/** Returns a ready-to-use database (creates tables on first use). */
export async function getDb(): Promise<DB> {
  if (!g.__glanReady) {
    g.__glanReady = (async () => {
      if (!g.__glanClient || !g.__glanDb) {
        const { client, db } = initClient();
        g.__glanClient = client;
        g.__glanDb = db;
      }
      await g.__glanClient.batch(BOOTSTRAP_SQL, "write");
    })().catch((e) => {
      g.__glanReady = undefined;
      g.__glanClient = undefined;
      g.__glanDb = undefined;
      throw e;
    });
  }
  await g.__glanReady;
  return g.__glanDb!;
}

export { schema };
