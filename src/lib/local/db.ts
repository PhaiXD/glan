"use client";

import {
  DEFAULT_LOCAL_MODELS,
  getNormalizedApiKeys,
  type GlanBackupPayload,
  type LocalNotebook,
  type LocalSettings,
} from "./types";

const DB_NAME = "glan_local_v1";
const DB_VERSION = 1;
const STORE_META = "meta";
const STORE_NOTEBOOKS = "notebooks";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_NOTEBOOKS)) {
        db.createObjectStore(STORE_NOTEBOOKS, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function clientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function defaultSettings(): LocalSettings {
  return {
    apiKey: "",
    apiKeys: [],
    models: { ...DEFAULT_LOCAL_MODELS },
    updatedAt: 0,
  };
}

export async function getLocalSettings(): Promise<LocalSettings> {
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readonly");
  const row = await txPromise(tx.objectStore(STORE_META).get("settings"));
  if (!row) return defaultSettings();
  const keys = getNormalizedApiKeys(row);
  return {
    apiKey: keys[0] || "",
    apiKeys: keys,
    models: {
      fast: row.models?.fast || DEFAULT_LOCAL_MODELS.fast,
      deep: row.models?.deep || DEFAULT_LOCAL_MODELS.deep,
      syllabus: row.models?.syllabus || DEFAULT_LOCAL_MODELS.syllabus,
    },
    updatedAt: Number(row.updatedAt || 0),
  };
}

export async function saveLocalSettings(patch: Partial<LocalSettings>): Promise<LocalSettings> {
  const cur = await getLocalSettings();
  const nextKeys =
    patch.apiKeys !== undefined
      ? getNormalizedApiKeys({ apiKey: "", apiKeys: patch.apiKeys })
      : patch.apiKey !== undefined
        ? getNormalizedApiKeys({ apiKey: patch.apiKey, apiKeys: [] })
        : getNormalizedApiKeys(cur);
  const next: LocalSettings = {
    apiKey: nextKeys[0] || "",
    apiKeys: nextKeys,
    models: {
      fast: patch.models?.fast ?? cur.models.fast,
      deep: patch.models?.deep ?? cur.models.deep,
      syllabus: patch.models?.syllabus ?? cur.models.syllabus,
    },
    updatedAt: patch.updatedAt ?? Date.now(),
  };
  const db = await openDb();
  const tx = db.transaction(STORE_META, "readwrite");
  await txPromise(tx.objectStore(STORE_META).put({ id: "settings", ...next }));
  notifyChanged();
  return next;
}

export async function listLocalNotebooks(includeDeleted = false): Promise<LocalNotebook[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTEBOOKS, "readonly");
  const rows = (await txPromise(tx.objectStore(STORE_NOTEBOOKS).getAll())) as LocalNotebook[];
  return rows
    .filter((n) => includeDeleted || !n.deletedAt)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getLocalNotebook(id: string): Promise<LocalNotebook | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTEBOOKS, "readonly");
  const row = (await txPromise(tx.objectStore(STORE_NOTEBOOKS).get(id))) as LocalNotebook | undefined;
  if (!row || row.deletedAt) return null;
  return row;
}

export async function saveLocalNotebook(nb: LocalNotebook): Promise<LocalNotebook> {
  const stamped: LocalNotebook = { ...nb, updatedAt: Date.now() };
  const db = await openDb();
  const tx = db.transaction(STORE_NOTEBOOKS, "readwrite");
  await txPromise(tx.objectStore(STORE_NOTEBOOKS).put(stamped));
  notifyChanged();
  return stamped;
}

export async function createLocalNotebook(opts: {
  title: string;
  emoji: string;
  language: "en" | "th";
}): Promise<LocalNotebook> {
  const now = Date.now();
  const nb: LocalNotebook = {
    id: clientId(),
    title: opts.title,
    emoji: opts.emoji,
    language: opts.language,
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
    createdAt: now,
    updatedAt: now,
  };
  return saveLocalNotebook(nb);
}

/** Soft-delete with tombstone so deletion syncs cleanly across devices via Google Drive. */
export async function deleteLocalNotebook(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NOTEBOOKS, "readwrite");
  const store = tx.objectStore(STORE_NOTEBOOKS);
  const existing = (await txPromise(store.get(id))) as LocalNotebook | undefined;
  if (!existing) return;
  const now = Date.now();
  await txPromise(
    store.put({
      ...existing,
      sources: [],
      messages: [],
      boards: {},
      flashcards: [],
      quizzes: [],
      quizAttempts: [],
      deletedAt: now,
      updatedAt: now,
    }),
  );
  notifyChanged();
}

export async function exportBackupPayload(): Promise<GlanBackupPayload> {
  const [settings, notebooks] = await Promise.all([getLocalSettings(), listLocalNotebooks(true)]);
  return { version: 1, settings, notebooks };
}

export async function replaceWithMergedBackup(payload: GlanBackupPayload): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([STORE_META, STORE_NOTEBOOKS], "readwrite");
  const metaStore = tx.objectStore(STORE_META);
  const nbStore = tx.objectStore(STORE_NOTEBOOKS);

  metaStore.put({ id: "settings", ...payload.settings });
  for (const nb of payload.notebooks) {
    nbStore.put(nb);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("glan:remote-merged"));
  }
}

function notifyChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("glan:local-changed"));
  }
}
