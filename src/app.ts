// Application state and actions. The UI reads `state` (via useApp) and calls the actions.
import { adaptThreadToHole, adaptThreadToInfo, holeThreadInfo, tappedHoles } from "./model/pairing";
import { useEffect, useState } from "preact/hooks";
import { EngineClient } from "./engine/client";
import { textZoneOfFace, texFaceRefOf } from "./model/textface";
import { TEXTURES } from "./model/texture";
import type { ComputeResult, DocumentModel, EdgeRef, Constraint, FaceRef, Feature, HoleFeature, PlaneDef, PocketFeature, PrimitiveShape, ShellFeature, TextFeature, TextureFeature, SketchEntity, Variable, Vec3 } from "./model/types";
import {
  applyBindings, defaultPattern, PATTERN_SOURCES, moveProblem, variableProblem, variableValues, createDoc, defaultExtrude, defaultHole, defaultPrimitive, defaultRevolve, defaultSketch, featureLabel, getFeature,
  parseProject, planeFromFace, replaceFeature, serializeProject, usedSketches, withFeatures,
} from "./model/doc";
import { DEFAULT_FILAMENT_ID } from "./model/profiles";
import { analyzeProfile } from "./sketch/profile";
import { evaluate, usedNames } from "./model/expr";
import { newId } from "./sketch/entities";
import { parseStl, type StlMesh } from "./model/stl";
import { checkForUpdate } from "./update";
import { solidMeshFromStl } from "./model/meshdata";
import { LIBRARY, buildPart, partProblem } from "./model/library";
import { anchorsOf, matchAnchors, type Anchor, type AnchorMatch } from "./model/anchors";
import { buildLinkSide, linkById, linkProblem, linksFor, type LinkType } from "./model/links";
import { boreFace, boreTapFeature, circleFace, headFeature, rodFace, threadFeature, type HeadKind } from "./model/rodparts";
import * as storage from "./storage";
import { DEFAULT_SETTINGS, DEFAULT_THREAD_PCT, type ProjectSummary, type UserSettings } from "./storage";

export interface Selection { faces: number[]; edges: number[]; /** A sketch drawn on a plane and not yet extruded. */ sketch?: string }
export interface EditSession { featureId: string; isNew: boolean; base: DocumentModel }
export interface SketchSession { featureId: string; isNew: boolean; base: DocumentModel; plane: PlaneDef }
export interface MeasureState { mode: "distance" | "angle" | "box"; points: Vec3[] }
export type DialogName = null | "projects" | "export" | "settings" | "help" | "views" | "shapes" | "planes" | "menu" | "variables" | "library" | "tuto" | "backups" | "links";
export interface Toast { id: number; text: string; kind: "info" | "error" | "ok" }
export type SaveState = "saved" | "saving" | "unsaved" | "error";

export interface AppState {
  doc: DocumentModel;
  past: DocumentModel[];
  future: DocumentModel[];
  result: ComputeResult | null;
  computing: boolean;
  engineReady: boolean;
  engineError: string | null;
  engineLoadMs: number;
  selection: Selection;
  /** Screen position of the last selection tap, to anchor the context menu. */
  tapAt: { x: number; y: number } | null;
  /** Point on the surface at the last selection tap (start point of a hole or a sketch). */
  tapPoint: Vec3 | null;
  edit: EditSession | null;
  sketch: SketchSession | null;
  measure: MeasureState | null;
  ortho: boolean;
  showHistory: boolean;
  dialog: DialogName;
  /** Unfinished work found at start-up (an operation that was open when the page was closed), offered for recovery. */
  draft: DocumentModel | null;
  /** Glossary page shown (null = the list). */
  tutoPage: string | null;
  toasts: Toast[];
  saveState: SaveState;
  settings: UserSettings;
  projects: ProjectSummary[];
  /** Incremented to ask the viewer to fit the view to the part. */
  fitTick: number;
  /** Preset view requested: name + tick. */
  viewReq: { name: ViewName; tick: number } | null;
  /** The browser offers to install the app (Chrome/Edge "beforeinstallprompt"). */
  canInstall: boolean;
  /** A newer version has been downloaded and is ready to replace this one. */
  updateReady: boolean;
  /** Imported STL shown ghosted next to the part (display only, kept for this session). */
  reference: { name: string; mesh: StlMesh } | null;
}

export type ViewName = "iso" | "top" | "bottom" | "front" | "back" | "left" | "right";

type Listener = () => void;
const listeners = new Set<Listener>();

export const state: AppState = {
  doc: createDoc(),
  past: [], future: [],
  result: null, computing: false, engineReady: false, engineError: null, engineLoadMs: 0,
  selection: { faces: [], edges: [] }, tapAt: null, tapPoint: null,
  edit: null, sketch: null, measure: null,
  ortho: false, showHistory: false, dialog: null, draft: null, tutoPage: null, toasts: [], saveState: "saved",
  settings: { ...DEFAULT_SETTINGS }, projects: [], fitTick: 0, viewReq: null, canInstall: false, updateReady: false, reference: null,
};

export function set(patch: Partial<AppState>) {
  Object.assign(state, patch);
  for (const l of [...listeners]) l();
}
export const subscribe = (l: Listener) => (listeners.add(l), () => listeners.delete(l));

export function useApp(): AppState {
  const [, force] = useState(0);
  useEffect(() => subscribe(() => force((n) => n + 1)), []);
  return state;
}

// ------------------------------------------------------------------ engine --

export const engine = new EngineClient();
let seq = 0;
let hadFirstFit = false;

export const FINE = { tolerance: 0.05, angularTolerance: 0.2 };
export const DRAFT = { tolerance: 0.25, angularTolerance: 0.4 };

export async function recompute(quality: "draft" | "fine" = "fine") {
  if (!state.engineReady) return;
  const my = ++seq;
  const features = state.doc.features.filter((f) => !f.suppressed);
  set({ computing: true });
  try {
    const q = quality === "fine" ? FINE : DRAFT;
    const r = await engine.compute(features, { ...q, detail: quality === "fine" });
    if (r === null || my !== seq) return;
    set({ result: r, computing: false, selection: { faces: [], edges: [] }, tapAt: null, tapPoint: null });
    if (!hadFirstFit && r.mesh) {
      hadFirstFit = true;
      set({ fitTick: state.fitTick + 1 });
    }
  } catch (e) {
    if (my !== seq) return;
    set({ computing: false });
    toast(`Le calcul a échoué : ${(e as Error).message}`, "error");
  }
}

engine.onFatal = (msg) => set({ engineError: msg, computing: false });
engine.ready
  .then((ms) => {
    set({ engineReady: true, engineLoadMs: ms });
    return recompute("fine");
  })
  .catch((e) => set({ engineError: (e as Error).message }));

// ------------------------------------------------------------------- toasts --

let toastId = 0;
export function toast(text: string, kind: Toast["kind"] = "info") {
  const id = ++toastId;
  set({ toasts: [...state.toasts.slice(-2), { id, text, kind }] });
  setTimeout(() => set({ toasts: state.toasts.filter((t) => t.id !== id) }), kind === "error" ? 6000 : 3000);
}

// ------------------------------------------------------------------ history --

const HISTORY_LIMIT = 100;
const sessionActive = () => !!state.edit || !!state.sketch;

/** Replaces the document and records the previous one for undo. */
export function commit(doc: DocumentModel, opts: { keepFuture?: boolean } = {}) {
  const past = [...state.past, state.doc].slice(-HISTORY_LIMIT);
  set({ doc, past, future: opts.keepFuture ? state.future : [], saveState: "unsaved" });
  recompute("fine");
  scheduleSave();
}

export function undo() {
  if (sessionActive() || !state.past.length) return;
  const prev = state.past[state.past.length - 1];
  set({ doc: prev, past: state.past.slice(0, -1), future: [state.doc, ...state.future], saveState: "unsaved", measure: state.measure ? { ...state.measure, points: [] } : null });
  recompute("fine");
  scheduleSave();
}

export function redo() {
  if (sessionActive() || !state.future.length) return;
  const next = state.future[0];
  set({ doc: next, past: [...state.past, state.doc], future: state.future.slice(1), saveState: "unsaved" });
  recompute("fine");
  scheduleSave();
}

// ---------------------------------------------------------------- selection --

export function clearSelection() {
  if (state.selection.faces.length || state.selection.edges.length || state.selection.sketch || state.tapAt) set({ selection: { faces: [], edges: [] }, tapAt: null });
}
export function setSelection(sel: Selection, tapAt: AppState["tapAt"], tapPoint: Vec3 | null = null) {
  set({ selection: sel, tapAt, tapPoint });
}

export const edgeRefOf = (mesh: NonNullable<ComputeResult["mesh"]>, i: number): EdgeRef => ({ mid: mesh.edges[i].mid, len: mesh.edges[i].length });

// ------------------------------------------------------------- edit sessions --

function beginEdit(doc: DocumentModel, featureId: string, isNew: boolean, base: DocumentModel) {
  set({ doc, edit: { featureId, isNew, base }, selection: { faces: [], edges: [] }, tapAt: null, measure: null, showHistory: false });
  recompute("fine");
}

function addAndEdit(f: Feature) {
  const base = state.doc;
  beginEdit(withFeatures(base, [...base.features, f]), f.id, true, base);
}

export function startPrimitive(shape: PrimitiveShape) {
  if (state.edit || state.sketch) return;
  const f = defaultPrimitive(shape, !!state.result?.mesh);
  if (shape === "screw") f.fit = newThreadFit();
  // Smart default: a new shape on an existing part is added to it, sitting on its top.
  const mesh = state.result?.mesh;
  if (mesh?.bbox) {
    f.pos = [Math.round((mesh.bbox.min[0] + mesh.bbox.max[0]) / 2), Math.round((mesh.bbox.min[1] + mesh.bbox.max[1]) / 2), Math.round(mesh.bbox.max[2])];
    if (shape === "sphere") f.pos[2] += Math.round(f.p.r ?? 0);
  }
  addAndEdit(f);
}

export function startHole(faceIndex: number, point: Vec3 | null) {
  const mesh = state.result?.mesh;
  const face = mesh?.faces[faceIndex];
  if (!mesh || !face?.normal || !point) return toast("Choisissez une face plane pour percer un trou.", "error");
  const r = (v: number) => Math.round(v * 100) / 100;
  addAndEdit(defaultHole([r(point[0]), r(point[1]), r(point[2])], face.normal));
}

function edgesOf(sel: Selection): number[] {
  const mesh = state.result?.mesh;
  if (!mesh) return [];
  const set = new Set<number>(sel.edges);
  for (const f of sel.faces) for (const e of mesh.faces[f]?.edges ?? []) set.add(e);
  return [...set];
}

/** Edges of the current selection (selected edges, or the contour of the selected face). */
export const selectedEdgeIndices = () => edgesOf(state.selection);

export function startFillet() {
  const mesh = state.result?.mesh;
  const idx = edgesOf(state.selection);
  if (!mesh || !idx.length) return toast("Touchez d'abord une arête ou une face.", "error");
  const minLen = Math.min(...idx.map((i) => mesh.edges[i].length));
  const r = Math.max(0.5, Math.min(3, Math.round((minLen / 6) * 2) / 2));
  addAndEdit({ id: newId("f"), kind: "fillet", edges: idx.map((i) => edgeRefOf(mesh, i)), r });
}

export function startChamfer() {
  const mesh = state.result?.mesh;
  const idx = edgesOf(state.selection);
  if (!mesh || !idx.length) return toast("Touchez d'abord une arête ou une face.", "error");
  const minLen = Math.min(...idx.map((i) => mesh.edges[i].length));
  const d = Math.max(0.5, Math.min(2, Math.round((minLen / 8) * 2) / 2));
  addAndEdit({ id: newId("f"), kind: "chamfer", edges: idx.map((i) => edgeRefOf(mesh, i)), d });
}

export function startExtrude(sketchId: string, mode: "union" | "cut" = state.result?.mesh ? "union" : "union") {
  if (state.edit || state.sketch) return;
  addAndEdit(defaultExtrude(sketchId, mode));
}
/** Geometric reference of a planar face of the current mesh: centroid of its triangles' corners and outward normal. */
export function faceRefOf(mesh: NonNullable<ComputeResult["mesh"]>, i: number): FaceRef | null {
  const f = mesh.faces[i];
  if (!f?.normal) return null;
  let x = 0, y = 0, z = 0, n = 0;
  for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k] * 3;
      x += mesh.vertices[v]; y += mesh.vertices[v + 1]; z += mesh.vertices[v + 2]; n++;
    }
  }
  if (!n) return null;
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { point: [r(x / n), r(y / n), r(z / n)], normal: f.normal };
}

/** The largest planar face facing the opposite way (parallel), if any. */
export function oppositeFaceRef(mesh: NonNullable<ComputeResult["mesh"]>, ref: FaceRef): FaceRef | null {
  let best = -1;
  mesh.faces.forEach((f, i) => {
    if (!f.normal) return;
    const d = f.normal[0] * ref.normal[0] + f.normal[1] * ref.normal[1] + f.normal[2] * ref.normal[2];
    if (d < -0.999 && (best < 0 || f.triCount > mesh.faces[best].triCount)) best = i;
  });
  return best < 0 ? null : faceRefOf(mesh, best);
}

/** Screw head (round, male hexagon, hexagonal socket) on a circular end face. */
export function startHead(faceIndex: number, kind: HeadKind) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const end = mesh ? circleFace(mesh, faceIndex) : null;
  if (!end) return toast("Choisissez la face circulaire d'une tige (plane, bord rond, perpendiculaire à X, Y ou Z).", "error");
  addAndEdit(headFeature(kind, end));
}

/** External thread on the length of a round rod (a complete cylindrical face). */
/** ISO 965 fit for a new external thread: the chosen position and the extra clearance typed for this project's filament. */
/** Opens the glossary, on a page (or on its list with null). */
export function openTuto(id: string | null) {
  set({ dialog: "tuto", tutoPage: id });
}

export function newThreadFit(): { pos: string; extra: number; pct: number } {
  return { pos: state.settings.threadFit?.ext ?? "h", extra: state.settings.clearances[state.doc.settings.filamentId]?.thread ?? 0, pct: state.settings.threadPct ?? DEFAULT_THREAD_PCT };
}

export function startThread(faceIndex: number) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const rod = mesh ? rodFace(mesh, faceIndex) : null;
  if (!rod) return toast("Choisissez la partie en longueur d'une tige ronde entière (cylindre aligné sur X, Y ou Z).", "error");
  addAndEdit({ ...threadFeature(rod, state.tapPoint), fit: newThreadFit() });
}

/** Threads a bore that already exists (a circle cut out of the part, not made with the hole tool). */
export function startBoreTap(faceIndex: number) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const bore = mesh ? boreFace(mesh, faceIndex) : null;
  const f = mesh && bore ? boreTapFeature(mesh, bore, state.tapPoint) : null;
  if (!f) return toast("Choisissez la paroi d'un trou rond entier (aligné sur X, Y ou Z).", "error");
  f.thread = { size: "custom", kind: "tap", helical: true, pitch: 1, profile: "iso", fitPos: state.settings.threadFit?.int ?? "H" };
  addAndEdit(f);
}

/** Writes a text on a flat face: the zone is the face's rectangle, size and line breaks fit it by themselves. */
export function startText(faceIndex: number) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const zone = mesh ? textZoneOfFace(mesh, faceIndex) : null;
  if (!zone) return toast("Choisissez une face plane pour y écrire un texte.", "error");
  const f: TextFeature = {
    id: newId("f"), kind: "text", text: "Texte", mode: "raised", region: zone.region, depth: 1, margin: 2, rot: 0,
    align: "center", valign: "middle", lineSpacing: 1.15, letterSpacing: 0, auto: true, size: 8,
  };
  if (zone.fill < 0.95) toast("La face n'est pas un rectangle plein : la zone du texte peut dépasser de la face.", "info");
  addAndEdit(f);
}

/** Applies a surface texture (relief) to the selected faces: flat, cylindrical, spherical or any other. */
export function startTexture(faceIndexes: number[]) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const refs = mesh ? faceIndexes.map((i) => texFaceRefOf(mesh, i)).filter((r): r is NonNullable<typeof r> => !!r) : [];
  if (!mesh || !refs.length) return toast("Choisissez une ou plusieurs faces pour y appliquer une texture.", "error");
  const def = TEXTURES[0];
  const f: TextureFeature = { id: newId("f"), kind: "texture", faces: refs, tex: def.id, pitch: def.pitch, depth: def.depth, mode: "relief", rot: 0 };
  addAndEdit(f);
}

export function startShell(faceIndex: number) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const ref = mesh ? faceRefOf(mesh, faceIndex) : null;
  if (!mesh || !ref) return toast("Choisissez une face plane à ouvrir pour créer une coque.", "error");
  const feat: ShellFeature = { id: newId("f"), kind: "shell", faces: [ref], t: 2 };
  addAndEdit(feat);
}

export function startPocket(faceIndex: number) {
  if (state.edit || state.sketch) return;
  const mesh = state.result?.mesh;
  const ref = mesh ? faceRefOf(mesh, faceIndex) : null;
  if (!mesh || !ref) return toast("Choisissez une face plane ou ses bords.", "error");
  // keep a 2 mm bottom, or half the height of a very flat part
  const n = ref.normal;
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [0, 1, 2].map((a) => ((k >> a) & 1 ? mesh.bbox!.max[a] : mesh.bbox!.min[a])));
  const height = Math.max(...corners.map((p) => (ref.point[0] - p[0]) * n[0] + (ref.point[1] - p[1]) * n[1] + (ref.point[2] - p[2]) * n[2]));
  const feat: PocketFeature = { id: newId("f"), kind: "pocket", face: ref, t: 2, bottom: Math.min(2, Math.round(height * 5) / 10), through: false };
  addAndEdit(feat);
}

export function startPattern(sourceId: string, type: "linear" | "circular" | "mirror" = "linear") {
  if (state.edit || state.sketch) return;
  const src = getFeature(state.doc, sourceId);
  if (!src || !PATTERN_SOURCES.has(src.kind) || (src.kind === "hole" && src.existing)) return;
  const p = defaultPattern(sourceId, type);
  if (src.kind === "hole") p.step = [Math.round(src.dia * 3 * 2) / 2, 0, 0];
  addAndEdit(p);
}
export function startRevolve(sketchId: string) {
  if (state.edit || state.sketch) return;
  addAndEdit(defaultRevolve(sketchId));
}

export function editFeature(id: string) {
  if (state.edit || state.sketch) return;
  const f = getFeature(state.doc, id);
  if (!f) return;
  if (f.suppressed) return toast("Cette opération est désactivée : réactivez-la (œil) pour la modifier.", "info");
  if (f.kind === "sketch") return openSketch(f.plane, f.id);
  beginEdit(state.doc, id, false, state.doc);
}

/** Live parameter change inside an edit session. `live` = still dragging (cheap mesh). */
export function updateFeature(f: Feature, live = false) {
  if (!state.edit) return;
  set({ doc: applyBindings(replaceFeature(state.doc, f)) });
  recompute(live ? "draft" : "fine");
}

export interface ExternalHole { project: string; projectName: string; hole: HoleFeature; label: string }

/** Tapped holes of the other saved projects (the current one is excluded). */
export async function listExternalHoles(): Promise<ExternalHole[]> {
  const out: ExternalHole[] = [];
  for (const p of await storage.listProjects()) {
    if (p.id === state.doc.id) continue;
    const d = p.id === state.doc.id ? null : await storage.loadProject(p.id);
    for (const hole of d ? tappedHoles(d.features) : []) out.push({ project: p.id, projectName: p.name, hole, label: holeThreadInfo(hole)!.label });
  }
  return out;
}

/** Adapts the thread being edited to a tapped hole of another project (read again from storage now, so it is up to date). */
export async function pairThreadWithExternalHole(threadId: string, projectId: string, holeId: string) {
  if (!state.edit) return;
  const d = await storage.loadProject(projectId);
  const hole = d?.features.find((f): f is HoleFeature => f.kind === "hole" && f.id === holeId);
  const info = hole ? holeThreadInfo(hole) : null;
  if (!d || !hole || !info) return toast("Ce trou n'existe plus dans l'autre projet.", "error");
  const r = adaptThreadToInfo(state.doc.features, threadId, info, holeId, { project: projectId, name: d.name, hole: holeId, label: info.label });
  if ("error" in r) return toast(r.error, "error");
  let doc = state.doc;
  for (const f of r.changed) doc = replaceFeature(doc, f);
  set({ doc: applyBindings(doc) });
  recompute("fine");
  if (r.warning) toast(r.warning, "info");
}

/** Adapts the thread being edited (pitch, profile and the rod's diameter) to a tapped hole. */
export function pairThreadWithHole(threadId: string, holeId: string) {
  if (!state.edit) return;
  const r = adaptThreadToHole(state.doc.features, threadId, holeId);
  if ("error" in r) return toast(r.error, "error");
  let doc = state.doc;
  for (const f of r.changed) doc = replaceFeature(doc, f);
  set({ doc: applyBindings(doc) });
  recompute("fine");
  if (r.warning) toast(r.warning, "info");
}

export function currentEditStatus() {
  const e = state.edit;
  if (!e) return null;
  return state.result?.statuses[e.featureId] ?? null;
}

export function commitEdit(): boolean {
  const e = state.edit;
  if (!e) return false;
  const st = state.result?.statuses[e.featureId];
  if (st && !st.ok) {
    toast(st.message ?? "Cette opération n'est pas valide.", "error");
    return false;
  }
  const changed = JSON.stringify(e.base.features) !== JSON.stringify(state.doc.features);
  set({ edit: null, saveState: changed ? "unsaved" : state.saveState });
  if (changed) {
    set({ past: [...state.past, e.base].slice(-HISTORY_LIMIT), future: [] });
    scheduleSave();
  }
  recompute("fine");
  return true;
}

export function cancelEdit() {
  const e = state.edit;
  if (!e) return;
  set({ doc: e.base, edit: null });
  recompute("fine");
}

export function deleteFeature(id: string) {
  const f = getFeature(state.doc, id);
  if (!f) return;
  let features = state.doc.features.filter((x) => x.id !== id);
  // deleting a sketch also deletes the operations that depend on it
  if (f.kind === "sketch") features = features.filter((x) => !((x.kind === "extrude" || x.kind === "revolve") && x.sketch === id));
  // a repetition cannot outlive the operation it repeats
  features = features.filter((x) => !(x.kind === "pattern" && x.source === id));
  commit(withFeatures(state.doc, features));
  toast(`« ${featureLabel(f)} » supprimé. Vous pouvez annuler.`, "info");
}

export function renameProject(name: string) {
  const n = name.trim().slice(0, 120);
  if (!n || n === state.doc.name) return;
  set({ doc: { ...state.doc, name: n, updatedAt: Date.now() }, saveState: "unsaved" });
  scheduleSave();
}

export function setFilament(id: string) {
  if (id === state.doc.settings.filamentId) return;
  commit({ ...state.doc, settings: { ...state.doc.settings, filamentId: id }, updatedAt: Date.now() });
  state.settings.lastFilamentId = id;
  storage.saveSettings({ lastFilamentId: id }).then((s) => set({ settings: s }));
}

// ------------------------------------------------------------------ sketches --

export function openSketch(plane: PlaneDef, existingId?: string) {
  if (state.edit || state.sketch) return;
  const base = state.doc;
  let id = existingId;
  if (!id) {
    // a plane that already holds a sketch reopens it, so earlier drawings stay reachable and editable
    const same = coplanarSketch(base, plane);
    if (same) {
      toast("Esquisse existante de ce plan rouverte.", "info");
      return openSketch(same.plane, same.id);
    }
    const f = defaultSketch(plane);
    id = f.id;
    // the new sketch is only added to the document when the user finishes it
  }
  set({ sketch: { featureId: id, isNew: !existingId, base, plane }, selection: { faces: [], edges: [] }, tapAt: null, measure: null, showHistory: false });
}

const dot3 = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Last sketch lying in the same plane (same normal direction, same offset along it), if any. */
export function coplanarSketch(doc: DocumentModel, plane: PlaneDef) {
  for (let i = doc.features.length - 1; i >= 0; i--) {
    const f = doc.features[i];
    if (f.kind !== "sketch") continue;
    const d = [0, 1, 2].map((k) => f.plane.origin[k] - plane.origin[k]);
    if (dot3(f.plane.normal, plane.normal) > 0.9999 && Math.abs(dot3(d, plane.normal)) < 1e-3) return f;
  }
  return null;
}

export function sketchOfSession(): { entities: SketchEntity[]; plane: PlaneDef; constraints: Constraint[]; bind: Record<string, string> } | null {
  const s = state.sketch;
  if (!s) return null;
  const f = getFeature(state.doc, s.featureId);
  return { plane: s.plane, entities: f && f.kind === "sketch" ? f.entities : [], constraints: f && f.kind === "sketch" ? f.constraints ?? [] : [], bind: f && f.kind === "sketch" ? f.bind ?? {} : {} };
}

export function cancelSketch() {
  if (state.sketch) set({ sketch: null });
}

/** Ends the sketch editor. A new non-empty sketch is added; then, if it has a closed profile, extrusion starts. */
export function finishSketch(entities: SketchEntity[], constraints: Constraint[] = [], bindIn: Record<string, string> = {}) {
  const s = state.sketch;
  if (!s) return;
  set({ sketch: null });
  const before = s.base;
  // a binding whose shape was deleted is dropped; the others are applied (the stored numbers are the last evaluation)
  const bind = Object.fromEntries(Object.entries(bindIn).filter(([k]) => entities.some((e) => k.startsWith(`e:${e.id}:`))));
  const bindField = Object.keys(bind).length ? { bind } : {};
  if (s.isNew) {
    if (!entities.length) return;
    const f = { ...defaultSketch(s.plane), id: s.featureId, entities, ...(constraints.length ? { constraints } : {}), ...bindField };
    const doc = withFeatures(before, [...before.features, f]);
    commit(applyBindings(doc));
    const closed = analyzeProfile(entities).loops.length > 0;
    if (closed) startExtrude(f.id);
    else toast("Esquisse enregistrée, mais aucun contour fermé : fermez la forme pour l'extruder.", "info");
  } else {
    const old = getFeature(before, s.featureId);
    if (old && old.kind === "sketch" && (JSON.stringify(old.entities) !== JSON.stringify(entities) || JSON.stringify(old.constraints ?? []) !== JSON.stringify(constraints) || JSON.stringify(old.bind ?? {}) !== JSON.stringify(bind))) {
      const hadProfile = analyzeProfile(old.entities).loops.length > 0;
      commit(applyBindings(replaceFeature(before, { ...old, entities, constraints: constraints.length ? constraints : undefined, bind: Object.keys(bind).length ? bind : undefined })));
      // a reopened sketch that only held helpers and now has a closed contour goes straight to extrusion
      if (!hadProfile && !sketchIsUsed(old.id) && analyzeProfile(entities).loops.length > 0) startExtrude(old.id);
    }
  }
}

export const sketchIsUsed = (id: string) => usedSketches(state.doc).has(id);

// --------------------------------------------------------------------- views --

export function requestView(name: ViewName) {
  set({ viewReq: { name, tick: (state.viewReq?.tick ?? 0) + 1 } });
}
export const fitView = () => set({ fitTick: state.fitTick + 1 });

// ------------------------------------------------------------------ projects --

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  set({ saveState: "unsaved" });
  saveTimer = setTimeout(() => void saveNow(), 700);
}

let saveFailures = 0;
let forceBackup = false;

/** Writes the project to the device. A failed write is retried (the next call is scheduled, not lost) and reported once. */
export async function saveNow(force = false) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  if (force) forceBackup = true;
  // never persist a half-finished edit: save the document as it was before the session
  const doc = state.edit ? state.edit.base : state.sketch ? state.sketch.base : state.doc;
  set({ saveState: "saving" });
  const forced = forceBackup;
  forceBackup = false;
  const ok = await storage.saveProject(doc, { force: forced });
  if (ok) {
    saveFailures = 0;
    // the stored copy is now the finished one: the draft of the last session (if any) is obsolete
    if (!state.edit && draftIds.delete(doc.id)) void storage.clearDraft(doc.id);
  } else {
    saveFailures++;
    if (saveFailures === 1) toast("L'enregistrement automatique a échoué (espace plein ou navigation privée ?). Nouvelle tentative en cours ; pensez à exporter le projet.", "error");
    saveTimer = setTimeout(() => void saveNow(), Math.min(30_000, 2000 * 2 ** Math.min(saveFailures, 4)));
  }
  // an edit made while the write was running keeps its "unsaved" mark: a newer save is already scheduled
  if (state.saveState === "saving") set({ saveState: ok ? "saved" : "error" });
  if (ok) {
    await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
    if (!persistAsked) { persistAsked = true; void storage.requestPersistence(); }
  }
}
let persistAsked = false;
/** Projects that have a draft on the device (written during this session). */
const draftIds = new Set<string>();

/** Safety copies of the open project, newest first. */
export const listBackups = () => storage.listBackups(state.doc.id);

/** Puts a safety copy back as the current version. The version it replaces is kept as a safety copy too, and the change can be undone. */
export async function restoreBackup(key: string) {
  if (state.edit || state.sketch) return toast("Terminez d'abord l'opération en cours.", "error");
  const b = await storage.loadBackup(key);
  if (!b) return toast("Cette sauvegarde est illisible.", "error");
  commit({ ...b, id: state.doc.id, updatedAt: Date.now() });
  await saveNow(true);
  set({ dialog: null });
  toast("Sauvegarde restaurée. Annuler ramène la version précédente.", "ok");
}

/** Takes up the unfinished work found at start-up. */
export async function restoreDraft() {
  const d = state.draft;
  if (!d || d.id !== state.doc.id) return set({ draft: null });
  commit({ ...d, updatedAt: Date.now() });
  set({ draft: null, dialog: null });
  await saveNow(true);
  toast("Travail interrompu repris.", "ok");
}
export async function discardDraft() {
  const d = state.draft;
  set({ draft: null, dialog: null });
  if (d) await storage.clearDraft(d.id);
}

export async function refreshProjects() {
  set({ projects: await storage.listProjects() });
}

/** A project name not used by any saved project: "Projet 12/03/2026", then "Projet 12/03/2026 (2)"… */
function uniqueName(base: string): string {
  const used = new Set([...state.projects.map((p) => p.name), state.doc.name]);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} (${n})`)) return `${base} (${n})`;
}

/** Undo history of the projects that are open but not shown (kept in memory only). */
const stash = new Map<string, { past: DocumentModel[]; future: DocumentModel[] }>();

/** Ids of the open projects, current one included. */
export function openIds(): string[] {
  const ids = (state.settings.openProjects ?? []).filter((id) => id === state.doc.id || state.projects.some((p) => p.id === id) || stash.has(id));
  return ids.includes(state.doc.id) ? ids : [...ids, state.doc.id];
}

async function setOpenIds(ids: string[]) {
  const s = await storage.saveSettings({ openProjects: [...new Set(ids)] });
  set({ settings: s });
}

function resetForDoc(doc: DocumentModel, hist?: { past: DocumentModel[]; future: DocumentModel[] }) {
  hadFirstFit = false;
  set({
    doc, past: hist?.past ?? [], future: hist?.future ?? [], edit: null, sketch: null, measure: null, selection: { faces: [], edges: [] }, tapAt: null,
    result: null, saveState: "saved", showHistory: false, dialog: null, reference: null,
  });
  recompute("fine");
}

export async function newProject(name?: string) {
  await saveNow();
  const wasOpen = openIds();
  stash.set(state.doc.id, { past: state.past, future: state.future });
  const doc = createDoc(name ?? uniqueName(`Projet ${new Date().toLocaleDateString("fr-FR")}`));
  doc.settings.filamentId = state.settings.lastFilamentId ?? DEFAULT_FILAMENT_ID;
  resetForDoc(doc);
  await storage.saveProject(doc);
  await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
  await refreshProjects();
  await setOpenIds([...wasOpen, doc.id]);
}

export async function openProject(id: string) {
  if (id === state.doc.id) return set({ dialog: null });
  await saveNow();
  const doc = await storage.loadProject(id);
  if (!doc) return toast("Projet introuvable.", "error");
  const wasOpen = openIds();
  stash.set(state.doc.id, { past: state.past, future: state.future });
  const hist = stash.get(id);
  stash.delete(id);
  resetForDoc(doc, hist);
  await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
  await setOpenIds([...wasOpen.filter((x) => x !== doc.id), doc.id].sort((a, b) => wasOpen.indexOf(a) - wasOpen.indexOf(b)));
}

/** Next project to show when the current one goes away: another open one, else the most recent saved one, else a new one. */
async function showNextProject(gone: string) {
  const all = openIds();
  const at = all.indexOf(gone);
  const open = all.filter((x) => x !== gone);
  // the neighbour on the left in the open list, else the one on the right, else any saved project
  const other = open[Math.max(0, at - 1)] ?? state.projects.find((p) => p.id !== gone)?.id;
  if (other) {
    const doc = await storage.loadProject(other);
    if (doc) {
      const hist = stash.get(other);
      stash.delete(other);
      resetForDoc(doc, hist);
      await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
      await setOpenIds([...open.filter((x) => x !== other), other].sort((a, b) => open.indexOf(a) - open.indexOf(b)));
      return;
    }
  }
  const doc = createDoc(uniqueName(`Projet ${new Date().toLocaleDateString("fr-FR")}`));
  doc.settings.filamentId = state.settings.lastFilamentId ?? DEFAULT_FILAMENT_ID;
  resetForDoc(doc);
  await storage.saveProject(doc);
  await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
  await refreshProjects();
  await setOpenIds([doc.id]);
}

/** Closes the current project (it stays saved in the project list) and shows another one. */
export async function closeProject() {
  await saveNow();
  const gone = state.doc.id;
  stash.delete(gone);
  await showNextProject(gone);
}

/** Deletes a project for good. */
export async function removeProject(id: string) {
  const current = id === state.doc.id;
  if (current && (state.edit || state.sketch)) { state.edit = null; state.sketch = null; }
  await storage.deleteProject(id);
  stash.delete(id);
  await refreshProjects();
  if (current) await showNextProject(id);
  else await setOpenIds(openIds().filter((x) => x !== id));
}

export async function duplicateProject() {
  await saveNow();
  const copy = { ...state.doc, id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: `${state.doc.name} (copie)`, createdAt: Date.now(), updatedAt: Date.now() };
  await storage.saveProject(copy);
  await refreshProjects();
  await openProject(copy.id);
}

export function exportProjectText(): { name: string; text: string } {
  const doc = state.edit ? state.edit.base : state.doc;
  return { name: `${doc.name.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "projet"}.dao3d.json`, text: serializeProject(doc) };
}

export async function importProjectText(text: string) {
  try {
    const doc = parseProject(text);
    await saveNow();
    const wasOpen = openIds();
    stash.set(state.doc.id, { past: state.past, future: state.future });
    resetForDoc(doc);
    await storage.saveProject(doc);
    await storage.saveSettings({ lastProjectId: doc.id }).then((s) => set({ settings: s }));
    await refreshProjects();
    await setOpenIds([...wasOpen, doc.id]);
    toast(`Projet « ${doc.name} » importé.`, "ok");
  } catch (e) {
    toast((e as Error).message, "error");
  }
}

// ------------------------------------------------------------------- install --

interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let installEvent: InstallEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installEvent = e as InstallEvent;
    set({ canInstall: true });
  });
  window.addEventListener("appinstalled", () => {
    installEvent = null;
    set({ canInstall: false });
    toast("Application installée.", "ok");
  });
}

export async function installApp() {
  const ev = installEvent;
  if (!ev) return;
  await ev.prompt();
  installEvent = null;
  set({ canInstall: false });
}

// ------------------------------------------------------------------- startup --

export async function boot() {
  const settings = await storage.loadSettings();
  set({ settings });
  await refreshProjects();
  let doc: DocumentModel | null = null;
  let recoveredAt: number | undefined;
  const first = settings.lastProjectId ? await storage.loadProjectSafe(settings.lastProjectId) : null;
  const second = first || !state.projects.length ? null : await storage.loadProjectSafe(state.projects[0].id);
  const found = first ?? second;
  if (found) { doc = found.doc; recoveredAt = found.recoveredAt; }
  if (!doc) {
    doc = createDoc("Mon premier projet");
    if (settings.lastFilamentId) doc.settings.filamentId = settings.lastFilamentId;
    await storage.saveProject(doc);
    await refreshProjects();
  }
  const draft = await storage.loadDraft(doc.id);
  resetForDoc(doc);
  if (draft && (JSON.stringify(draft.features) !== JSON.stringify(doc.features) || JSON.stringify(draft.variables ?? []) !== JSON.stringify(doc.variables ?? []))) { set({ draft, dialog: "backups" }); draftIds.add(doc.id); }
  else if (draft) void storage.clearDraft(doc.id);
  if (recoveredAt) {
    // the stored project was unreadable: write the recovered copy back so that it is the stored version again
    toast(`Le projet était endommagé : la sauvegarde du ${new Date(recoveredAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} a été restaurée.`, "info");
    void saveNow();
  }
  const known = new Set(state.projects.map((p) => p.id));
  await setOpenIds([doc.id, ...(settings.openProjects ?? []).filter((id) => id !== doc.id && known.has(id))]);
  // an open operation is only in memory: keep a draft of it every few seconds, and when the page is hidden
  let draftOf: DocumentModel | null = null;
  const writeDraft = () => {
    if (state.edit && state.doc !== draftOf) { draftOf = state.doc; draftIds.add(state.doc.id); void storage.saveDraft(state.doc); }
  };
  setInterval(writeDraft, 6000);
  const flush = () => { writeDraft(); void saveNow(); };
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  addEventListener("pagehide", flush);
}

// ----------------------------------------------------------------- variables --

/** Where a variable is used: other variables' expressions and bound parameters. */
export function variableUses(doc: DocumentModel, name: string): string[] {
  const uses: string[] = [];
  for (const v of doc.variables ?? []) if (v.name !== name && usedNames(v.expr).includes(name)) uses.push(`variable ${v.name}`);
  for (const f of doc.features) for (const e of Object.values(f.bind ?? {})) if (usedNames(e).includes(name)) uses.push(featureLabel(f));
  return uses;
}

/** Replaces the variable list (one undo step). Returns a French error message, or null when accepted. */
/** Reads an STL file and shows it as a ghosted reference (it is not part of the project and cannot be combined with the part). */
export function importReference(buf: ArrayBuffer, name: string): string | null {
  try {
    const mesh = parseStl(buf);
    set({ reference: { name, mesh }, dialog: null });
    set({ fitTick: state.fitTick + 1 });
    return null;
  } catch (e) {
    toast((e as Error).message, "error");
    return (e as Error).message;
  }
}

export function clearReference() { set({ reference: null }); }

/**
 * Opens an STL file as a part that can be modified: in a new project, or added to the current one.
 * A file that cannot become a solid (open mesh, too many triangles) is only shown as a reference.
 */
export async function openStl(buf: ArrayBuffer, file: string, where: "new" | "current" = "new") {
  if (state.edit || state.sketch) return toast("Terminez d'abord l'opération en cours.", "error");
  let stl: StlMesh;
  try { stl = parseStl(buf); } catch (e) { return toast((e as Error).message, "error"); }
  let solid: ReturnType<typeof solidMeshFromStl>;
  try {
    solid = solidMeshFromStl(stl);
  } catch (e) {
    set({ reference: { name: file, mesh: stl }, dialog: null });
    set({ fitTick: state.fitTick + 1 });
    return toast(`${(e as Error).message} Il est affiché en référence seulement (fantôme non modifiable).`, "error");
  }
  const name = file.replace(/\.stl$/i, "").slice(0, 100) || "STL";
  if (where === "new") await newProject(uniqueName(name));
  else set({ dialog: null });
  const top = where === "current" ? state.result?.mesh?.bbox : null;
  const pos: Vec3 = top ? [Math.round((top.min[0] + top.max[0]) / 2), Math.round((top.min[1] + top.max[1]) / 2), Math.round(top.max[2])] : [0, 0, 0];
  const f: Feature = { id: newId("f"), kind: "mesh", file, data: solid.data, pos, rot: [0, 0, 0], scale: 1, mode: "union" };
  if (where === "new") {
    commit(withFeatures(state.doc, [...state.doc.features, f]));
    set({ fitTick: state.fitTick + 1 });
    const size = [0, 1, 2].map((i) => String(Math.round((stl.bbox.max[i] - stl.bbox.min[i]) * 10) / 10).replace(".", ","));
    toast(`STL ouvert : ${size.join(" × ")} mm, ${solid.triangles} triangles.`, "ok");
  } else addAndEdit(f);
}

/** Adds a library part (features + variables) next to the existing part. Returns an error message, or null. */
export function addLibraryPart(id: string, values: Record<string, number>): string | null {
  if (state.edit || state.sketch) return "Terminez d'abord l'opération en cours.";
  const problem = partProblem(id, values);
  if (problem) return problem;
  const part = LIBRARY.find((p) => p.id === id)!;
  const names = new Set((state.doc.variables ?? []).map((v) => v.name));
  let i = 1;
  const base = ({ spacer: "entretoise", "open-box": "boite", "plate-hole": "plaque", tube: "tube", magnet: "aimant", insert: "insert", bearing: "roulement", nut: "ecrou", keyhole: "serrure", pin: "pion", "pin-socket": "logement_pion", tenon: "tenon", mortise: "mortaise", "dovetail-rail": "rail", "dovetail-groove": "rainure_aronde", "t-slot": "rainure_t", "t-slider": "coulisse_t", nub: "ergot", clip: "clip", "quarter-pin": "quart_tour_tenon", "quarter-slot": "quart_tour_fente", "hinge-pin": "charniere", "hinge-flex": "charniere_souple" } as Record<string, string>)[id] ?? id.replace(/-/g, "_");
  while ([...names].some((n) => n.startsWith(`${base}${i}_`))) i++;
  const mesh = state.result?.mesh;
  // beside the current part, on the ground, so the new body does not merge into it
  const at: Vec3 = mesh?.bbox ? [Math.round(mesh.bbox.max[0] + 10 + (values.W ?? values.D ?? 20) / 2), Math.round((mesh.bbox.min[1] + mesh.bbox.max[1]) / 2), Math.round(mesh.bbox.min[2])] : [0, 0, 0];
  const built = buildPart(id, values, at, `${base}${i}`);
  const doc = { ...state.doc, variables: [...(state.doc.variables ?? []), ...built.variables], features: [...state.doc.features, ...built.features], updatedAt: Date.now() };
  commit(applyBindings(doc));
  set({ dialog: null, fitTick: state.fitTick + 1 });
  toast(`${part.label} ajoutée (variables « ${base}${i}_… »).`, "ok");
  return null;
}

// --------------------------------------------------------------------- links --

export interface LinkProject { id: string; name: string; anchors: number }
export interface LinkPlan {
  other: DocumentModel;
  here: Anchor[];
  there: Anchor[];
  match: AnchorMatch;
  /** Links that fit both projects' anchors. */
  links: LinkType[];
}

/** Saved projects other than the open one, with how many fixing helpers each carries. */
export async function linkProjects(): Promise<LinkProject[]> {
  const out: LinkProject[] = [];
  for (const p of await storage.listProjects()) {
    if (p.id === state.doc.id) continue;
    const d = await storage.loadProject(p.id);
    if (d) out.push({ id: p.id, name: d.name, anchors: anchorsOf(d).length });
  }
  return out;
}

/** Compares the anchors of the open project with another project's. */
export async function planLink(otherId: string): Promise<LinkPlan | null> {
  const other = await storage.loadProject(otherId);
  if (!other) return null;
  const here = anchorsOf(state.edit ? state.edit.base : state.doc);
  const there = anchorsOf(other);
  const match = matchAnchors(here.filter((a) => !a.problem), there.filter((a) => !a.problem));
  // anchors with a problem take no part in the match: report them first
  const bad = [...here, ...there].find((a) => a.problem);
  const m: AnchorMatch = bad && match.ok ? { ok: false, mapping: [], error: Infinity, reason: bad.problem } : match;
  const usable = linksFor(here).filter((l) => linksFor(there).some((x) => x.id === l.id));
  return { other, here, there, match: m, links: m.ok ? usable : [] };
}

const nextLinkNumber = (doc: DocumentModel) =>
  1 + Math.max(0, ...(doc.variables ?? []).map((v) => Number(/^liaison(\d+)_/.exec(v.name)?.[1] ?? 0)));

/**
 * Adds a link to the open project and to another saved project: the male half to one, the female half to the other.
 * Returns a French error message, or null when done.
 */
export async function applyLink(otherId: string, linkId: string, values: Record<string, number>, maleHere: boolean): Promise<string | null> {
  if (state.edit || state.sketch) return "Terminez d'abord l'opération en cours.";
  const link = linkById(linkId);
  if (!link) return "Liaison inconnue.";
  const plan = await planLink(otherId);
  if (!plan) return "L'autre projet est introuvable.";
  if (!plan.match.ok) return plan.match.reason ?? "Les aides fixation ne se correspondent pas.";
  if (!plan.links.some((l) => l.id === linkId)) return "Cette liaison ne convient pas à la forme des aides fixation.";
  const here = plan.here;
  const there = plan.match.mapping.map((j) => plan.there.filter((a) => !a.problem)[j]);
  const pr = linkProblem(link, here, values) ?? linkProblem(link, there, values);
  if (pr) return pr;
  const n = Math.max(nextLinkNumber(state.doc), nextLinkNumber(plan.other));
  const side = (anchors: Anchor[], role: "male" | "female") => buildLinkSide(link, role, anchors, values, `liaison${n}_${role === "male" ? "male" : "femelle"}`);
  const mine = side(here, maleHere ? "male" : "female");
  const theirs = side(there, maleHere ? "female" : "male");
  const extend = (d: DocumentModel, b: { features: Feature[]; variables: Variable[] }) =>
    applyBindings({ ...d, variables: [...(d.variables ?? []), ...b.variables], features: [...d.features, ...b.features], updatedAt: Date.now() });
  const saved = await storage.saveProject(extend(plan.other, theirs), { force: true });
  if (!saved) return "L'autre projet n'a pas pu être enregistré : rien n'a été modifié.";
  commit(extend(state.doc, mine));
  await refreshProjects();
  set({ dialog: null });
  toast(`Liaison « ${link.label} » ajoutée à ce projet et à « ${plan.other.name} ».`, "ok");
  return null;
}

export function setVariables(vars: Variable[]): string | null {
  if (state.edit || state.sketch) return "Terminez d'abord l'opération en cours.";
  const problem = variableProblem(vars);
  if (problem) return problem;
  const next = { ...state.doc, variables: vars, updatedAt: Date.now() };
  // a removed or renamed variable must not leave a parameter pointing at nothing
  for (const old of state.doc.variables ?? []) {
    if (vars.some((v) => v.name === old.name)) continue;
    const uses = variableUses(state.doc, old.name);
    if (uses.length) return `« ${old.name} » est encore utilisée par : ${[...new Set(uses)].join(", ")}.`;
  }
  commit(applyBindings(next));
  return null;
}

/** Binds a parameter of a feature to an expression (or frees it with null). Returns an error message, or null. */
export function bindParam(featureId: string, key: string, expr: string | null): string | null {
  const f = getFeature(state.doc, featureId);
  if (!f) return "Opération introuvable.";
  const bind = { ...(f.bind ?? {}) };
  if (expr === null) delete bind[key];
  else {
    const { values } = variableValues(state.doc);
    try {
      const v = evaluate(expr, values);
      if (!(v > 0) && key !== "angle") return "La valeur doit être positive.";
    } catch (e) { return (e as Error).message; }
    bind[key] = expr;
  }
  const nf = { ...f, bind: Object.keys(bind).length ? bind : undefined } as Feature;
  if (state.edit) updateFeature(nf);
  else commit(applyBindings(replaceFeature(state.doc, nf)));
  return null;
}

// ------------------------------------------------------------ operation tree --

export function renameFeature(id: string, name: string) {
  const f = getFeature(state.doc, id);
  if (!f || state.edit || state.sketch) return;
  const n = name.trim().slice(0, 60);
  if ((f.name ?? "") === n) return;
  commit(replaceFeature(state.doc, { ...f, name: n || undefined } as Feature));
}

/** Moves an operation one step up (-1) or down (+1). */
export function moveFeature(id: string, dir: -1 | 1) {
  if (state.edit || state.sketch) return;
  const from = state.doc.features.findIndex((f) => f.id === id);
  const to = from + dir;
  const problem = moveProblem(state.doc, id, to);
  if (problem) return toast(problem, "error");
  const features = state.doc.features.slice();
  const [f] = features.splice(from, 1);
  features.splice(to, 0, f);
  commit(withFeatures(state.doc, features));
}

/** Disables / enables an operation without deleting it. Disabling a sketch also disables what is built on it. */
export function toggleSuppressed(id: string) {
  if (state.edit || state.sketch) return;
  const f = getFeature(state.doc, id);
  if (!f) return;
  const on = !f.suppressed;
  const features = state.doc.features.map((x) => {
    const dependent = f.kind === "sketch" && (x.kind === "extrude" || x.kind === "revolve") && x.sketch === id;
    return x.id === id || dependent ? ({ ...x, suppressed: on || undefined } as Feature) : x;
  });
  commit(withFeatures(state.doc, features));
}

export function setDensity(density: number | undefined) {
  const { density: _old, ...rest } = state.doc.settings;
  void _old;
  commit({ ...state.doc, settings: density && density > 0 ? { ...rest, density } : rest, updatedAt: Date.now() });
}

// ------------------------------------------------------------------- updates --

export type UpdateStatus = "idle" | "checking" | "downloading" | "current" | "offline" | "failed" | "reloading";

/** The « Mise à jour » button: looks for a newer version and switches to it at once. */
export async function updateApp(report: (s: UpdateStatus) => void) {
  if (state.edit || state.sketch) return toast("Terminez d'abord l'opération en cours.", "error");
  if (state.updateReady) { report("reloading"); return applyUpdate(); }
  report("checking");
  const result = await checkForUpdate(undefined, () => report("downloading"));
  // no update system yet (first load still running): reloading fetches the published page
  if (result === "ready" || (result === null && navigator.onLine)) { report("reloading"); return applyUpdate(); }
  report(result ?? "offline");
}

/** Saves the project, then reloads so the new version (already cached by the service worker) takes over. */
export async function applyUpdate() {
  await saveNow();
  location.reload();
}
