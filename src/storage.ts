// Local persistence in IndexedDB (projects + settings). Falls back to memory when IndexedDB
// is unavailable (private mode on some browsers), so the app still works for the session.
import type { DocumentModel } from "./model/types";
import { DEFAULT_FAVORITES, type FilamentProfile } from "./model/profiles";

const DB_NAME = "dao-cao-3d";
const DB_VERSION = 2;

/** Default extra clearance of external threads (% of the diameter), and the revision of the thread-fit defaults (a lower stored one is brought up to date). */
export const DEFAULT_THREAD_PCT = 0.2;
export const FIT_REV = 2;

export interface ProjectSummary { id: string; name: string; updatedAt: number; featureCount: number }
export interface UserSettings {
  lastProjectId: string | null;
  /** Projects open in parallel (tabs), in order. */
  openProjects: string[];
  favorites: string[];
  lastFilamentId: string | null;
  customFilaments: FilamentProfile[];
  stlTolerance: number;
  /** ISO 965 tolerance positions used for new threads: external (h g f e) and internal (H G). */
  threadFit: { ext: string; int: string };
  /** Extra clearance of external threads as a percentage of the nominal diameter (new threads). */
  threadPct: number;
  /** Revision of the thread-fit defaults this record was written with. */
  fitRev?: number;
  /** Per filament id: user-typed clearances in mm ("pass" = screw clearance hole, "tap" = tapped-hole correction). Never pre-filled. */
  clearances: Record<string, Record<string, number>>;
}
export const DEFAULT_SETTINGS: UserSettings = {
  lastProjectId: null, openProjects: [], favorites: DEFAULT_FAVORITES, lastFilamentId: null, customFilaments: [], stlTolerance: 0.05, threadFit: { ext: "h", int: "H" }, threadPct: DEFAULT_THREAD_PCT, fitRev: FIT_REV, clearances: {},
};

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memProjects = new Map<string, DocumentModel>();
let memSettings: UserSettings = { ...DEFAULT_SETTINGS };

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
        // rolling safety copies of the projects (keys "<projectId>:<time>", so one key range gives a project's copies)
        if (!db.objectStoreNames.contains("backups")) db.createObjectStore("backups", { keyPath: "key" });
      };
      req.onsuccess = () => {
        const db = req.result;
        // another tab upgrading the database, or the browser closing it: let go, reopen on the next use
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve) => {
        if (!db) return resolve(undefined);
        try {
          const t = db.transaction(store, mode);
          const r = fn(t.objectStore(store));
          // a write counts only once the transaction has committed
          if (mode === "readwrite") t.oncomplete = () => resolve(r.result);
          else r.onsuccess = () => resolve(r.result);
          r.onerror = () => resolve(undefined);
          t.onabort = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

// ----------------------------------------------------------------- write queue --

/** All writes go through one queue: two saves in flight can no longer overtake each other, and a settings update never reads a stale copy. */
let chain: Promise<unknown> = Promise.resolve();
function queued<T>(fn: () => Promise<T>): Promise<T> {
  const r = chain.then(fn, fn);
  chain = r.catch(() => undefined);
  return r;
}

// -------------------------------------------------------------------- backups --

/** A safety copy of the previous version is kept at most this often, and this many copies per project. */
export const BACKUP_EVERY_MS = 5 * 60_000;
export const BACKUP_KEEP = 8;

export type BackupReason = "interval" | "conflict" | "manual";
export interface BackupInfo { key: string; ts: number; reason: BackupReason; name: string; featureCount: number }
interface BackupRecord { key: string; id: string; ts: number; reason: BackupReason; doc: DocumentModel }

const backupKey = (id: string, ts: number) => `${id}:${String(ts).padStart(15, "0")}`;
const backupRange = (id: string) => IDBKeyRange.bound(`${id}:`, `${id}:\uffff`);
const keyTime = (key: string) => Number(key.slice(key.lastIndexOf(":") + 1)) || 0;

/** Shallow sanity check of a stored project: enough to refuse a truncated or foreign record. */
export function isUsableDoc(d: unknown): d is DocumentModel {
  const x = d as Partial<DocumentModel> | null | undefined;
  return !!x && typeof x === "object" && typeof x.id === "string" && x.id !== "" && typeof x.name === "string"
    && Array.isArray(x.features) && x.features.every((f) => !!f && typeof f === "object" && typeof (f as { id?: unknown }).id === "string" && typeof (f as { kind?: unknown }).kind === "string");
}

/** Whether the version about to be overwritten deserves a safety copy, and why. */
export function backupReason(prev: DocumentModel | undefined, next: DocumentModel, lastBackupTs: number, now: number, force = false): BackupReason | null {
  if (!prev || !isUsableDoc(prev) || prev.updatedAt === next.updatedAt && prev.features.length === next.features.length) return null;
  if (!prev.features.length && !(prev.variables ?? []).length) return null; // nothing worth keeping
  if (force) return "manual";
  if (prev.updatedAt > next.updatedAt) return "conflict"; // the stored copy is newer than ours: written by another tab
  return now - lastBackupTs >= BACKUP_EVERY_MS ? "interval" : null;
}

/** Keys of the oldest copies beyond `keep`. */
export function backupsToPrune(keys: string[], keep = BACKUP_KEEP): string[] {
  return [...keys].sort().slice(0, Math.max(0, keys.length - keep));
}

/**
 * Saves a project. Resolves true only when the browser reports the transaction as committed (not merely queued),
 * after having kept a safety copy of the version it replaces when that is due.
 */
export function saveProject(doc: DocumentModel, opts: { force?: boolean } = {}): Promise<boolean> {
  memProjects.set(doc.id, doc);
  return queued(async () => {
    const db = await openDb();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const t = db.transaction(["projects", "backups"], "readwrite");
        const ps = t.objectStore("projects");
        const bs = t.objectStore("backups");
        t.oncomplete = () => resolve(true);
        t.onabort = () => resolve(false);
        t.onerror = () => resolve(false);
        const g = ps.get(doc.id);
        g.onsuccess = () => {
          const prev = g.result as DocumentModel | undefined;
          const k = bs.getAllKeys(backupRange(doc.id));
          k.onsuccess = () => {
            const keys = (k.result as string[]).slice().sort();
            const now = Date.now();
            const reason = backupReason(prev, doc, keys.length ? keyTime(keys[keys.length - 1]) : 0, now, opts.force);
            if (reason && prev) {
              const rec: BackupRecord = { key: backupKey(doc.id, now), id: doc.id, ts: now, reason, doc: prev };
              bs.put(rec);
              keys.push(rec.key);
            }
            for (const old of backupsToPrune(keys)) bs.delete(old);
            ps.put(doc);
          };
        };
      } catch {
        resolve(false);
      }
    });
  });
}

/** The newest usable copy of a project: the stored record, or when that is damaged, the newest valid safety copy. */
export async function loadProjectSafe(id: string): Promise<{ doc: DocumentModel; recoveredAt?: number } | null> {
  const r = await tx<DocumentModel>("projects", "readonly", (s) => s.get(id));
  if (isUsableDoc(r)) return { doc: r };
  const mem = memProjects.get(id);
  const copies = await listBackups(id, true);
  const good = copies.find((c) => isUsableDoc(c.doc));
  if (good && (r !== undefined || !mem)) return { doc: good.doc, recoveredAt: good.ts };
  return mem ? { doc: mem } : null;
}

export async function loadProject(id: string): Promise<DocumentModel | null> {
  return (await loadProjectSafe(id))?.doc ?? null;
}

async function listBackups(id: string, withDocs: true): Promise<BackupRecord[]>;
async function listBackups(id: string): Promise<BackupInfo[]>;
async function listBackups(id: string, withDocs = false): Promise<BackupRecord[] | BackupInfo[]> {
  const all = (await tx<BackupRecord[]>("backups", "readonly", (s) => s.getAll(backupRange(id)))) ?? [];
  const sorted = all.filter((r) => r && typeof r.key === "string").sort((a, b) => b.ts - a.ts);
  if (withDocs) return sorted;
  return sorted.filter((r) => isUsableDoc(r.doc)).map((r) => ({ key: r.key, ts: r.ts, reason: r.reason, name: r.doc.name, featureCount: r.doc.features.length }));
}
export { listBackups };

export async function loadBackup(key: string): Promise<DocumentModel | null> {
  const r = await tx<BackupRecord>("backups", "readonly", (s) => s.get(key));
  return r && isUsableDoc(r.doc) ? r.doc : null;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = ((await tx<DocumentModel[]>("projects", "readonly", (s) => s.getAll())) ?? [...memProjects.values()]).filter(isUsableDoc);
  return all
    .map((d) => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, featureCount: d.features.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function deleteProject(id: string): Promise<void> {
  memProjects.delete(id);
  return queued(async () => {
    await tx("projects", "readwrite", (s) => s.delete(id));
    await tx("backups", "readwrite", (s) => s.delete(backupRange(id)));
    await tx("kv", "readwrite", (s) => s.delete(`draft:${id}`));
  });
}

// --------------------------------------------------------------------- drafts --

/** Work in progress of an open operation: kept apart from the project so that an unfinished edit never replaces a finished one. */
export function saveDraft(doc: DocumentModel): Promise<boolean> {
  return queued(async () => (await tx("kv", "readwrite", (s) => s.put(doc, `draft:${doc.id}`))) !== undefined);
}
export async function loadDraft(id: string): Promise<DocumentModel | null> {
  const r = await tx<DocumentModel>("kv", "readonly", (s) => s.get(`draft:${id}`));
  return isUsableDoc(r) ? r : null;
}
export function clearDraft(id: string): Promise<void> {
  return queued(async () => { await tx("kv", "readwrite", (s) => s.delete(`draft:${id}`)); });
}

// -------------------------------------------------------------- storage health --

export interface StorageInfo { persisted: boolean | null; usage: number | null; quota: number | null; durable: boolean }

/** Asks the browser not to evict this app's data when the device runs low on space. Safe to call repeatedly. */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    const st = navigator.storage;
    if (!st?.persist) return null;
    if (await st.persisted?.()) return true;
    return await st.persist();
  } catch {
    return null;
  }
}

export async function storageInfo(): Promise<StorageInfo> {
  let persisted: boolean | null = null, usage: number | null = null, quota: number | null = null;
  try {
    persisted = (await navigator.storage?.persisted?.()) ?? null;
    const e = await navigator.storage?.estimate?.();
    usage = e?.usage ?? null;
    quota = e?.quota ?? null;
  } catch { /* unsupported */ }
  return { persisted, usage, quota, durable: !!(await openDb()) };
}

export async function loadSettings(): Promise<UserSettings> {
  const r = await tx<UserSettings>("kv", "readonly", (s) => s.get("settings"));
  const s = { ...DEFAULT_SETTINGS, ...(r ?? memSettings) };
  // thread-fit defaults were tightened (rev 2): settings written before that follow the new defaults once
  if ((s.fitRev ?? 0) < FIT_REV) { s.threadFit = { ...DEFAULT_SETTINGS.threadFit }; s.threadPct = DEFAULT_THREAD_PCT; s.fitRev = FIT_REV; }
  memSettings = s;
  return s;
}

export function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  return queued(async () => {
    const s = { ...(await loadSettings()), ...patch };
    memSettings = s;
    await tx("kv", "readwrite", (st) => st.put(s, "settings"));
    return s;
  });
}
