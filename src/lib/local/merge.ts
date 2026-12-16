import { getNormalizedApiKeys, type GlanBackupPayload, type LocalNotebook, type LocalSettings } from "./types.ts";

/**
 * Pure two-way merge between local IndexedDB data and remote Google Drive backup.
 * Newer `updatedAt` wins per notebook (including `deletedAt` tombstones).
 */
export function mergeBackups(local: GlanBackupPayload, remote: GlanBackupPayload): GlanBackupPayload {
  const settings = mergeSettings(local.settings, remote.settings);

  const byId = new Map<string, LocalNotebook>();
  for (const nb of remote.notebooks || []) {
    if (nb && nb.id) byId.set(nb.id, nb);
  }
  for (const nb of local.notebooks || []) {
    if (!nb || !nb.id) continue;
    const existing = byId.get(nb.id);
    if (!existing) {
      byId.set(nb.id, nb);
    } else {
      const localTs = Math.max(nb.updatedAt || 0, nb.deletedAt || 0);
      const remoteTs = Math.max(existing.updatedAt || 0, existing.deletedAt || 0);
      if (localTs >= remoteTs) {
        byId.set(nb.id, nb);
      }
    }
  }

  return {
    version: 1,
    settings,
    notebooks: [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
  };
}

function mergeSettings(a: LocalSettings, b: LocalSettings): LocalSettings {
  const aTs = a?.updatedAt || 0;
  const bTs = b?.updatedAt || 0;
  const newer = aTs >= bTs ? a : b;
  const older = aTs >= bTs ? b : a;
  const newerKeys = getNormalizedApiKeys(newer);
  const keys = newerKeys.length > 0 ? newerKeys : getNormalizedApiKeys(older);
  return {
    apiKey: keys[0] || "",
    apiKeys: keys,
    models: {
      fast: newer.models?.fast || older.models?.fast || "",
      deep: newer.models?.deep || older.models?.deep || "",
      syllabus: newer.models?.syllabus || older.models?.syllabus || "",
    },
    updatedAt: Math.max(aTs, bTs),
  };
}
