import { useSyncExternalStore } from 'react';

/**
 * Device-wise player identity for REC 3D / REC RUN.
 *
 * No accounts, no email, no passwords: the browser generates a stable
 * device id on first visit and the player claims a display name exactly
 * once. The name is then locked to that device id — there is intentionally
 * no rename path in the app (clearing site data is the only reset).
 *
 * Runs are stored locally on the device and best-effort synced to
 * `/api/stats` (Vercel + Upstash KV in production); the leaderboard merges
 * whatever the API returns with this device's own runs.
 */

export interface PlayerIdentity {
  name: string;
  deviceId: string;
  claimedAt: number;
}

export interface RunRecord {
  deviceId: string;
  name: string;
  score: number;
  distance: number;
  coins: number;
  chapter: number;
  ts: number;
}

const DEVICE_KEY = 'rec3d:device-id';
const PLAYER_KEY = 'rec3d:player';
const RUNS_KEY = 'rec3d:runs';
const DISMISSED_KEY = 'rec3d:onboarding-dismissed';
const PLAYER_EVENT = 'rec3d:player-changed';
const MAX_LOCAL_RUNS = 120;
export const PLAYER_NAME_MAX = 24;

let memoryDeviceId: string | null = null;
let cachedPlayer: PlayerIdentity | null | undefined = undefined;

function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function makeId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    // Fall through to the manual id below.
  }
  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stable per-browser device id. Generated once, then persisted. */
export function getDeviceId(): string {
  const stored = storageGet(DEVICE_KEY);
  if (stored) {
    memoryDeviceId = stored;
    return stored;
  }
  if (memoryDeviceId) return memoryDeviceId;
  memoryDeviceId = makeId();
  storageSet(DEVICE_KEY, memoryDeviceId);
  return memoryDeviceId;
}

export function shortDeviceId(deviceId: string): string {
  return deviceId.replace(/-/g, '').slice(0, 6).toUpperCase();
}

export type NameValidation = { ok: true; name: string } | { ok: false; error: string };

export function validatePlayerName(raw: string): NameValidation {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < 2) return { ok: false, error: 'Use at least 2 characters.' };
  if (name.length > PLAYER_NAME_MAX) return { ok: false, error: `Keep it under ${PLAYER_NAME_MAX} characters.` };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'’-]*$/u.test(name)) {
    return { ok: false, error: 'Letters, numbers, spaces, dots and dashes only.' };
  }
  return { ok: true, name };
}

export function getPlayer(): PlayerIdentity | null {
  if (cachedPlayer !== undefined) return cachedPlayer;
  const raw = storageGet(PLAYER_KEY);
  if (!raw) {
    cachedPlayer = null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PlayerIdentity>;
    if (typeof parsed.name === 'string' && parsed.name.length >= 2 && typeof parsed.deviceId === 'string') {
      cachedPlayer = {
        name: parsed.name,
        deviceId: parsed.deviceId,
        claimedAt: typeof parsed.claimedAt === 'number' ? parsed.claimedAt : 0,
      };
      return cachedPlayer;
    }
  } catch {
    // Corrupt entry — treat as unclaimed below.
  }
  cachedPlayer = null;
  return null;
}

/**
 * Claims the one-and-only runner name for this device. Throws if a name is
 * already locked — by design there is no rename flow anywhere in the app.
 */
export function claimName(rawName: string): PlayerIdentity {
  const existing = getPlayer();
  if (existing) throw new Error('This device already has a locked runner name.');
  const validation = validatePlayerName(rawName);
  if (!validation.ok) throw new Error(validation.error);
  const identity: PlayerIdentity = {
    name: validation.name,
    deviceId: getDeviceId(),
    claimedAt: Date.now(),
  };
  storageSet(PLAYER_KEY, JSON.stringify(identity));
  cachedPlayer = identity;
  window.dispatchEvent(new Event(PLAYER_EVENT));
  return identity;
}

export function isOnboardingDismissed(): boolean {
  return storageGet(DISMISSED_KEY) === '1';
}

export function dismissOnboarding(): void {
  storageSet(DISMISSED_KEY, '1');
  window.dispatchEvent(new Event(PLAYER_EVENT));
}

function subscribePlayer(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(PLAYER_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(PLAYER_EVENT, onChange);
  };
}

function getPlayerSnapshot(): PlayerIdentity | null {
  // Storage events from other tabs must invalidate the module cache.
  const raw = storageGet(PLAYER_KEY);
  if (cachedPlayer !== undefined && cachedPlayer === null && raw) cachedPlayer = undefined;
  return getPlayer();
}

/** Reactive player identity (null while unclaimed). */
export function usePlayer(): PlayerIdentity | null {
  return useSyncExternalStore(subscribePlayer, getPlayerSnapshot, () => null);
}

/* ------------------------------- run records ------------------------------- */

function isRunRecord(value: unknown): value is RunRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.deviceId === 'string' &&
    typeof r.name === 'string' &&
    typeof r.score === 'number' &&
    typeof r.distance === 'number' &&
    typeof r.coins === 'number'
  );
}

export function getLocalRuns(): RunRecord[] {
  const raw = storageGet(RUNS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRunRecord).sort((a, b) => b.score - a.score);
  } catch {
    return [];
  }
}

export function recordLocalRun(entry: RunRecord): RunRecord[] {
  const runs = [...getLocalRuns(), entry]
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_LOCAL_RUNS)
    .sort((a, b) => b.score - a.score);
  storageSet(RUNS_KEY, JSON.stringify(runs));
  return runs;
}

/** Records a finished run locally and best-effort syncs it to the global board. */
export function submitRun(entry: RunRecord): void {
  recordLocalRun(entry);
  try {
    void fetch('/api/stats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'run', ...entry }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Offline / static hosting — the local record above still stands.
  }
}

/** Fetches the global leaderboard, or null when no API is reachable (dev/static). */
export async function fetchLeaderboard(limit = 50): Promise<RunRecord[] | null> {
  try {
    const res = await fetch(`/api/stats?board=leaderboard&limit=${limit}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { entries?: unknown };
    if (!Array.isArray(data.entries)) return null;
    return data.entries.filter(isRunRecord).sort((a, b) => b.score - a.score);
  } catch {
    return null;
  }
}

/** Global entries with this device's runs merged in (deduped by score+ts). */
export function mergeLeaderboard(global: RunRecord[], local: RunRecord[]): RunRecord[] {
  const seen = new Set(global.map((e) => `${e.deviceId}:${e.ts}:${e.score}`));
  const merged = [...global];
  for (const entry of local) {
    const key = `${entry.deviceId}:${entry.ts}:${entry.score}`;
    if (!seen.has(key)) merged.push(entry);
  }
  return merged.sort((a, b) => b.score - a.score);
}
