// Pure 2D geometry helpers for the sketcher (no OpenCascade, no DOM): fully unit-testable.
import type { Vec2 } from "../model/types";

export const EPS = 1e-6;
/** Tolerance (mm) used to decide that two sketch endpoints coincide. */
export const JOIN_TOL = 1e-3;

export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Vec2, k: number): Vec2 => [a[0] * k, a[1] * k];
export const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
export const len = (a: Vec2) => Math.hypot(a[0], a[1]);
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const norm = (a: Vec2): Vec2 => {
  const l = len(a);
  return l < EPS ? [0, 0] : [a[0] / l, a[1] / l];
};
export const same = (a: Vec2, b: Vec2, tol = JOIN_TOL) => dist(a, b) <= tol;

export interface Circle {
  c: Vec2;
  r: number;
}

/** Circle through three points, or null when they are (nearly) aligned. */
export function circumcircle(p1: Vec2, p2: Vec2, p3: Vec2): Circle | null {
  const d = 2 * (p1[0] * (p2[1] - p3[1]) + p2[0] * (p3[1] - p1[1]) + p3[0] * (p1[1] - p2[1]));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p1[0] * p1[0] + p1[1] * p1[1];
  const s2 = p2[0] * p2[0] + p2[1] * p2[1];
  const s3 = p3[0] * p3[0] + p3[1] * p3[1];
  const ux = (s1 * (p2[1] - p3[1]) + s2 * (p3[1] - p1[1]) + s3 * (p1[1] - p2[1])) / d;
  const uy = (s1 * (p3[0] - p2[0]) + s2 * (p1[0] - p3[0]) + s3 * (p2[0] - p1[0])) / d;
  const c: Vec2 = [ux, uy];
  return { c, r: dist(c, p1) };
}

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

export interface ArcGeom extends Circle {
  /** Start angle (rad) and signed sweep (rad, positive = counter-clockwise) from p1 to p2 through pm. */
  a1: number;
  sweep: number;
}

/** Arc through p1 -> pm -> p2. Null if degenerate. */
export function arcFromThree(p1: Vec2, pm: Vec2, p2: Vec2): ArcGeom | null {
  const cc = circumcircle(p1, pm, p2);
  if (!cc) return null;
  const a1 = Math.atan2(p1[1] - cc.c[1], p1[0] - cc.c[0]);
  const am = Math.atan2(pm[1] - cc.c[1], pm[0] - cc.c[0]);
  const a2 = Math.atan2(p2[1] - cc.c[1], p2[0] - cc.c[0]);
  // counter-clockwise sweep from a1 to a2, and where am falls on it
  const ccw12 = wrap(a2 - a1);
  const ccw1m = wrap(am - a1);
  const sweep = ccw1m <= ccw12 ? ccw12 : ccw12 - TAU;
  return { ...cc, a1, sweep };
}

export function sampleArc(p1: Vec2, pm: Vec2, p2: Vec2, segments = 24): Vec2[] {
  const g = arcFromThree(p1, pm, p2);
  if (!g) return [p1, p2];
  const pts: Vec2[] = [];
  const n = Math.max(2, Math.ceil((Math.abs(g.sweep) / TAU) * segments * 2));
  for (let i = 0; i <= n; i++) {
    const a = g.a1 + (g.sweep * i) / n;
    pts.push([g.c[0] + g.r * Math.cos(a), g.c[1] + g.r * Math.sin(a)]);
  }
  pts[0] = p1;
  pts[n] = p2;
  return pts;
}

export interface FilletCorner {
  t1: Vec2;
  t2: Vec2;
  /** Point on the arc, in the middle. */
  m: Vec2;
  /** Radius actually used (clamped so the arc fits on the adjacent segments). */
  r: number;
}

/**
 * Rounds the corner at v between segments (prev -> v) and (v -> next).
 * The tangent distance is capped at half of each adjacent segment, so that two neighbouring
 * fillets never overlap. Returns null for straight or degenerate corners.
 */
export function filletCorner(prev: Vec2, v: Vec2, next: Vec2, r: number): FilletCorner | null {
  if (!(r > EPS)) return null;
  const lu = dist(prev, v);
  const lw = dist(next, v);
  if (lu < EPS || lw < EPS) return null;
  const u = mul(sub(prev, v), 1 / lu);
  const w = mul(sub(next, v), 1 / lw);
  const cosPhi = Math.max(-1, Math.min(1, dot(u, w)));
  const phi = Math.acos(cosPhi);
  if (phi < 1e-3 || phi > Math.PI - 1e-3) return null; // straight line or spike
  const tanHalf = Math.tan(phi / 2);
  let d = r / tanHalf;
  const dMax = 0.5 * Math.min(lu, lw);
  let rr = r;
  if (d > dMax) {
    d = dMax;
    rr = d * tanHalf;
  }
  const t1 = add(v, mul(u, d));
  const t2 = add(v, mul(w, d));
  const b = norm(add(u, w));
  const centre = add(v, mul(b, rr / Math.sin(phi / 2)));
  const m = sub(centre, mul(b, rr));
  return { t1, t2, m, r: rr };
}

/** Ray-casting point-in-polygon. */
export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from p to the segment ab. */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < EPS) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, mul(ab, t)));
}

export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
  return a / 2;
}

export function bboxOf(pts: Vec2[]): { min: Vec2; max: Vec2 } | null {
  if (!pts.length) return null;
  const min: Vec2 = [Infinity, Infinity];
  const max: Vec2 = [-Infinity, -Infinity];
  for (const p of pts) {
    min[0] = Math.min(min[0], p[0]);
    min[1] = Math.min(min[1], p[1]);
    max[0] = Math.max(max[0], p[0]);
    max[1] = Math.max(max[1], p[1]);
  }
  return { min, max };
}

/** Rounds to a given number of decimals, avoiding "-0". */
export function round(v: number, decimals = 4): number {
  const k = 10 ** decimals;
  const r = Math.round(v * k) / k;
  return Object.is(r, -0) ? 0 : r;
}
