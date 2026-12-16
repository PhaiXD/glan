import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Seals hidden Socratic grading data (masteryCriteria, expectedAnswer, rubric)
 * using AES-256-GCM so it can live safely in IndexedDB / Google Drive without
 * the browser/student being able to read or tamper with it.
 */
function getSealKey(): Buffer {
  const secret =
    process.env.SEAL_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.VERCEL_PROJECT_ID ||
    "glan-local-seal-key-v1";
  return createHash("sha256").update(secret).digest();
}

export function sealPayload<T extends object>(payload: T): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getSealKey(), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function unsealPayload<T>(token: string): T | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 28) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const data = raw.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", getSealKey(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    return JSON.parse(out) as T;
  } catch {
    return null;
  }
}

export interface SealedCheckSecret {
  checkpointId: string;
  purpose: "gate" | "testout" | "review";
  question: string;
  expectedAnswer: string;
  rubric: string;
  masteryCriteria: string;
}

export interface SealedMasterySecret {
  masteryCriteria: string;
}
