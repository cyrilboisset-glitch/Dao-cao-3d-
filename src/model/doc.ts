import { textureById } from "./texture";
import { DECO_WIDTH } from "./deco";
import { THREAD_PROFILES } from "./threads";
// Document helpers: creation, defaults, labels, validation of imported projects.
import type { PatternFeature, Variable,
  DocumentModel, ExtrudeFeature, Feature, HoleFeature, PlaneDef, PrimitiveFeature, PrimitiveShape,
  RevolveFeature, SketchFeature, Vec3,
} from "./types";
import { DEFAULT_FILAMENT_ID, DEFAULT_PRINTER_ID } from "./profiles";
import { entityFields, newId } from "../sketch/entities";
import { evaluate, isIdentifier, RESERVED, type VarMap } from "./expr";

export const PROJECT_FORMAT = "dao-cao-3d-project";

export function createDoc(name = "Nouveau projet"): DocumentModel {
  const now = Date.now();
  return {
    version: 1,
    id: newId("p"),
    name,
    createdAt: now,
    updatedAt: now,
    settings: { printerId: DEFAULT_PRINTER_ID, filamentId: DEFAULT_FILAMENT_ID },
    features: [],
  };
}

export const withFeatures = (doc: DocumentModel, features: Feature[]): DocumentModel => ({ ...doc, features, updatedAt: Date.now() });

export const getFeature = (doc: DocumentModel, id: string) => doc.features.find((f) => f.id === id);

/** Can `id` move to position `to`? A sketch must stay before the extrusion/revolution that uses it. Returns a French reason when not. */
export function moveProblem(doc: DocumentModel, id: string, to: number): string | null {
  const from = doc.features.findIndex((f) => f.id === id);
  if (from < 0 || to < 0 || to >= doc.features.length || to === from) return "Déplacement impossible.";
  const next = doc.features.slice();
  const [f] = next.splice(from, 1);
  next.splice(to, 0, f);
  const pos = new Map(next.map((x, i) => [x.id, i]));
  for (const x of next) {
    if ((x.kind === "extrude" || x.kind === "revolve") && (pos.get(x.sketch) ?? -1) > (pos.get(x.id) ?? 0)) {
      return "Une extrusion ou une révolution doit rester après son esquisse.";
    }
    if (x.kind === "pattern" && (pos.get(x.source) ?? -1) > (pos.get(x.id) ?? 0)) {
      return "Une répétition doit rester après l'opération qu'elle répète.";
    }
  }
  return null;
}

export function replaceFeature(doc: DocumentModel, f: Feature): DocumentModel {
  return withFeatures(doc, doc.features.map((x) => (x.id === f.id ? f : x)));
}

// ----------------------------------------------------------------- planes ---

export const PLANES: { id: string; label: string; plane: PlaneDef }[] = [
  { id: "top", label: "Dessus (XY)", plane: { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] } },
  { id: "front", label: "Face (XZ)", plane: { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, -1, 0] } },
  { id: "right", label: "Côté (YZ)", plane: { origin: [0, 0, 0], xDir: [0, 1, 0], normal: [1, 0, 0] } },
];

/** Plane through a point of a face, from its outward normal. The in-plane x axis is chosen stably. */
export function planeFromFace(point: Vec3, normal: Vec3): PlaneDef {
  const n = unit(normal);
  // reference up: Z, unless the face is (nearly) horizontal, then Y... gives x = up × n normalised
  const ref: Vec3 = Math.abs(n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
  let x = cross(ref, n);
  x = unit(x);
  // snap the origin to the plane's own point: sketches are positioned relative to the tapped point
  return { origin: point.map((v) => Math.round(v * 1e4) / 1e4) as Vec3, xDir: x.map((v) => Math.round(v * 1e9) / 1e9) as Vec3, normal: n.map((v) => Math.round(v * 1e9) / 1e9) as Vec3 };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// ------------------------------------------------------------ factories -----

export function defaultPrimitive(shape: PrimitiveShape, hasSolid: boolean): PrimitiveFeature {
  const base = { id: newId("f"), kind: "primitive" as const, shape, pos: [0, 0, 0] as Vec3, axis: "z" as const, mode: "union" as const };
  void hasSolid;
  switch (shape) {
    case "box": return { ...base, p: { w: 30, d: 20, h: 10 } };
    case "cylinder": return { ...base, p: { r: 10, h: 20 } };
    case "sphere": return { ...base, p: { r: 12 } };
    case "cone": return { ...base, p: { r: 12, r2: 0, h: 20 } };
    case "prism": return { ...base, p: { r: 6, n: 6, h: 10 } };
    case "trapezoid": return { ...base, p: { w: 12, w2: 20, d: 30, h: 8 } };
    case "screw": return { ...base, p: { r: 2.5, h: 20, pitch: 0.8 } };
    case "star": return { ...base, p: { d: 40, h: 4, n: 5 } };
    case "moon": case "snowflake": case "cane": return { ...base, p: { d: 40, h: 4, w: DECO_WIDTH[shape]!.value } };
    case "heart": case "tree": case "bauble": case "bell": return { ...base, p: { d: 40, h: 4 } };
  }
}

export function defaultSketch(plane: PlaneDef, name?: string): SketchFeature {
  return { id: newId("s"), kind: "sketch", plane, entities: [], name };
}

export function defaultExtrude(sketch: string, mode: ExtrudeFeature["mode"] = "union", dist = 10): ExtrudeFeature {
  return { id: newId("f"), kind: "extrude", sketch, dist, symmetric: false, flip: false, through: false, mode };
}

export function defaultRevolve(sketch: string): RevolveFeature {
  return { id: newId("f"), kind: "revolve", sketch, angle: 360, axis: "y", mode: "union" };
}

export const PATTERN_SOURCES = new Set(["primitive", "mesh", "extrude", "revolve", "hole"]);

export function defaultPattern(source: string, type: PatternFeature["type"] = "linear"): PatternFeature {
  return {
    id: newId("f"), kind: "pattern", source, type, count: 3, step: [20, 0, 0],
    center: [0, 0, 0], axis: [0, 0, 1], angle: 360, mirrorAxis: "x", offset: 0,
  };
}

export function defaultHole(point: Vec3, normal: Vec3): HoleFeature {
  return { id: newId("f"), kind: "hole", point, normal, dia: 5, depth: null, type: "simple", cbDia: 10, cbDepth: 3 };
}

// -------------------------------------------------------------- labels ------

export const SHAPE_LABEL: Record<PrimitiveShape, string> = { box: "Cube", cylinder: "Cylindre", sphere: "Sphère", cone: "Cône", prism: "Prisme", trapezoid: "Trapèze (queue d'aronde)", screw: "Tige filetée", star: "Étoile", moon: "Lune", heart: "Cœur", tree: "Sapin", snowflake: "Flocon", bauble: "Boule de Noël", bell: "Cloche", cane: "Sucre d'orge" };
export const MODE_LABEL = { union: "Ajouter", cut: "Enlever", intersect: "Intersection" } as const;

export function featureLabel(f: Feature, doc?: DocumentModel): string {
  if (f.name) return f.name;
  switch (f.kind) {
    case "pocket": return `Extrusion intérieure (parois ${fmt(f.t)}${f.through ? ", traversant" : ""})`;
    case "mesh": return `STL « ${f.file.slice(0, 22)}${f.file.length > 22 ? "…" : ""} » (${MODE_LABEL[f.mode].toLowerCase()})`;
    case "primitive": return `${SHAPE_LABEL[f.shape]} (${MODE_LABEL[f.mode].toLowerCase()})`;
    case "sketch": return "Esquisse";
    case "extrude": return f.mode === "cut" ? "Extrusion (enlever)" : f.mode === "intersect" ? "Extrusion (intersection)" : "Extrusion";
    case "revolve": return "Révolution";
    case "hole": return f.existing ? `Taraudage du trou Ø${fmt(f.dia)} pas ${fmt(f.thread?.pitch ?? 0)}` : f.thread?.size === "custom" ? `Trou taraudé pas ${fmt(f.thread.pitch ?? 0)}` : f.thread ? `Trou ${f.thread.size} (${f.thread.kind === "tap" ? "taraudage" : "passage"})` : f.type === "cbore" ? "Trou lamé" : f.type === "csink" ? "Trou fraisé" : "Trou";
    case "fillet": return `Congé R${fmt(f.r)}`;
    case "chamfer": return f.d2 !== undefined && f.d2 !== f.d ? `Chanfrein ${fmt(f.d)} × ${fmt(f.d2)}` : `Chanfrein ${fmt(f.d)}`;
    case "shell": return `Coque ${fmt(f.t)}`;
    case "thread": return `Filet ${f.profile && f.profile !== "iso" ? THREAD_PROFILES[f.profile].label + " " : ""}${fmt(f.pitch)} mm sur Ø${fmt(f.r * 2)}`;
    case "text": return `Texte « ${f.text.replace(/\s+/g, " ").slice(0, 18)}${f.text.length > 18 ? "…" : ""} » (${f.mode === "raised" ? "relief" : "gravé"})`;
    case "texture": return `Texture « ${textureById(f.tex)?.label ?? f.tex} » (${f.faces.length} face${f.faces.length > 1 ? "s" : ""})`;
    case "pattern": return f.type === "mirror" ? "Symétrie" : f.type === "circular" ? `Répétition circulaire ×${f.count}` : `Répétition linéaire ×${f.count}`;
  }
  void doc;
}

export const fmt = (v: number, d = 2): string => String(Math.round(v * 10 ** d) / 10 ** d).replace(".", ",");

/** Sketch ids already used by an extrusion or a revolution. */
export function usedSketches(doc: DocumentModel): Set<string> {
  const s = new Set<string>();
  for (const f of doc.features) if (f.kind === "extrude" || f.kind === "revolve") s.add(f.sketch);
  return s;
}

// ------------------------------------------------------------ import/export --

export interface ProjectFile {
  format: typeof PROJECT_FORMAT;
  version: 1;
  doc: DocumentModel;
}

export function serializeProject(doc: DocumentModel): string {
  const file: ProjectFile = { format: PROJECT_FORMAT, version: 1, doc };
  return JSON.stringify(file);
}

const isVec = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));
const KINDS = new Set(["pocket", "mesh", "primitive", "sketch", "extrude", "revolve", "hole", "fillet", "chamfer", "pattern", "shell", "thread", "text", "texture"]);

/** Parses and validates an imported project. Throws a French message on any problem. */
export function parseProject(text: string): DocumentModel {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Ce fichier n'est pas un projet valide (JSON illisible).");
  }
  const file = raw as Partial<ProjectFile>;
  if (!file || file.format !== PROJECT_FORMAT || !file.doc) throw new Error("Ce fichier n'est pas un projet de cette application.");
  if (file.version !== 1) throw new Error("Ce projet vient d'une version plus récente de l'application.");
  const d = file.doc as DocumentModel;
  if (typeof d.name !== "string" || !Array.isArray(d.features)) throw new Error("Le projet est incomplet.");
  const ids = new Set<string>();
  for (const f of d.features as Feature[]) {
    if (!f || typeof f.id !== "string" || !KINDS.has(f.kind)) throw new Error("Le projet contient une opération inconnue.");
    if (ids.has(f.id)) throw new Error("Le projet contient des identifiants en double.");
    ids.add(f.id);
    if (f.kind === "sketch" && (!isVec(f.plane?.origin, 3) || !isVec(f.plane?.xDir, 3) || !isVec(f.plane?.normal, 3) || !Array.isArray(f.entities))) {
      throw new Error("Une esquisse du projet est endommagée.");
    }
    if (f.kind === "pocket" && (!isVec(f.face?.point, 3) || !isVec(f.face?.normal, 3) || !Number.isFinite(f.t) || !Number.isFinite(f.bottom))) throw new Error("Une extrusion intérieure du projet est endommagée.");
    if (f.kind === "mesh" && (!isVec(f.pos, 3) || !isVec(f.rot, 3) || !(f.scale > 0) || typeof f.data !== "string" || typeof f.file !== "string")) throw new Error("Une pièce STL du projet est endommagée.");
    if (f.kind === "primitive" && (!isVec(f.pos, 3) || typeof f.p !== "object")) throw new Error("Une forme du projet est endommagée.");
    if (f.kind === "sketch" && f.constraints !== undefined) {
      const okC = Array.isArray(f.constraints) && f.constraints.every((c) => c && typeof c.id === "string" && ["horizontal", "vertical", "parallel", "perpendicular", "equal", "coincident", "equalRadius", "tangent"].includes(c.type)
        && typeof c.a?.e === "string" && Number.isInteger(c.a?.i) && (!("b" in c) || (typeof (c as { b?: { e?: unknown } }).b?.e === "string")));
      if (!okC) throw new Error("Les contraintes d'une esquisse du projet sont endommagées.");
    }
    if (f.kind === "shell" && (!Array.isArray(f.faces) || !f.faces.every((r) => isVec(r.point, 3) && isVec(r.normal, 3)))) throw new Error("Une coque du projet est endommagée.");
    if (f.kind === "text") {
      const r = f.region;
      if (typeof f.text !== "string" || !r || !isVec(r.o, 3) || !isVec(r.u, 3) || !isVec(r.v, 3) || !isVec(r.n, 3) || !Number.isFinite(r.w) || !Number.isFinite(r.h)) throw new Error("Un texte du projet est endommagé.");
    }
    if (f.kind === "texture" && (!Array.isArray(f.faces) || !f.faces.every((r) => isVec(r.point, 3) && typeof r.type === "string") || typeof f.tex !== "string" || !Number.isFinite(f.pitch) || !Number.isFinite(f.depth))) throw new Error("Une texture du projet est endommagée.");
    if (f.kind === "thread" && (!isVec(f.point, 3) || !isVec(f.dir, 3) || !["r", "pitch", "length", "offset", "rodLen"].every((k) => Number.isFinite((f as unknown as Record<string, number>)[k])))) throw new Error("Un filetage du projet est endommagé.");
    if (f.kind === "thread" && f.profile !== undefined && !(f.profile in THREAD_PROFILES)) throw new Error("Un filetage du projet est endommagé.");
    if (f.kind === "hole" && (!isVec(f.point, 3) || !isVec(f.normal, 3))) throw new Error("Un trou du projet est endommagé.");
    if ((f.kind === "fillet" || f.kind === "chamfer") && (!Array.isArray(f.edges) || !f.edges.every((e) => isVec(e.mid, 3) && Number.isFinite(e.len)))) {
      throw new Error("Une opération du projet est endommagée.");
    }
  }
  const now = Date.now();
  return {
    version: 1,
    id: newId("p"), // an imported project never overwrites an existing one
    name: d.name.slice(0, 120) || "Projet importé",
    createdAt: typeof d.createdAt === "number" ? d.createdAt : now,
    updatedAt: now,
    settings: {
      printerId: typeof d.settings?.printerId === "string" ? d.settings.printerId : DEFAULT_PRINTER_ID,
      filamentId: typeof d.settings?.filamentId === "string" ? d.settings.filamentId : DEFAULT_FILAMENT_ID,
      ...(typeof d.settings?.density === "number" && d.settings.density > 0 && d.settings.density < 30 ? { density: d.settings.density } : {}),
    },
    features: d.features.map((f) => {
      if (f.bind === undefined) return f;
      const bind = typeof f.bind === "object" && f.bind ? Object.fromEntries(Object.entries(f.bind).filter(([k, v]) => isParamKey(k) && typeof v === "string")) : {};
      return { ...f, bind };
    }),
    variables: cleanVariables(d.variables),
  };
}

function cleanVariables(raw: unknown): Variable[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new Error("Les variables du projet sont endommagées.");
  const vars = raw.map((v) => ({ name: String((v as Variable)?.name ?? ""), expr: String((v as Variable)?.expr ?? "") }));
  const problem = variableProblem(vars);
  if (problem) throw new Error(`Variables du projet : ${problem}`);
  return vars;
}

// ------------------------------------------------------------ named variables --

/** Numeric parameters that can be driven by a variable. `scale`: displayed value = stored value × scale (diameter vs radius). */
export const PARAMS: Record<string, { get: (f: Feature) => number | undefined; set: (f: Feature, v: number) => Feature }> = {
  dist: { get: (f) => (f.kind === "extrude" ? f.dist : undefined), set: (f, v) => (f.kind === "extrude" ? { ...f, dist: v } : f) },
  angle: { get: (f) => (f.kind === "revolve" ? f.angle : undefined), set: (f, v) => (f.kind === "revolve" ? { ...f, angle: v } : f) },
  dia: { get: (f) => (f.kind === "hole" ? f.dia : undefined), set: (f, v) => (f.kind === "hole" ? { ...f, dia: v } : f) },
  depth: { get: (f) => (f.kind === "hole" ? f.depth ?? undefined : undefined), set: (f, v) => (f.kind === "hole" ? { ...f, depth: v } : f) },
  cbDia: { get: (f) => (f.kind === "hole" ? f.cbDia : undefined), set: (f, v) => (f.kind === "hole" ? { ...f, cbDia: v } : f) },
  cbDepth: { get: (f) => (f.kind === "hole" ? f.cbDepth : undefined), set: (f, v) => (f.kind === "hole" ? { ...f, cbDepth: v } : f) },
  r: { get: (f) => (f.kind === "fillet" ? f.r : undefined), set: (f, v) => (f.kind === "fillet" ? { ...f, r: v } : f) },
  d: { get: (f) => (f.kind === "chamfer" ? f.d : undefined), set: (f, v) => (f.kind === "chamfer" ? { ...f, d: v } : f) },
};
PARAMS.d2 = { get: (f) => (f.kind === "chamfer" ? f.d2 : undefined), set: (f, v) => (f.kind === "chamfer" ? { ...f, d2: v } : f) };
PARAMS["h.pitch"] = { get: (f) => (f.kind === "hole" ? f.thread?.pitch : undefined), set: (f, v) => (f.kind === "hole" && f.thread ? { ...f, thread: { ...f.thread, pitch: v } } : f) };
PARAMS["thread.pitch"] = { get: (f) => (f.kind === "thread" ? f.pitch : undefined), set: (f, v) => (f.kind === "thread" ? { ...f, pitch: v } : f) };
PARAMS["thread.length"] = { get: (f) => (f.kind === "thread" ? f.length : undefined), set: (f, v) => (f.kind === "thread" ? { ...f, length: v } : f) };
PARAMS["thread.offset"] = { get: (f) => (f.kind === "thread" ? f.offset : undefined), set: (f, v) => (f.kind === "thread" ? { ...f, offset: v } : f) };
PARAMS.t = { get: (f) => (f.kind === "shell" ? f.t : undefined), set: (f, v) => (f.kind === "shell" ? { ...f, t: v } : f) };
PARAMS["texture.pitch"] = { get: (f) => (f.kind === "texture" ? f.pitch : undefined), set: (f, v) => (f.kind === "texture" ? { ...f, pitch: v } : f) };
PARAMS["texture.depth"] = { get: (f) => (f.kind === "texture" ? f.depth : undefined), set: (f, v) => (f.kind === "texture" ? { ...f, depth: v } : f) };
PARAMS["text.depth"] = { get: (f) => (f.kind === "text" ? f.depth : undefined), set: (f, v) => (f.kind === "text" ? { ...f, depth: v } : f) };
PARAMS["text.margin"] = { get: (f) => (f.kind === "text" ? f.margin : undefined), set: (f, v) => (f.kind === "text" ? { ...f, margin: v } : f) };
PARAMS["text.size"] = { get: (f) => (f.kind === "text" ? f.size : undefined), set: (f, v) => (f.kind === "text" ? { ...f, size: v } : f) };
for (const k of ["w", "w2", "d", "h", "pitch"] as const) {
  PARAMS[`p.${k}`] = {
    get: (f) => (f.kind === "primitive" ? f.p[k] : undefined),
    set: (f, v) => (f.kind === "primitive" ? { ...f, p: { ...f.p, [k]: v } } : f),
  };
}
for (const [k, i] of [["x", 0], ["y", 1], ["z", 2]] as const) {
  PARAMS[`pos.${k}`] = {
    get: (f) => (f.kind === "primitive" || f.kind === "mesh" ? f.pos[i] : undefined),
    set: (f, v) => (f.kind === "primitive" || f.kind === "mesh" ? { ...f, pos: f.pos.map((c, j) => (j === i ? v : c)) as Vec3 } : f),
  };
}
PARAMS["pocket.t"] = { get: (f) => (f.kind === "pocket" ? f.t : undefined), set: (f, v) => (f.kind === "pocket" ? { ...f, t: v } : f) };
PARAMS["pocket.bottom"] = { get: (f) => (f.kind === "pocket" ? f.bottom : undefined), set: (f, v) => (f.kind === "pocket" ? { ...f, bottom: v } : f) };
PARAMS["mesh.scale"] = { get: (f) => (f.kind === "mesh" ? f.scale : undefined), set: (f, v) => (f.kind === "mesh" ? { ...f, scale: v } : f) };
// Cylinder, sphere and cone show a diameter but store a radius.
for (const k of ["r", "r2"] as const) {
  PARAMS[`p.${k}`] = {
    get: (f) => (f.kind === "primitive" && f.p[k] !== undefined ? f.p[k]! * 2 : undefined),
    set: (f, v) => (f.kind === "primitive" ? { ...f, p: { ...f.p, [k]: v / 2 } } : f),
  };
}

/** Sketch dimensions are bound with keys `e:<entityId>:<fieldKey>` (the fields of entityFields: w, h, d, r, x, y, l0 …). */
export const sketchBindKey = (entityId: string, field: string) => `e:${entityId}:${field}`;
export const isParamKey = (k: string) => k in PARAMS || /^e:[^:]+:[^:]+$/.test(k);

/** Applies one evaluated value to a bound parameter. Returns the new feature (or the same one when nothing changes). */
function applyOne(f: Feature, key: string, v: number): Feature {
  if (key.startsWith("e:")) {
    if (f.kind !== "sketch") return f;
    const [, id, field] = key.split(":");
    const e = f.entities.find((x) => x.id === id);
    const fld = e && entityFields(e).find((x) => x.key === field);
    if (!e || !fld || !Number.isFinite(v) || Math.abs(fld.value - v) <= 1e-9) return f;
    if (fld.unit === "mm" && v <= 0 && (fld.min ?? 0) === 0 && fld.key !== "r") return f;
    return { ...f, entities: f.entities.map((x) => (x.id === id ? fld.set(v) : x)) };
  }
  const p = PARAMS[key];
  if (!p || p.get(f) === undefined) return f;
  if (!(v > 0 || key === "angle" || key.startsWith("pos."))) return f;
  return Math.abs((p.get(f) ?? 0) - v) > 1e-12 ? p.set(f, v) : f;
}

/** Evaluates all variables. Returns the values and one error message per broken variable. */
export function variableValues(doc: DocumentModel): { values: VarMap; errors: Record<string, string> } {
  const values: VarMap = {};
  const errors: Record<string, string> = {};
  for (const v of doc.variables ?? []) {
    try { values[v.name] = evaluate(v.expr, values); } catch (e) { errors[v.name] = (e as Error).message; }
  }
  return { values, errors };
}

/** Re-evaluates every bound parameter and writes the numbers into the features. Bindings that fail keep their last value. */
export function applyBindings(doc: DocumentModel): DocumentModel {
  const { values } = variableValues(doc);
  let changed = false;
  const features = doc.features.map((f) => {
    if (!f.bind) return f;
    let out = f;
    for (const [key, expr] of Object.entries(f.bind)) {
      let v: number;
      try { v = evaluate(expr, values); } catch { continue; }
      const next = applyOne(out, key, v);
      if (next !== out) { out = next; changed = true; }
    }
    return out;
  });
  return changed ? { ...doc, features } : doc;
}

/** Why a variable list is not acceptable, or null. */
export function variableProblem(vars: Variable[]): string | null {
  const seen = new Set<string>();
  for (const v of vars) {
    if (!isIdentifier(v.name)) return `Nom invalide : « ${v.name} » (lettres, chiffres et _, sans espace, sans chiffre au début).`;
    if (RESERVED.has(v.name)) return `« ${v.name} » est réservé (fonction ou constante).`;
    if (seen.has(v.name)) return `Le nom « ${v.name} » est utilisé deux fois.`;
    seen.add(v.name);
  }
  return null;
}
