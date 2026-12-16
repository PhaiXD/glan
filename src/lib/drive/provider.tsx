"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { exportBackupPayload, replaceWithMergedBackup } from "@/lib/local/db";
import { mergeBackups } from "@/lib/local/merge";
import {
  fetchGoogleUser,
  readDriveBackup,
  requestGoogleAccessToken,
  writeDriveBackup,
  type GoogleUser,
} from "./client";

const SESSION_STORAGE_KEY = "glan_google_session_v1";

type SyncState = "idle" | "syncing" | "synced" | "error";

interface StoredSession {
  accessToken: string;
  expiresAt: number;
  user: GoogleUser;
}

interface DriveCtx {
  googleConfigured: boolean;
  user: GoogleUser | null;
  syncState: SyncState;
  lastSyncedAt: number | null;
  syncError: string;
  signIn: () => Promise<void>;
  signOut: () => void;
  syncNow: () => Promise<void>;
}

const DriveContext = createContext<DriveCtx | null>(null);

export function DriveProvider({
  clientId: serverClientId = "",
  children,
}: {
  clientId?: string;
  children: React.ReactNode;
}) {
  const clientId = (serverClientId || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "").trim();
  const googleConfigured = Boolean(clientId);

  const [user, setUser] = useState<GoogleUser | null>(null);
  const [syncState, setSyncState] = useState<SyncState>("idle");
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState("");

  const tokenRef = useRef<string | null>(null);
  const expiresAtRef = useRef<number>(0);
  const fileIdRef = useRef<string | null>(null);
  const syncingRef = useRef(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const performSync = useCallback(async (accessToken: string) => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncState("syncing");
    setSyncError("");
    try {
      const local = await exportBackupPayload();
      const { fileId, payload: remote } = await readDriveBackup(accessToken);
      const merged = remote ? mergeBackups(local, remote) : local;

      // Apply merged data locally if remote had newer info
      if (remote) {
        await replaceWithMergedBackup(merged);
      }
      const savedId = await writeDriveBackup(accessToken, merged, fileId || fileIdRef.current);
      fileIdRef.current = savedId;
      setLastSyncedAt(Date.now());
      setSyncState("synced");
    } catch (e) {
      const msg = (e as Error)?.message || "Sync failed";
      if (msg === "TOKEN_EXPIRED") {
        tokenRef.current = null;
        expiresAtRef.current = 0;
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        setUser(null);
        setSyncState("idle");
        setSyncError("Google session expired — tap Sign in to sync again.");
      } else {
        setSyncState("error");
        setSyncError(msg);
      }
    } finally {
      syncingRef.current = false;
    }
  }, []);

  // Restore active Google token within the same browser session
  useEffect(() => {
    if (!googleConfigured) return;
    let active = true;
    const t0 = setTimeout(() => {
      if (!active) return;
      try {
        const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as StoredSession;
        if (parsed.accessToken && parsed.expiresAt > Date.now()) {
          tokenRef.current = parsed.accessToken;
          expiresAtRef.current = parsed.expiresAt;
          setUser(parsed.user);
          void performSync(parsed.accessToken);
        } else {
          sessionStorage.removeItem(SESSION_STORAGE_KEY);
        }
      } catch {
        // Ignore corrupt session
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(t0);
    };
  }, [googleConfigured, performSync]);

  // Auto-sync to Google Drive whenever IndexedDB changes (debounced 2s)
  useEffect(() => {
    function onLocalChange() {
      if (!tokenRef.current || expiresAtRef.current <= Date.now()) return;
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        if (tokenRef.current) void performSync(tokenRef.current);
      }, 2000);
    }
    window.addEventListener("glan:local-changed", onLocalChange);
    return () => {
      window.removeEventListener("glan:local-changed", onLocalChange);
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [performSync]);

  const signIn = useCallback(async () => {
    if (!clientId) {
      setSyncError("NEXT_PUBLIC_GOOGLE_CLIENT_ID is not configured yet.");
      return;
    }
    setSyncError("");
    try {
      const { accessToken, expiresAt } = await requestGoogleAccessToken(clientId, "select_account");
      const profile = await fetchGoogleUser(accessToken);
      tokenRef.current = accessToken;
      expiresAtRef.current = expiresAt;
      setUser(profile);
      sessionStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ accessToken, expiresAt, user: profile } satisfies StoredSession),
      );
      await performSync(accessToken);
    } catch (e) {
      setSyncError((e as Error)?.message || "Google sign-in failed");
    }
  }, [clientId, performSync]);

  const signOut = useCallback(() => {
    const tok = tokenRef.current;
    tokenRef.current = null;
    expiresAtRef.current = 0;
    fileIdRef.current = null;
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    setUser(null);
    setSyncState("idle");
    setSyncError("");
    if (tok) window.google?.accounts?.oauth2?.revoke?.(tok);
  }, []);

  const syncNow = useCallback(async () => {
    if (!tokenRef.current || expiresAtRef.current <= Date.now()) {
      await signIn();
      return;
    }
    await performSync(tokenRef.current);
  }, [performSync, signIn]);

  const value = useMemo<DriveCtx>(
    () => ({
      googleConfigured,
      user,
      syncState,
      lastSyncedAt,
      syncError,
      signIn,
      signOut,
      syncNow,
    }),
    [googleConfigured, user, syncState, lastSyncedAt, syncError, signIn, signOut, syncNow],
  );

  return <DriveContext.Provider value={value}>{children}</DriveContext.Provider>;
}

export function useDrive() {
  const ctx = useContext(DriveContext);
  if (!ctx) throw new Error("useDrive must be used inside DriveProvider");
  return ctx;
}
