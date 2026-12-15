import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";
import { BOOTSTRAP_SQL } from "./bootstrap";

type DB = LibSQLDatabase<typeof schema>;

const g = globalThis as unknown as { __glanDb?: DB; __glanClient?: Client; __glanReady?: Promise<void> };

function makeClient(): Client {
  const url = process.env.DATABASE_URL || "file:./data/glan.db";
  if (url.startsWith("file:")) {
    const filePath = url.slice("file:".length);
    fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  }
  return createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN || undefined });
}

/** Returns a ready-to-use database (creates tables on first use). */
export async function getDb(): Promise<DB> {
  if (!g.__glanClient) {
    g.__glanClient = makeClient();
    g.__glanDb = drizzle(g.__glanClient, { schema });
  }
  if (!g.__glanReady) {
    const client = g.__glanClient;
    g.__glanReady = (async () => {
      for (const stmt of BOOTSTRAP_SQL) await client.execute(stmt);
    })().catch((e) => {
      g.__glanReady = undefined;
      throw e;
    });
  }
  await g.__glanReady;
  return g.__glanDb!;
}

export { schema };
