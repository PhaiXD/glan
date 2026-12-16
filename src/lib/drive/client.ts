"use client";

import type { GlanBackupPayload } from "@/lib/local/types";

const BACKUP_FILENAME = "glan-data.json";
const DRIVE_SCOPE =
  "https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile";

export interface GoogleUser {
  email: string;
  name?: string;
  picture?: string;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            prompt?: string;
            callback: (resp: TokenResponse) => void;
            error_callback?: (err: { message?: string; type?: string }) => void;
          }) => { requestAccessToken: (opts?: { prompt?: string }) => void };
          revoke?: (token: string, cb?: () => void) => void;
        };
      };
    };
  }
}

let gisLoadPromise: Promise<void> | null = null;

export function loadGisScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("Browser only"));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Sign-In script")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error("Failed to load Google Sign-In script"));
    };
    document.head.appendChild(script);
  });
  return gisLoadPromise;
}

export async function requestGoogleAccessToken(
  clientId: string,
  prompt: "" | "consent" | "select_account" = "select_account",
): Promise<{ accessToken: string; expiresAt: number }> {
  await loadGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error("Google Identity Services unavailable");

  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || "Google sign-in cancelled"));
          return;
        }
        const expiresIn = Number(resp.expires_in || 3500);
        resolve({
          accessToken: resp.access_token,
          expiresAt: Date.now() + (expiresIn - 60) * 1000,
        });
      },
      error_callback: (err) => {
        reject(new Error(err?.message || err?.type || "Google sign-in popup closed"));
      },
    });
    client.requestAccessToken({ prompt });
  });
}

export async function fetchGoogleUser(accessToken: string): Promise<GoogleUser> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error("Could not read Google account profile");
  const j = await res.json();
  return { email: j.email || "", name: j.name, picture: j.picture };
}

async function findAppDataFileId(accessToken: string): Promise<string | null> {
  const url =
    "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id,name,modifiedTime)&q=" +
    encodeURIComponent(`name='${BACKUP_FILENAME}' and trashed=false`);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("TOKEN_EXPIRED");
    throw new Error(`Google Drive list failed (${res.status})`);
  }
  const body = (await res.json()) as { files?: { id: string }[] };
  return body.files?.[0]?.id ?? null;
}

export async function readDriveBackup(
  accessToken: string,
): Promise<{ fileId: string | null; payload: GlanBackupPayload | null }> {
  const fileId = await findAppDataFileId(accessToken);
  if (!fileId) return { fileId: null, payload: null };

  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("TOKEN_EXPIRED");
    throw new Error(`Google Drive read failed (${res.status})`);
  }
  const text = await res.text();
  try {
    const payload = JSON.parse(text) as GlanBackupPayload;
    return { fileId, payload };
  } catch {
    return { fileId, payload: null };
  }
}

export async function writeDriveBackup(
  accessToken: string,
  payload: GlanBackupPayload,
  existingFileId: string | null,
): Promise<string> {
  const json = JSON.stringify(payload);

  if (existingFileId) {
    const res = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: json,
      },
    );
    if (!res.ok) {
      if (res.status === 401) throw new Error("TOKEN_EXPIRED");
      throw new Error(`Google Drive update failed (${res.status})`);
    }
    return existingFileId;
  }

  // Create new file inside hidden appDataFolder using multipart upload
  const boundary = "glan_boundary_" + Math.random().toString(36).slice(2);
  const metadata = JSON.stringify({
    name: BACKUP_FILENAME,
    parents: ["appDataFolder"],
    mimeType: "application/json",
  });
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${json}\r\n` +
    `--${boundary}--`;

  const res = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("TOKEN_EXPIRED");
    throw new Error(`Google Drive create failed (${res.status})`);
  }
  const created = (await res.json()) as { id: string };
  return created.id;
}
