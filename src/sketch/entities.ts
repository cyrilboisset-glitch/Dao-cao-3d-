// Sketch entity operations: creation, editable dimensions ("cotes"), drag handles, snapping
// points, hit-testing and outlines. Pure functions on immutable data.
import type { SketchEntity, Vec2 } from "../model/types";
import {
  add, arcFromThree, circumcircle, cross, dist, distToSegment, len, mul, norm, same, sub,
} from "./geometry";
import { polySegments, polygonVertices, rectCorners, rectRadius, type Seg } from "./profile";
import { sampleArc } from "./geometry";

let counter = 0;
export const newId = (prefix = "e") => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export type PolyEntity = Extract<SketchEntity, { type: "poly" }>;
export type RectEntity = Extract<SketchEntity, { type: "rect" }>;
export type ArcEntity = Extract<SketchEntity, { type: "arc" }>;

const MIN = 0.01;

// ----------------------------------------------------------- constructors ---

export function makeRect(a: Vec2, b: Vec2, r = 0): RectEntity {
  return { id: newId(), type: "rect", p1: [Math.min(a[0], b[0]), Math.min(a[1], b[1])], p2: [Math.max(a[0], b[0]), Math.max(a[1], b[1])], r };
}
export const makeCircle = (c: Vec2, r: number): SketchEntity => ({ id: newId(), type: "circle", c, r });
export const makeEllipse = (c: Vec2, rx: number, ry: number): SketchEntity => ({ id: newId(), type: "ellipse", c, rx, ry });
export const makePolygon = (c: Vec2, r: number, n = 6, rot = 0): SketchEntity => ({ id: newId(), type: "polygon", c, r, n, rot });
export const makeArc = (p1: Vec2, pm: Vec2, p2: Vec2): ArcEntity => ({ id: newId(), type: "arc", p1, pm, p2 });
export const makePoly = (pts: Vec2[], closed: boolean): PolyEntity => ({ id: newId(), type: "poly", pts, closed, radii: pts.map(() => 0) });

/** Whether an entity is large enough to exist (used to drop accidental taps). */
export function isDegenerate(e: SketchEntity): boolean {
  switch (e.type) {
    case "rect": return Math.abs(e.p2[0] - e.p1[0]) < MIN || Math.abs(e.p2[1] - e.p1[1]) < MIN;
    case "circle": return e.r < MIN;
    case "ellipse": return e.rx < MIN || e.ry < MIN;
    case "polygon": return e.r < MIN;
    case "arc": return !arcFromThree(e.p1, e.pm, e.p2) || dist(e.p1, e.p2) < MIN;
    case "poly": return e.pts.length < 2 || e.pts.every((p) => same(p, e.pts[0], MIN));
  }
}

// ---------------------------------------------------------------- move ------

export function translateEntity(e: SketchEntity, d: Vec2): SketchEntity {
  const t = (p: Vec2): Vec2 => add(p, d);
  switch (e.type) {
    case "poly": return { ...e, pts: e.pts.map(t) };
    case "rect": return { ...e, p1: t(e.p1), p2: t(e.p2) };
    case "circle": case "ellipse": case "polygon": return { ...e, c: t(e.c) };
    case "arc": return { ...e, p1: t(e.p1), pm: t(e.pm), p2: t(e.p2) };
  }
}

// ------------------------------------------------------------- arcs ---------

export interface ArcDescription { R: number; chord: number; side: 1 | -1; major: boolean }

export function describeArc(e: ArcEntity): ArcDescription | null {
  const g = arcFromThree(e.p1, e.pm, e.p2);
  if (!g) return null;
  const chord = dist(e.p1, e.p2);
  const dir = norm(sub(e.p2, e.p1));
  const side = cross(dir, sub(e.pm, e.p1)) >= 0 ? 1 : -1;
  const sag = Math.abs(cross(dir, sub(e.pm, e.p1)));
  return { R: g.r, chord, side, major: sag > g.r };
}

/** Arc with endpoints p1, p2 and radius R, on a given side of the chord, minor or major. */
export function arcWithRadius(p1: Vec2, p2: Vec2, R: number, side: 1 | -1, major: boolean): Vec2 {
  const chord = dist(p1, p2);
  const h = chord / 2;
  const Rr = Math.max(R, h + 1e-9);
  const d = Math.sqrt(Math.max(0, Rr * Rr - h * h));
  const dir = norm(sub(p2, p1));
  const n: Vec2 = [-dir[1] * side, dir[0] * side];
  const k = mul(add(p1, p2), 0.5);
  const sag = major ? Rr + d : Rr - d;
  return add(k, mul(n, sag));
}

// -------------------------------------------------------------- fields ------

export interface Field {
  key: string;
  label: string;
  value: number;
  unit: "mm" | "°" | "";
  int?: boolean;
  /** Minimum accepted value (default: > 0 for sizes). */
  min?: number;
  /** Where the dimension label sits on the canvas (undefined = inspector only). */
  anchor?: Vec2;
  set: (v: number) => SketchEntity;
}

export function entityFields(e: SketchEntity): Field[] {
  switch (e.type) {
    case "rect": {
      const w = Math.abs(e.p2[0] - e.p1[0]);
      const h = Math.abs(e.p2[1] - e.p1[1]);
      const f: Field[] = [
        { key: "w", label: "Largeur", value: w, unit: "mm", anchor: [(e.p1[0] + e.p2[0]) / 2, Math.min(e.p1[1], e.p2[1])], set: (v) => ({ ...e, p2: [e.p1[0] + Math.max(v, MIN), e.p2[1]] }) },
        { key: "h", label: "Hauteur", value: h, unit: "mm", anchor: [Math.max(e.p1[0], e.p2[0]), (e.p1[1] + e.p2[1]) / 2], set: (v) => ({ ...e, p2: [e.p2[0], e.p1[1] + Math.max(v, MIN)] }) },
        { key: "r", label: "Congé 2D (rayon)", value: e.r, unit: "mm", min: 0, set: (v) => ({ ...e, r: Math.max(0, v) }) },
        { key: "x", label: "X (coin bas-gauche)", value: e.p1[0], unit: "mm", min: -Infinity, set: (v) => ({ ...e, p1: [v, e.p1[1]], p2: [v + w, e.p2[1]] }) },
        { key: "y", label: "Y (coin bas-gauche)", value: e.p1[1], unit: "mm", min: -Infinity, set: (v) => ({ ...e, p1: [e.p1[0], v], p2: [e.p2[0], v + h] }) },
      ];
      return f;
    }
    case "circle":
      return [
        { key: "d", label: "Diamètre", value: e.r * 2, unit: "mm", anchor: add(e.c, [e.r * Math.SQRT1_2, e.r * Math.SQRT1_2]), set: (v) => ({ ...e, r: Math.max(v, MIN) / 2 }) },
        { key: "x", label: "Centre X", value: e.c[0], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [v, e.c[1]] }) },
        { key: "y", label: "Centre Y", value: e.c[1], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [e.c[0], v] }) },
      ];
    case "ellipse":
      return [
        { key: "w", label: "Largeur", value: e.rx * 2, unit: "mm", anchor: add(e.c, [0, -e.ry]), set: (v) => ({ ...e, rx: Math.max(v, MIN) / 2 }) },
        { key: "h", label: "Hauteur", value: e.ry * 2, unit: "mm", anchor: add(e.c, [e.rx, 0]), set: (v) => ({ ...e, ry: Math.max(v, MIN) / 2 }) },
        { key: "x", label: "Centre X", value: e.c[0], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [v, e.c[1]] }) },
        { key: "y", label: "Centre Y", value: e.c[1], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [e.c[0], v] }) },
      ];
    case "polygon":
      return [
        { key: "r", label: "Rayon (centre → sommet)", value: e.r, unit: "mm", anchor: add(e.c, [e.r * Math.cos(e.rot), e.r * Math.sin(e.rot)]), set: (v) => ({ ...e, r: Math.max(v, MIN) }) },
        { key: "n", label: "Nombre de côtés", value: e.n, unit: "", int: true, min: 3, set: (v) => ({ ...e, n: Math.max(3, Math.min(64, Math.round(v))) }) },
        { key: "rot", label: "Rotation", value: (e.rot * 180) / Math.PI, unit: "°", min: -Infinity, set: (v) => ({ ...e, rot: (v * Math.PI) / 180 }) },
        { key: "x", label: "Centre X", value: e.c[0], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [v, e.c[1]] }) },
        { key: "y", label: "Centre Y", value: e.c[1], unit: "mm", min: -Infinity, set: (v) => ({ ...e, c: [e.c[0], v] }) },
      ];
    case "arc": {
      const a = describeArc(e);
      if (!a) return [];
      return [
        { key: "R", label: "Rayon", value: a.R, unit: "mm", anchor: e.pm, set: (v) => ({ ...e, pm: arcWithRadius(e.p1, e.p2, v, a.side, a.major) }) },
        {
          key: "c", label: "Corde", value: a.chord, unit: "mm",
          set: (v) => {
            const dir = norm(sub(e.p2, e.p1));
            const p2 = add(e.p1, mul(dir, Math.max(v, MIN)));
            return { ...e, p2, pm: arcWithRadius(e.p1, p2, a.R, a.side, a.major) };
          },
        },
      ];
    }
    case "poly": {
      const n = e.pts.length;
      const m = e.closed ? n : n - 1;
      const f: Field[] = [];
      for (let k = 0; k < m; k++) {
        const a = e.pts[k];
        const b = e.pts[(k + 1) % n];
        const L = dist(a, b);
        f.push({
          key: `l${k}`, label: `Côté ${k + 1}`, value: L, unit: "mm", anchor: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          set: (v) => {
            const dir = L < MIN ? ([1, 0] as Vec2) : norm(sub(b, a));
            const delta = mul(dir, Math.max(v, MIN) - L);
            const pts = e.pts.map((p) => [...p] as Vec2);
            if (e.closed && k === n - 1) pts[n - 1] = sub(pts[0], mul(dir, Math.max(v, MIN)));
            else for (let i = k + 1; i < n; i++) pts[i] = add(pts[i], delta);
            return { ...e, pts };
          },
        });
      }
      for (let i = 0; i < n; i++) {
        const eligible = e.closed ? n >= 3 : i > 0 && i < n - 1;
        if (!eligible || !(e.radii[i] > 0)) continue;
        f.push({ key: `r${i}`, label: `Congé 2D, sommet ${i + 1}`, value: e.radii[i], unit: "mm", min: 0, set: (v) => setCornerRadius(e, i, v) });
      }
      return f;
    }
  }
}

// --------------------------------------------------------- corner fillets ---

export interface Corner { key: number | "r"; pos: Vec2 }

/** Corners that can receive a 2D fillet (polyline vertices, rectangle corners). */
export function cornerCandidates(e: SketchEntity): Corner[] {
  if (e.type === "rect") return rectCorners(e).map((p) => ({ key: "r" as const, pos: p }));
  if (e.type === "poly") {
    const n = e.pts.length;
    const out: Corner[] = [];
    for (let i = 0; i < n; i++) {
      if (e.closed ? n >= 3 : i > 0 && i < n - 1) out.push({ key: i, pos: e.pts[i] });
    }
    return out;
  }
  return [];
}

export function getCornerRadius(e: SketchEntity, key: number | "r"): number {
  if (e.type === "rect") return e.r;
  if (e.type === "poly" && typeof key === "number") return e.radii[key] ?? 0;
  return 0;
}

export function setCornerRadius(e: SketchEntity, key: number | "r", r: number): SketchEntity {
  const rr = Math.max(0, r);
  if (e.type === "rect") return { ...e, r: rr };
  if (e.type === "poly" && typeof key === "number") {
    const radii = e.pts.map((_, i) => e.radii[i] ?? 0);
    radii[key] = rr;
    return { ...e, radii };
  }
  return e;
}

/** Largest radius that fits at this corner (the engine clamps to this anyway). */
export function maxCornerRadius(e: SketchEntity, key: number | "r"): number {
  if (e.type === "rect") return Math.max(0.1, Math.min(Math.abs(e.p2[0] - e.p1[0]), Math.abs(e.p2[1] - e.p1[1])) / 2);
  if (e.type === "poly" && typeof key === "number") {
    const n = e.pts.length;
    const prev = e.pts[(key - 1 + n) % n], v = e.pts[key], next = e.pts[(key + 1) % n];
    const lu = dist(prev, v), lw = dist(next, v);
    if (lu < MIN || lw < MIN) return 1;
    const u = norm(sub(prev, v)), w = norm(sub(next, v));
    const phi = Math.acos(Math.max(-1, Math.min(1, u[0] * w[0] + u[1] * w[1])));
    return Math.max(0.1, 0.5 * Math.min(lu, lw) * Math.tan(phi / 2));
  }
  return 1;
}

// -------------------------------------------------------------- handles -----

export interface Handle { id: string; pos: Vec2 }

export function entityHandles(e: SketchEntity): Handle[] {
  switch (e.type) {
    case "poly": return e.pts.map((p, i) => ({ id: `p${i}`, pos: p }));
    case "rect": return [
      { id: "c00", pos: [e.p1[0], e.p1[1]] }, { id: "c10", pos: [e.p2[0], e.p1[1]] },
      { id: "c11", pos: [e.p2[0], e.p2[1]] }, { id: "c01", pos: [e.p1[0], e.p2[1]] },
    ];
    case "circle": return [{ id: "center", pos: e.c }, { id: "edge", pos: add(e.c, [e.r, 0]) }];
    case "ellipse": return [{ id: "center", pos: e.c }, { id: "rx", pos: add(e.c, [e.rx, 0]) }, { id: "ry", pos: add(e.c, [0, e.ry]) }];
    case "polygon": return [{ id: "center", pos: e.c }, { id: "vertex", pos: add(e.c, [e.r * Math.cos(e.rot), e.r * Math.sin(e.rot)]) }];
    case "arc": return [{ id: "p1", pos: e.p1 }, { id: "pm", pos: e.pm }, { id: "p2", pos: e.p2 }];
  }
}

export function moveHandle(e: SketchEntity, id: string, to: Vec2): SketchEntity {
  switch (e.type) {
    case "poly": {
      const i = Number(id.slice(1));
      const pts = e.pts.map((p) => p);
      pts[i] = to;
      return { ...e, pts };
    }
    case "rect": {
      const x = id === "c00" || id === "c01" ? "p1" : "p2";
      const y = id === "c00" || id === "c10" ? "p1" : "p2";
      const a: Vec2 = [x === "p1" ? to[0] : e.p1[0], y === "p1" ? to[1] : e.p1[1]];
      const b: Vec2 = [x === "p2" ? to[0] : e.p2[0], y === "p2" ? to[1] : e.p2[1]];
      return { ...e, p1: [Math.min(a[0], b[0]), Math.min(a[1], b[1])], p2: [Math.max(a[0], b[0]), Math.max(a[1], b[1])] };
    }
    case "circle":
      return id === "center" ? { ...e, c: to } : { ...e, r: Math.max(dist(e.c, to), MIN) };
    case "ellipse":
      if (id === "center") return { ...e, c: to };
      if (id === "rx") return { ...e, rx: Math.max(Math.abs(to[0] - e.c[0]), MIN) };
      return { ...e, ry: Math.max(Math.abs(to[1] - e.c[1]), MIN) };
    case "polygon":
      if (id === "center") return { ...e, c: to };
      return { ...e, r: Math.max(dist(e.c, to), MIN), rot: Math.atan2(to[1] - e.c[1], to[0] - e.c[0]) };
    case "arc":
      return { ...e, [id]: to } as ArcEntity;
  }
}

// ------------------------------------------------------ snapping + hits -----

/** Points other tools can snap to. */
export function entityKeyPoints(e: SketchEntity): Vec2[] {
  switch (e.type) {
    case "poly": {
      const out: Vec2[] = [...e.pts];
      const m = e.closed ? e.pts.length : e.pts.length - 1;
      for (let k = 0; k < m; k++) out.push([(e.pts[k][0] + e.pts[(k + 1) % e.pts.length][0]) / 2, (e.pts[k][1] + e.pts[(k + 1) % e.pts.length][1]) / 2]);
      return out;
    }
    case "rect": {
      const [x1, y1] = e.p1, [x2, y2] = e.p2, mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [mx, y1], [x2, my], [mx, y2], [x1, my], [mx, my]];
    }
    case "circle": return [e.c, add(e.c, [e.r, 0]), add(e.c, [-e.r, 0]), add(e.c, [0, e.r]), add(e.c, [0, -e.r])];
    case "ellipse": return [e.c, add(e.c, [e.rx, 0]), add(e.c, [-e.rx, 0]), add(e.c, [0, e.ry]), add(e.c, [0, -e.ry])];
    case "polygon": return [e.c, ...polygonVertices(e)];
    case "arc": {
      const g = circumcircle(e.p1, e.pm, e.p2);
      return g ? [e.p1, e.p2, e.pm, g.c] : [e.p1, e.p2];
    }
  }
}

export interface Path { pts: Vec2[]; closed: boolean }

const segPts = (segs: Seg[]): Vec2[] => {
  const pts: Vec2[] = [];
  for (const s of segs) {
    if (s.t === "l") pts.push(s.a);
    else pts.push(...sampleArc(s.a, s.m, s.b).slice(0, -1));
  }
  if (segs.length) pts.push(segs[segs.length - 1].b);
  return pts;
};

/** Outlines of an entity as polylines (arcs and curves sampled) for drawing and hit-testing. */
export function entityPaths(e: SketchEntity): Path[] {
  switch (e.type) {
    case "poly": {
      const segs = polySegments(e.pts, e.closed, e.radii);
      return segs.length ? [{ pts: segPts(segs), closed: e.closed }] : [];
    }
    case "rect": {
      const r = rectRadius(e);
      return [{ pts: segPts(polySegments(rectCorners(e), true, [r, r, r, r])), closed: true }];
    }
    case "polygon": return [{ pts: polygonVertices(e), closed: true }];
    case "circle": return [{ pts: ring(e.c, e.r, e.r), closed: true }];
    case "ellipse": return [{ pts: ring(e.c, e.rx, e.ry), closed: true }];
    case "arc": return [{ pts: sampleArc(e.p1, e.pm, e.p2), closed: false }];
  }
}

function ring(c: Vec2, rx: number, ry: number): Vec2[] {
  const n = 96;
  return Array.from({ length: n }, (_, i): Vec2 => [c[0] + rx * Math.cos((2 * Math.PI * i) / n), c[1] + ry * Math.sin((2 * Math.PI * i) / n)]);
}

/** Distance from p to the entity's outline. */
export function distanceToEntity(e: SketchEntity, p: Vec2): number {
  let best = Infinity;
  for (const path of entityPaths(e)) {
    const pts = path.pts;
    const n = path.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(p, pts[i], pts[(i + 1) % pts.length]));
  }
  return best;
}

/** Entity under the point (closest outline within tol), or null. Later entities win ties. */
export function pickEntity(entities: SketchEntity[], p: Vec2, tol: number): SketchEntity | null {
  let best: SketchEntity | null = null;
  let bd = tol;
  for (const e of entities) {
    const d = distanceToEntity(e, p);
    if (d <= bd) {
      best = e;
      bd = d;
    }
  }
  return best;
}

export function entityLength(a: Vec2, b: Vec2) { return len(sub(b, a)); }
