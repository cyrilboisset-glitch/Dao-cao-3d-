// Local persistence in IndexedDB (projects + settings). Falls back to memory when IndexedDB
// is unavailable (private mode on some browsers), so the app still works for the session.
import type { DocumentModel } from "./model/types";
import { DEFAULT_FAVORITES, type FilamentProfile } from "./model/profiles";

const DB_NAME = "dao-cao-3d";
const DB_VERSION = 1;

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
  /** Per filament id: user-typed clearances in mm ("pass" = screw clearance hole, "tap" = tapped-hole correction). Never pre-filled. */
  clearances: Record<string, Record<string, number>>;
}
export const DEFAULT_SETTINGS: UserSettings = {
  lastProjectId: null, openProjects: [], favorites: DEFAULT_FAVORITES, lastFilamentId: null, customFilaments: [], stlTolerance: 0.05, threadFit: { ext: "g", int: "H" }, threadPct: 0.4, clearances: {},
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
      };
      req.onsuccess = () => resolve(req.result);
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
          r.onsuccess = () => resolve(r.result);
          r.onerror = () => resolve(undefined);
          t.onabort = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

export async function saveProject(doc: DocumentModel): Promise<boolean> {
  memProjects.set(doc.id, doc);
  const db = await openDb();
  if (!db) return false;
  const r = await tx("projects", "readwrite", (s) => s.put(doc));
  return r !== undefined;
}

export async function loadProject(id: string): Promise<DocumentModel | null> {
  const r = await tx<DocumentModel>("projects", "readonly", (s) => s.get(id));
  return r ?? memProjects.get(id) ?? null;
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const all = (await tx<DocumentModel[]>("projects", "readonly", (s) => s.getAll())) ?? [...memProjects.values()];
  return all
    .map((d) => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, featureCount: d.features.length }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string): Promise<void> {
  memProjects.delete(id);
  await tx("projects", "readwrite", (s) => s.delete(id));
}

export async function loadSettings(): Promise<UserSettings> {
  const r = await tx<UserSettings>("kv", "readonly", (s) => s.get("settings"));
  const s = { ...DEFAULT_SETTINGS, ...(r ?? memSettings) };
  memSettings = s;
  return s;
}

export async function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const s = { ...(await loadSettings()), ...patch };
  memSettings = s;
  await tx("kv", "readwrite", (st) => st.put(s, "settings"));
  return s;
}
