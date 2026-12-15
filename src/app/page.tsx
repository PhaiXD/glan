import { desc, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { isPasscodeEnabled } from "@/lib/auth";
import { resolveGeminiConfig } from "@/lib/gemini/config";
import { NotebookGrid } from "@/components/home/NotebookGrid";
import type { NotebookSummary } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const db = await getDb();
  const rows = await db.select().from(schema.notebooks).orderBy(desc(schema.notebooks.updatedAt));

  const srcCounts = await db
    .select({ notebookId: schema.sources.notebookId, count: sql<number>`count(*)` })
    .from(schema.sources)
    .groupBy(schema.sources.notebookId);

  const cpStats = await db
    .select({
      notebookId: schema.checkpoints.notebookId,
      total: sql<number>`count(*)`,
      mastered: sql<number>`sum(case when ${schema.checkpoints.status} = 'mastered' then 1 else 0 end)`,
    })
    .from(schema.checkpoints)
    .groupBy(schema.checkpoints.notebookId);

  const srcMap = new Map(srcCounts.map((r) => [r.notebookId, Number(r.count)]));
  const cpMap = new Map(
    cpStats.map((r) => [r.notebookId, { total: Number(r.total), mastered: Number(r.mastered ?? 0) }]),
  );

  const notebooks: NotebookSummary[] = rows.map((nb) => {
    const cp = cpMap.get(nb.id) ?? { total: 0, mastered: 0 };
    return {
      id: nb.id,
      title: nb.title,
      emoji: nb.emoji,
      language: nb.language === "th" ? "th" : "en",
      syllabusStatus: nb.syllabusStatus as NotebookSummary["syllabusStatus"],
      sourceCount: srcMap.get(nb.id) ?? 0,
      masteredCount: cp.mastered,
      totalCheckpoints: cp.total,
      createdAt: nb.createdAt,
      updatedAt: nb.updatedAt,
    };
  });

  const geminiCfg = await resolveGeminiConfig();
  return (
    <NotebookGrid
      initial={notebooks}
      passcodeEnabled={isPasscodeEnabled()}
      initialHasKey={Boolean(geminiCfg.apiKey)}
    />
  );
}
