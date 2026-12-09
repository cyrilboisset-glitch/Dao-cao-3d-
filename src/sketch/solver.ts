// Sketch constraint solver: minimum-movement Gauss-Newton on the points of polylines and the centres/radii of circles.
// Starting from the drawn geometry it moves things as little as possible until every constraint holds.
import type { Constraint, ConstraintRef, SketchEntity, Vec2 } from "../model/types";

export interface SolveResult {
  entities: SketchEntity[];
  ok: boolean;
  /** Largest remaining constraint error (mm or unitless). */
  error: number;
}


// ---- geometry of each shape as a list of numbers (the solver's unknowns) ----

type V = number[];

const circum = (a: Vec2, b: Vec2, c: Vec2): { c: Vec2; r: number } => {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])) || 1e-12;
  const a2 = a[0] * a[0] + a[1] * a[1], b2 = b[0] * b[0] + b[1] * b[1], c2 = c[0] * c[0] + c[1] * c[1];
  const ux = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const uy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy) };
};

/** The unknowns of one entity. */
export function entityVars(e: SketchEntity): V {
  switch (e.type) {
    case "poly": return e.pts.flatMap((p) => [p[0], p[1]]);
    case "rect": return [e.p1[0], e.p1[1], e.p2[0], e.p2[1]];
    case "circle": return [e.c[0], e.c[1], e.r];
    case "ellipse": return [e.c[0], e.c[1], e.rx, e.ry];
    case "arc": return [e.p1[0], e.p1[1], e.pm[0], e.pm[1], e.p2[0], e.p2[1]];
    case "polygon": return [e.c[0], e.c[1], e.r, e.rot];
  }
}

/** Vertices of an entity (as positions) given its unknowns `v` read from offset `o`. */
function vertices(e: SketchEntity, v: V, o: number): Vec2[] {
  switch (e.type) {
    case "poly": return e.pts.map((_, i) => [v[o + 2 * i], v[o + 2 * i + 1]] as Vec2);
    case "rect": { const [x1, y1, x2, y2] = [v[o], v[o + 1], v[o + 2], v[o + 3]]; return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]; }
    case "arc": return [[v[o], v[o + 1]], [v[o + 2], v[o + 3]], [v[o + 4], v[o + 5]]];
    case "polygon": return Array.from({ length: e.n }, (_, k) => [v[o] + v[o + 2] * Math.cos(v[o + 3] + (2 * Math.PI * k) / e.n), v[o + 1] + v[o + 2] * Math.sin(v[o + 3] + (2 * Math.PI * k) / e.n)] as Vec2);
    default: return [];
  }
}

/** Segment count: polyline segments, rectangle sides, polygon sides, the chord of an arc. */
export const segmentCount = (e: SketchEntity): number =>
  e.type === "poly" ? (e.closed ? e.pts.length : e.pts.length - 1) : e.type === "rect" ? 4 : e.type === "polygon" ? e.n : e.type === "arc" ? 1 : 0;

function segOf(e: SketchEntity, v: V, o: number, i: number): [Vec2, Vec2] {
  const pts = vertices(e, v, o);
  if (e.type === "arc") return [pts[0], pts[2]];
  return [pts[i], pts[(i + 1) % pts.length]];
}

/** Centre point (circle, ellipse, polygon, arc circumcentre), or null. */
function centreOf(e: SketchEntity, v: V, o: number): Vec2 | null {
  switch (e.type) {
    case "circle": case "ellipse": case "polygon": return [v[o], v[o + 1]];
    case "arc": { const p = vertices(e, v, o); return circum(p[0], p[1], p[2]).c; }
    default: return null;
  }
}

/** Circle or arc as centre and radius. */
function roundOf(e: SketchEntity, v: V, o: number): { c: Vec2; r: number } | null {
  if (e.type === "circle") return { c: [v[o], v[o + 1]], r: v[o + 2] };
  if (e.type === "arc") { const p = vertices(e, v, o); return circum(p[0], p[1], p[2]); }
  return null;
}

const vertexCount = (e: SketchEntity) => (e.type === "poly" ? e.pts.length : e.type === "rect" ? 4 : e.type === "arc" ? 3 : e.type === "polygon" ? e.n : 0);
const hasCentre = (e: SketchEntity) => e.type === "circle" || e.type === "ellipse" || e.type === "polygon" || e.type === "arc";

/** Position of a constraint point / the middle of a constraint segment, for drawing the glyphs. */
export function refPoint(e: SketchEntity, r: ConstraintRef): Vec2 | null {
  const v = entityVars(e);
  if (r.i === -1) return centreOf(e, v, 0);
  return vertices(e, v, 0)[r.i] ?? null;
}
export function refSegMid(e: SketchEntity, r: ConstraintRef): Vec2 | null {
  const v = entityVars(e);
  if (r.i < 0 || r.i >= segmentCount(e)) { const c = roundOf(e, v, 0); return c ? [c.c[0] + c.r, c.c[1]] : null; }
  const [p, q] = segOf(e, v, 0, r.i);
  return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
}

/** Drops constraints that point at entities or segments that no longer exist. */
export function pruneConstraints(entities: SketchEntity[], cons: Constraint[]): Constraint[] {
  const by = new Map(entities.map((e) => [e.id, e]));
  const okSeg = (r: ConstraintRef) => { const e = by.get(r.e); return !!e && r.i >= 0 && r.i < segmentCount(e); };
  const okPt = (r: ConstraintRef) => { const e = by.get(r.e); return !!e && (r.i === -1 ? hasCentre(e) : r.i >= 0 && r.i < vertexCount(e)); };
  const okRound = (r: ConstraintRef) => { const e = by.get(r.e); return !!e && (e.type === "circle" || e.type === "arc"); };
  return cons.filter((c) => {
    switch (c.type) {
      case "horizontal": case "vertical": return okSeg(c.a);
      case "parallel": case "perpendicular": case "equal": return okSeg(c.a) && okSeg(c.b);
      case "coincident": return okPt(c.a) && okPt(c.b);
      case "equalRadius": return okRound(c.a) && okRound(c.b);
      case "tangent": return okSeg(c.a) && okRound(c.b);
    }
  });
}

export function solveConstraints(entities: SketchEntity[], cons: Constraint[]): SolveResult {
  const live = pruneConstraints(entities, cons);
  if (!live.length) return { entities, ok: true, error: 0 };

  // variable layout
  const off = new Map<string, number>();
  const x: number[] = [];
  for (const e of entities) { off.set(e.id, x.length); x.push(...entityVars(e)); }
  const by = new Map(entities.map((e) => [e.id, e]));
  const pt = (v: number[], r: ConstraintRef): Vec2 => {
    const e = by.get(r.e)!;
    const o = off.get(r.e)!;
    return r.i === -1 ? centreOf(e, v, o)! : vertices(e, v, o)[r.i];
  };
  const seg = (v: number[], r: ConstraintRef): [Vec2, Vec2] => segOf(by.get(r.e)!, v, off.get(r.e)!, r.i);
  const round = (v: number[], r: ConstraintRef) => roundOf(by.get(r.e)!, v, off.get(r.e)!)!;
  const len = (d: Vec2) => Math.hypot(d[0], d[1]) || 1e-12;
  const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];

  const residuals = (v: number[]): number[] => {
    const out: number[] = [];
    for (const c of live) {
      switch (c.type) {
        case "horizontal": { const [p, q] = seg(v, c.a); out.push(q[1] - p[1]); break; }
        case "vertical": { const [p, q] = seg(v, c.a); out.push(q[0] - p[0]); break; }
        case "parallel": case "perpendicular": {
          const [p, q] = seg(v, c.a), [r, s] = seg(v, c.b);
          const d1 = sub(q, p), d2 = sub(s, r);
          const l = len(d1) * len(d2);
          out.push(c.type === "parallel" ? (d1[0] * d2[1] - d1[1] * d2[0]) / l * Math.min(len(d1), len(d2)) : (d1[0] * d2[0] + d1[1] * d2[1]) / l * Math.min(len(d1), len(d2)));
          break;
        }
        case "equal": { const [p, q] = seg(v, c.a), [r, s] = seg(v, c.b); out.push(len(sub(q, p)) - len(sub(s, r))); break; }
        case "coincident": { const a = pt(v, c.a), b = pt(v, c.b); out.push(a[0] - b[0], a[1] - b[1]); break; }
        case "equalRadius": out.push(round(v, c.a).r - round(v, c.b).r); break;
        case "tangent": {
          const [p, q] = seg(v, c.a);
          const k = round(v, c.b);
          const d = sub(q, p);
          const dist = Math.abs(d[0] * (k.c[1] - p[1]) - d[1] * (k.c[0] - p[0])) / len(d);
          out.push(dist - k.r);
          break;
        }
      }
    }
    return out;
  };

  const n = x.length;
  // cost of moving each unknown: sizes of polygons and ellipses are never traded for a rotation or a shift
  const w: number[] = new Array(n).fill(1);
  for (const e of entities) {
    const o = off.get(e.id)!;
    if (e.type === "polygon") w[o + 2] = 1e6;
    if (e.type === "ellipse") { w[o + 2] = 1e6; w[o + 3] = 1e6; }
  }
  let cur = x.slice();
  let err = Infinity;
  for (let it = 0; it < 80; it++) {
    const r = residuals(cur);
    err = Math.max(...r.map(Math.abs), 0);
    if (err < 1e-9) break;
    const m = r.length;
    // numeric Jacobian (m x n)
    const J: number[][] = Array.from({ length: m }, () => new Array(n).fill(0));
    for (let k = 0; k < n; k++) {
      const h = 1e-6;
      const a = cur.slice(); a[k] += h;
      const b = cur.slice(); b[k] -= h;
      const ra = residuals(a), rb = residuals(b);
      for (let i = 0; i < m; i++) J[i][k] = (ra[i] - rb[i]) / (2 * h);
    }
    // minimum-norm step: dx = Jᵀ (J Jᵀ + λI)⁻¹ (−r)
    const A: number[][] = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => {
      let s = 0; for (let k = 0; k < n; k++) s += (J[i][k] * J[j][k]) / w[k];
      return s + (i === j ? 1e-9 : 0);
    }));
    const y = solveLinear(A, r.map((v) => -v));
    if (!y) break;
    let stepMax = 0;
    for (let k = 0; k < n; k++) {
      let dx = 0; for (let i = 0; i < m; i++) dx += J[i][k] * y[i];
      dx /= w[k];
      cur[k] += dx;
      stepMax = Math.max(stepMax, Math.abs(dx));
    }
    if (!Number.isFinite(stepMax)) break;
    if (stepMax < 1e-13) break;
  }
  err = Math.max(...residuals(cur).map(Math.abs), 0);
  let ok = err < 1e-6;
  // a solution that collapses a segment, a circle or a shape is not a drawing: treat it as incompatible
  if (ok) {
    for (const e of entities) {
      const o = off.get(e.id)!;
      const before = vertices(e, entityVars(e), 0), after = vertices(e, cur, o);
      const nSeg = e.type === "poly" ? e.pts.length - 1 : before.length;
      for (let i = 0; i < nSeg && e.type !== "arc"; i++) {
        const j = (i + 1) % before.length;
        if (Math.hypot(before[j][0] - before[i][0], before[j][1] - before[i][1]) > 1e-3 && Math.hypot(after[j][0] - after[i][0], after[j][1] - after[i][1]) < 1e-3) ok = false;
      }
      if (e.type === "circle" && cur[o + 2] < 1e-6) ok = false;
      if (e.type === "polygon" && cur[o + 2] < 1e-6) ok = false;
      if (e.type === "ellipse" && (cur[o + 2] < 1e-6 || cur[o + 3] < 1e-6)) ok = false;
      if (e.type === "arc") { const c = circum(after[0], after[1], after[2]); if (!Number.isFinite(c.r) || c.r > 1e6) ok = false; }
    }
  }
  if (!ok) return { entities, ok: false, error: err };

  const R = (v: number) => Math.round(v * 1e9) / 1e9;
  const P2 = (v: number[], k: number): Vec2 => [R(v[k]), R(v[k + 1])];
  const out = entities.map((e): SketchEntity => {
    const o = off.get(e.id)!;
    switch (e.type) {
      case "poly": return { ...e, pts: e.pts.map((_, i) => P2(cur, o + 2 * i)) };
      case "rect": return { ...e, p1: P2(cur, o), p2: P2(cur, o + 2) };
      case "circle": return { ...e, c: P2(cur, o), r: R(cur[o + 2]) };
      case "ellipse": return { ...e, c: P2(cur, o), rx: R(cur[o + 2]), ry: R(cur[o + 3]) };
      case "arc": return { ...e, p1: P2(cur, o), pm: P2(cur, o + 2), p2: P2(cur, o + 4) };
      case "polygon": return { ...e, c: P2(cur, o), r: R(cur[o + 2]), rot: R(cur[o + 3]) };
    }
  });
  return { entities: out, ok: true, error: err };
}

/** Gaussian elimination with partial pivoting; null if singular. */
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}
