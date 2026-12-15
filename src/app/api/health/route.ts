import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export async function GET() {
  const rawUrl = (process.env.DATABASE_URL || "").trim();
  const hasToken = Boolean((process.env.DATABASE_AUTH_TOKEN || "").trim());
  const scheme = rawUrl ? rawUrl.split(":")[0] : "none";

  try {
    const db = await getDb();
    await db.run(sql`SELECT 1`);
    return NextResponse.json({
      ok: true,
      db: { configured: Boolean(rawUrl), scheme, hasToken, connected: true },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        db: { configured: Boolean(rawUrl), scheme, hasToken, connected: false },
        error: (err as Error)?.message || "Database connection failed",
      },
      { status: 500 },
    );
  }
}
