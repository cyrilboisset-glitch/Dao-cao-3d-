// Object snapping for the sketch editor: end points, midpoints, centres, quadrants, intersections,
// and (relative to the previous point) tangent and perpendicular points, plus "nearest on shape".
// Works on exact primitives (lines and circular arcs); ellipses are handled as fine polylines.
import type { SketchEntity, Vec2 } from "../model/types";
import { add, arcFromThree, dist, dot, lerp, sub, type ArcGeom } from "./geometry";
import { entityPaths } from "./entities";
import { polySegments, polygonVertices, rectCorners, rectRadius } from "./profile";

export type SnapKind = "end" | "mid" | "center" | "quad" | "inter" | "tangent" | "perp" | "near";
export const SNAP_KINDS: SnapKind[] = ["end", "mid", "center", "quad", "inter", "tangent", "perp", "near"];
export const SNAP_LABEL: Record<SnapKind, string> = {
  end: "Extrémité", mid: "Milieu", center: "Centre", quad: "Quadrant", inter: "Intersection",
  tangent: "Tangente", perp: "Perpendiculaire", near: "Sur la forme",
};
export type SnapKinds = Record<SnapKind, boolean>;
/** "Sur la forme" is off by default: it would fight the grid. */
export const DEFAULT_SNAP_KINDS: SnapKinds = { end: true, mid: true, center: true, quad: true, inter: true, tangent: true, perp: true, near: false };

export interface SnapPoint { p: Vec2; kind: SnapKind }

type Prim = { t: "l"; a: Vec2; b: Vec2 } | { t: "c"; c: Vec2; r: number; arc?: ArcGeom };

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const cache = new WeakMap<SketchEntity, Prim[]>();

function fromSegs(segs: ReturnType<typeof polySegments>): Prim[] {
  const out: Prim[] = [];
  for (const s of segs) {
    if (s.t === "l") out.push({ t: "l", a: s.a, b: s.b });
    else {
      const g = arcFromThree(s.a, s.m, s.b);
      if (g) out.push({ t: "c", c: g.c, r: g.r, arc: g });
      else out.push({ t: "l", a: s.a, b: s.b });
    }
  }
  return out;
}

export function primitives(e: SketchEntity): Prim[] {
  const hit = cache.get(e);
  if (hit) return hit;
  let out: Prim[] = [];
  switch (e.type) {
    case "poly": out = fromSegs(polySegments(e.pts, e.closed, e.radii)); break;
    case "rect": { const r = rectRadius(e); out = fromSegs(polySegments(rectCorners(e), true, [r, r, r, r])); break; }
    case "polygon": out = fromSegs(polySegments(polygonVertices(e), true, [])); break;
    case "circle": out = [{ t: "c", c: e.c, r: e.r }]; break;
    case "arc": { const g = arcFromThree(e.p1, e.pm, e.p2); out = g ? [{ t: "c", c: g.c, r: g.r, arc: g }] : [{ t: "l", a: e.p1, b: e.p2 }]; break; }
    case "ellipse":
      for (const path of entityPaths(e)) for (let i = 0; i < path.pts.length; i++) out.push({ t: "l", a: path.pts[i], b: path.pts[(i + 1) % path.pts.length] });
      break;
  }
  cache.set(e, out);
  return out;
}

const arcPoint = (g: ArcGeom, t: number): Vec2 => [g.c[0] + g.r * Math.cos(g.a1 + g.sweep * t), g.c[1] + g.r * Math.sin(g.a1 + g.sweep * t)];

/** True when p (assumed on the circle) lies on the arc's span. */
function onArc(pr: Extract<Prim, { t: "c" }>, p: Vec2): boolean {
  const g = pr.arc;
  if (!g) return true;
  const a = Math.atan2(p[1] - pr.c[1], p[0] - pr.c[0]);
  const rel = g.sweep >= 0 ? wrap(a - g.a1) : wrap(g.a1 - a);
  return rel <= Math.abs(g.sweep) + 1e-9;
}

function lineLine(p: Extract<Prim, { t: "l" }>, q: Extract<Prim, { t: "l" }>): Vec2[] {
  const r = sub(p.b, p.a), s = sub(q.b, q.a);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return [];
  const qp = sub(q.a, p.a);
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den;
  const u = (qp[0] * r[1] - qp[1] * r[0]) / den;
  const e = 1e-9;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return [];
  return [lerp(p.a, p.b, Math.min(1, Math.max(0, t)))];
}

function lineCircle(l: Extract<Prim, { t: "l" }>, c: Extract<Prim, { t: "c" }>): Vec2[] {
  const d = sub(l.b, l.a), f = sub(l.a, c.c);
  const a = dot(d, d), b = 2 * dot(f, d), k = dot(f, f) - c.r * c.r;
  if (a < 1e-18) return [];
  const disc = b * b - 4 * a * k;
  if (disc < 0) return [];
  const sq = Math.sqrt(disc);
  const out: Vec2[] = [];
  for (const t of sq < 1e-9 ? [-b / (2 * a)] : [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    const p = lerp(l.a, l.b, Math.min(1, Math.max(0, t)));
    if (onArc(c, p)) out.push(p);
  }
  return out;
}

function circleCircle(p: Extract<Prim, { t: "c" }>, q: Extract<Prim, { t: "c" }>): Vec2[] {
  const d = dist(p.c, q.c);
  if (d < 1e-9 || d > p.r + q.r + 1e-9 || d < Math.abs(p.r - q.r) - 1e-9) return [];
  const a = (p.r * p.r - q.r * q.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, p.r * p.r - a * a));
  const u = sub(q.c, p.c);
  const m: Vec2 = [p.c[0] + (a * u[0]) / d, p.c[1] + (a * u[1]) / d];
  const pts: Vec2[] = h < 1e-9 ? [m] : [[m[0] + (h * u[1]) / d, m[1] - (h * u[0]) / d], [m[0] - (h * u[1]) / d, m[1] + (h * u[0]) / d]];
  return pts.filter((x) => onArc(p, x) && onArc(q, x));
}

function intersectPrims(p: Prim, q: Prim): Vec2[] {
  if (p.t === "l") return q.t === "l" ? lineLine(p, q) : lineCircle(p, q);
  return q.t === "l" ? lineCircle(q, p) : circleCircle(p, q);
}

/** Points that do not depend on where the pointer comes from. */
export function staticSnapPoints(ents: SketchEntity[], skipId: string | undefined, kinds: SnapKinds): SnapPoint[] {
  const out: SnapPoint[] = [];
  const push = (p: Vec2, kind: SnapKind) => { if (kinds[kind]) out.push({ p, kind }); };
  const list = ents.filter((e) => e.id !== skipId);
  for (const e of list) {
    for (const pr of primitives(e)) {
      if (pr.t === "l") {
        if (e.type !== "ellipse") { push(pr.a, "end"); push(pr.b, "end"); push(lerp(pr.a, pr.b, 0.5), "mid"); }
      } else if (pr.arc) {
        push(arcPoint(pr.arc, 0), "end"); push(arcPoint(pr.arc, 1), "end"); push(arcPoint(pr.arc, 0.5), "mid");
        if (e.type === "arc") push(pr.c, "center");
      }
    }
    switch (e.type) {
      case "circle": push(e.c, "center"); for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Vec2[]) push(add(e.c, [d[0] * e.r, d[1] * e.r]), "quad"); break;
      case "ellipse": push(e.c, "center"); push(add(e.c, [e.rx, 0]), "quad"); push(add(e.c, [-e.rx, 0]), "quad"); push(add(e.c, [0, e.ry]), "quad"); push(add(e.c, [0, -e.ry]), "quad"); break;
      case "polygon": push(e.c, "center"); break;
      case "rect": push([(e.p1[0] + e.p2[0]) / 2, (e.p1[1] + e.p2[1]) / 2], "center"); break;
    }
  }
  if (kinds.inter) {
    for (let i = 0; i < list.length; i++) {
      const pi = primitives(list[i]);
      for (let j = i; j < list.length; j++) {
        const pj = primitives(list[j]);
        for (let a = 0; a < pi.length; a++) {
          for (let b = i === j ? a + 1 : 0; b < pj.length; b++) {
            // neighbouring pieces of one outline meet at their shared end point: not an intersection
            if (i === j && (b === a + 1 || (a === 0 && b === pi.length - 1))) continue;
            for (const x of intersectPrims(pi[a], pj[b])) out.push({ p: x, kind: "inter" });
          }
        }
      }
    }
  }
  return out;
}

/** Tangent and perpendicular points, seen from the previously placed point. */
export function relativeSnapPoints(ents: SketchEntity[], skipId: string | undefined, from: Vec2, kinds: SnapKinds): SnapPoint[] {
  const out: SnapPoint[] = [];
  if (!kinds.tangent && !kinds.perp) return out;
  for (const e of ents) {
    if (e.id === skipId) continue;
    for (const pr of primitives(e)) {
      if (pr.t === "l") {
        if (!kinds.perp || e.type === "ellipse") continue;
        const d = sub(pr.b, pr.a);
        const L2 = dot(d, d);
        if (L2 < 1e-18) continue;
        const t = dot(sub(from, pr.a), d) / L2;
        if (t > 1e-6 && t < 1 - 1e-6) out.push({ p: lerp(pr.a, pr.b, t), kind: "perp" });
      } else {
        const v = sub(from, pr.c);
        const dd = Math.hypot(v[0], v[1]);
        if (dd < 1e-9) continue;
        if (kinds.perp) {
          for (const s of [1, -1]) {
            const p: Vec2 = [pr.c[0] + (s * pr.r * v[0]) / dd, pr.c[1] + (s * pr.r * v[1]) / dd];
            if (onArc(pr, p)) out.push({ p, kind: "perp" });
          }
        }
        if (kinds.tangent && dd > pr.r * (1 + 1e-9)) {
          const phi = Math.atan2(v[1], v[0]);
          const al = Math.acos(pr.r / dd);
          for (const s of [1, -1]) {
            const p: Vec2 = [pr.c[0] + pr.r * Math.cos(phi + s * al), pr.c[1] + pr.r * Math.sin(phi + s * al)];
            if (onArc(pr, p)) out.push({ p, kind: "tangent" });
          }
        }
      }
    }
  }
  return out;
}

/** Closest point on any outline (for "snap on shape"). */
export function nearestOnShapes(ents: SketchEntity[], skipId: string | undefined, p: Vec2): { p: Vec2; d: number } | null {
  let best: { p: Vec2; d: number } | null = null;
  const take = (q: Vec2) => { const d = dist(p, q); if (!best || d < best.d) best = { p: q, d }; };
  for (const e of ents) {
    if (e.id === skipId) continue;
    for (const pr of primitives(e)) {
      if (pr.t === "l") {
        const d = sub(pr.b, pr.a);
        const L2 = dot(d, d);
        if (L2 < 1e-18) continue;
        take(lerp(pr.a, pr.b, Math.min(1, Math.max(0, dot(sub(p, pr.a), d) / L2))));
      } else {
        const v = sub(p, pr.c);
        const dd = Math.hypot(v[0], v[1]);
        if (dd < 1e-9) continue;
        const q: Vec2 = [pr.c[0] + (pr.r * v[0]) / dd, pr.c[1] + (pr.r * v[1]) / dd];
        if (onArc(pr, q)) take(q);
        else if (pr.arc) { take(arcPoint(pr.arc, 0)); take(arcPoint(pr.arc, 1)); }
      }
    }
  }
  return best;
}
