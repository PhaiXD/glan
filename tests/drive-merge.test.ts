import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mergeBackups } from "../src/lib/local/merge.ts";
import type { GlanBackupPayload, LocalNotebook } from "../src/lib/local/types.ts";

function makeNb(id: string, title: string, updatedAt: number, deletedAt?: number): LocalNotebook {
  return {
    id,
    title,
    emoji: "📘",
    language: "en",
    syllabusStatus: "none",
    syllabusError: null,
    activeCheckpointId: null,
    sources: [],
    modules: [],
    checkpoints: [],
    activeCheck: null,
    messages: [],
    noteContent: "",
    boards: {},
    flashcards: [],
    quizzes: [],
    quizAttempts: [],
    createdAt: 100,
    updatedAt,
    deletedAt,
  };
}

describe("Google Drive two-way backup merge", () => {
  it("keeps the newer version of each notebook and preserves unique ones from both devices", () => {
    const local: GlanBackupPayload = {
      version: 1,
      settings: { apiKey: "local-key", models: { fast: "a", deep: "b", syllabus: "c" }, updatedAt: 200 },
      notebooks: [makeNb("n1", "Local Newer", 500), makeNb("n2", "Only Local", 300)],
    };
    const remote: GlanBackupPayload = {
      version: 1,
      settings: { apiKey: "remote-key", models: { fast: "x", deep: "y", syllabus: "z" }, updatedAt: 100 },
      notebooks: [makeNb("n1", "Remote Older", 400), makeNb("n3", "Only Remote", 350)],
    };

    const merged = mergeBackups(local, remote);
    assert.equal(merged.settings.apiKey, "local-key");
    assert.equal(merged.notebooks.length, 3);
    assert.equal(merged.notebooks.find((n) => n.id === "n1")?.title, "Local Newer");
    assert.equal(merged.notebooks.find((n) => n.id === "n2")?.title, "Only Local");
    assert.equal(merged.notebooks.find((n) => n.id === "n3")?.title, "Only Remote");
  });

  it("propagates deletions via newer tombstones", () => {
    const local: GlanBackupPayload = {
      version: 1,
      settings: { apiKey: "", models: { fast: "", deep: "", syllabus: "" }, updatedAt: 0 },
      notebooks: [makeNb("n1", "Old Title", 100)],
    };
    const remote: GlanBackupPayload = {
      version: 1,
      settings: { apiKey: "cloud-key", models: { fast: "f", deep: "d", syllabus: "s" }, updatedAt: 300 },
      notebooks: [makeNb("n1", "Old Title", 200, 200)],
    };

    const merged = mergeBackups(local, remote);
    assert.equal(merged.settings.apiKey, "cloud-key");
    assert.equal(merged.notebooks.find((n) => n.id === "n1")?.deletedAt, 200);
  });
});
