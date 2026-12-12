// "Aides fixation": shapes of a sketch that mark where a link to another project goes. They are never extruded.
// This module reads them from a project (position, size, kind) and decides whether two projects carry the same layout.
import type { DocumentModel, PlaneDef, SketchEntity, Vec2, Vec3 } from "./types";

export type AnchorKind = "circle" | "rect" | "polygon" | "triangle" | "shape";

export interface Anchor {
  id: string;
  sketchId: string;
  entityId: string;
  kind: AnchorKind;
  /** Centre in world coordinates (mm). */
  center: Vec3;
  /** Circle: diameter. Rectangle: extent along world X (w) and Y (l). Regular polygon / triangle: circumradius r and number of sides n. */
  d?: number; w?: number; l?: number; r?: number; n?: number;
  label: string;
  /** Why this anchor cannot carry a link yet (shown to the user), if so. */
  problem?: string;
  entity: SketchEntity;
  plane: PlaneDef;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const fmt = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");

/** World position of a point of a sketch plane (the plane's y axis is normal × x, as in the engine). */
export function planePoint(plane: PlaneDef, p: Vec2): Vec3 {
  const x = norm(plane.xDir), y = norm(cross(norm(plane.normal), x));
  return [plane.origin[0] + x[0] * p[0] + y[0] * p[1], plane.origin[1] + x[1] * p[0] + y[1] * p[1], plane.origin[2] + x[2] * p[0] + y[2] * p[1]];
}

/** Centre of a closed shape in its plane, or null for an open or unsupported one. */
export function entityCentre(e: SketchEntity): Vec2 | null {
  switch (e.type) {
    case "circle": case "ellipse": case "polygon": return e.c;
    case "rect": return [(e.p1[0] + e.p2[0]) / 2, (e.p1[1] + e.p2[1]) / 2];
    case "poly": {
      if (!e.closed || e.pts.length < 3) return null;
      return [e.pts.reduce((s, p) => s + p[0], 0) / e.pts.length, e.pts.reduce((s, p) => s + p[1], 0) / e.pts.length];
    }
    default: return null;
  }
}

/** The anchors (fixing helpers) of a project, in the order they were drawn. */
export function anchorsOf(doc: DocumentModel): Anchor[] {
  const out: Anchor[] = [];
  for (const f of doc.features) {
    if (f.kind !== "sketch" || f.suppressed) continue;
    const n = norm(f.plane.normal), x = norm(f.plane.xDir);
    const up = n[2] > 0.999;
    const alongX = Math.abs(x[0]) > 0.999, alongY = Math.abs(x[1]) > 0.999;
    for (const e of f.entities) {
      if (!e.anchor) continue;
      const c2 = entityCentre(e);
      const base = { id: `${f.id}:${e.id}`, sketchId: f.id, entityId: e.id, entity: e, plane: f.plane };
      if (!c2) { out.push({ ...base, kind: "shape", center: [0, 0, 0], label: "Forme ouverte ou non prise en charge", problem: "Une aide fixation doit être une forme fermée (cercle, rectangle, polygone, triangle)." }); continue; }
      const center = planePoint(f.plane, c2);
      let a: Anchor;
      switch (e.type) {
        case "circle": a = { ...base, kind: "circle", center, d: 2 * e.r, label: `Rond Ø${fmt(2 * e.r)}` }; break;
        case "rect": {
          const w = Math.abs(e.p2[0] - e.p1[0]), l = Math.abs(e.p2[1] - e.p1[1]);
          a = alongY && !alongX ? { ...base, kind: "rect", center, w: l, l: w, label: `Rectangle ${fmt(l)} × ${fmt(w)}` } : { ...base, kind: "rect", center, w, l, label: `Rectangle ${fmt(w)} × ${fmt(l)}` };
          break;
        }
        case "polygon": a = { ...base, kind: e.n === 3 ? "triangle" : "polygon", center, r: e.r, n: e.n, label: e.n === 3 ? `Triangle R${fmt(e.r)}` : `Polygone ${e.n} côtés R${fmt(e.r)}` }; break;
        case "poly": a = { ...base, kind: e.pts.length === 3 ? "triangle" : "shape", center, n: e.pts.length, label: e.pts.length === 3 ? "Triangle" : `Contour à ${e.pts.length} points` }; break;
        default: a = { ...base, kind: "shape", center, label: "Ellipse" };
      }
      if (!up) a.problem = "Cette aide fixation n'est pas sur une face horizontale tournée vers le haut : les fixations se posent sur le dessus d'une pièce.";
      else if (!alongX && !alongY && a.kind === "rect") a.problem = "Le plan de cette esquisse est tourné par rapport aux axes X et Y.";
      out.push(a);
    }
  }
  return out;
}

export interface AnchorMatch {
  ok: boolean;
  /** For each anchor of A, the index of the anchor of B it faces. */
  mapping: number[];
  /** Largest difference between two spacings (mm). */
  error: number;
  reason?: string;
}

const dist2 = (a: Anchor, b: Anchor) => Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1]);
const sameKind = (a: Anchor, b: Anchor) => a.kind === b.kind && (a.kind !== "polygon" || a.n === b.n);

/**
 * Do two projects carry the same layout of anchors? The spacings between anchors (distance between every pair of centres)
 * must be equal, whatever the position of the layout in each project: the second part may be turned over or rotated
 * when assembled, and a reflection keeps all the distances. Each anchor must face one of the same kind.
 */
export function matchAnchors(a: Anchor[], b: Anchor[], tol = 0.15): AnchorMatch {
  const fail = (reason: string): AnchorMatch => ({ ok: false, mapping: [], error: Infinity, reason });
  if (!a.length || !b.length) return fail("Il faut au moins une aide fixation dans chaque projet.");
  if (a.length !== b.length) return fail(`Ce projet a ${a.length} aide${a.length > 1 ? "s" : ""} fixation, l'autre en a ${b.length}.`);
  if (a.length > 8) return fail("Au plus 8 aides fixation par liaison.");
  const n = a.length;
  const da = a.map((p) => a.map((q) => dist2(p, q)));
  const db = b.map((p) => b.map((q) => dist2(p, q)));
  let best: { map: number[]; err: number } | null = null;
  const map: number[] = [];
  const used = new Array(n).fill(false);
  const walk = (i: number, err: number) => {
    if (best && err >= best.err) return;
    if (i === n) { best = { map: [...map], err }; return; }
    for (let j = 0; j < n; j++) {
      if (used[j] || !sameKind(a[i], b[j])) continue;
      let e = err;
      for (let k = 0; k < i; k++) e = Math.max(e, Math.abs(da[i][k] - db[j][map[k]]));
      if (e > tol) continue;
      used[j] = true; map[i] = j;
      walk(i + 1, e);
      used[j] = false;
    }
  };
  walk(0, 0);
  const found = best as { map: number[]; err: number } | null;
  if (!found) {
    const kindsOk = [...a].every((p) => b.some((q) => sameKind(p, q)));
    return fail(kindsOk
      ? `Les espacements ne sont pas les mêmes dans les deux projets (tolérance ${fmt(tol)} mm).`
      : "Les formes des aides fixation ne se correspondent pas (rond avec rond, rectangle avec rectangle…).");
  }
  return { ok: true, mapping: found.map, error: found.err };
}
