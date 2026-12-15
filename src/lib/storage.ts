import { put, del } from "@vercel/blob";
import fs from "node:fs/promises";
import path from "node:path";

const LOCAL_ROOT = path.resolve("./data/uploads");

export function isBlobEnabled(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._\-\u0E00-\u0E7F]/g, "_").slice(0, 100) || "file";
}

export async function saveUploadedFile(opts: {
  notebookId: string;
  sourceId: string;
  filename: string;
  mime: string;
  buffer: Buffer;
}): Promise<string> {
  const safe = sanitizeFilename(opts.filename);
  const rel = `${opts.notebookId}/${opts.sourceId}-${safe}`;

  if (isBlobEnabled()) {
    const blob = await put(`glan/${rel}`, opts.buffer, {
      access: "public",
      contentType: opts.mime,
      addRandomSuffix: true,
    });
    return blob.url;
  }

  const dest = path.join(LOCAL_ROOT, rel);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, opts.buffer);
  return `local://${rel}`;
}

export async function readStoredFile(storageUrl: string): Promise<Buffer> {
  if (storageUrl.startsWith("local://")) {
    const rel = storageUrl.slice("local://".length);
    const full = path.resolve(LOCAL_ROOT, rel);
    if (!full.startsWith(LOCAL_ROOT)) throw new Error("Invalid storage path");
    return fs.readFile(full);
  }
  const res = await fetch(storageUrl);
  if (!res.ok) throw new Error(`Failed to fetch stored file (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

export async function deleteStoredFile(storageUrl: string | null): Promise<void> {
  if (!storageUrl) return;
  try {
    if (storageUrl.startsWith("local://")) {
      const rel = storageUrl.slice("local://".length);
      const full = path.resolve(LOCAL_ROOT, rel);
      if (full.startsWith(LOCAL_ROOT)) await fs.unlink(full).catch(() => {});
      return;
    }
    if (isBlobEnabled()) {
      await del(storageUrl).catch(() => {});
    }
  } catch {
    // Best-effort cleanup
  }
}
