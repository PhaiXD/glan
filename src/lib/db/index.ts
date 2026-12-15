import type { Client } from "@libsql/client/web";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";
import { BOOTSTRAP_SQL } from "./bootstrap";

type DB = LibSQLDatabase<typeof schema>;

const g = globalThis as unknown as {
  __glanDb?: DB;
  __glanClient?: Client;
  __glanReady?: Promise<void>;
};

async function initClient(): Promise<{ client: Client; db: DB }> {
  const rawUrl = (process.env.DATABASE_URL || "").trim();
  const authToken = (process.env.DATABASE_AUTH_TOKEN || "").trim() || undefined;

  // On Vercel, a missing DATABASE_URL cannot fall back to a local read-only filesystem.
  if (!rawUrl && process.env.VERCEL) {
    throw new Error(
      "DATABASE_URL is not set in Vercel Environment Variables. Add your Turso libsql:// URL and DATABASE_AUTH_TOKEN, then redeploy.",
    );
  }

  const url = rawUrl || "file:./data/glan.db";

  // Remote Turso URLs (libsql://, https://, http://, wss://) use the 100% pure-JS web client —
  // zero native .node binaries, works reliably on every Vercel Serverless/Linux deployment.
  if (!url.startsWith("file:")) {
    const { createClient } = await import("@libsql/client/web");
    const { drizzle } = await import("drizzle-orm/libsql/web");
    const client = createClient({ url, authToken });
    const db = drizzle(client, { schema }) as unknown as DB;
    return { client, db };
  }

  // Local SQLite file fallback for offline development
  const fs = await import("node:fs");
  const path = await import("node:path");
  const filePath = url.slice("file:".length);
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  const client = createClient({ url, authToken }) as unknown as Client;
  const db = drizzle(client as never, { schema });
  return { client, db };
}

/** Returns a ready-to-use database (creates tables on first use). */
export async function getDb(): Promise<DB> {
  if (!g.__glanReady) {
    g.__glanReady = (async () => {
      if (!g.__glanClient || !g.__glanDb) {
        const { client, db } = await initClient();
        g.__glanClient = client;
        g.__glanDb = db;
      }
      if (typeof g.__glanClient.batch === "function") {
        await g.__glanClient.batch(BOOTSTRAP_SQL, "write");
      } else {
        for (const stmt of BOOTSTRAP_SQL) {
          await g.__glanClient.execute(stmt);
        }
      }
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
