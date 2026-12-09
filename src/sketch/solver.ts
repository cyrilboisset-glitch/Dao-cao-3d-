// Sketch constraint solver: minimum-movement Gauss-Newton on the points of polylines and the centres/radii of circles.
// Starting from the drawn geometry it moves things as little as possible until every constraint holds.
import type { Constraint, ConstraintRef, SketchEntity, Vec2 } from "../model/types";

export interface SolveResult {
  entities: SketchEntity[];
  ok: boolean;
  /** Largest remaining constraint error (mm or unitless). */
  error: number;
}


/** Segment count of a polyline (closed: one more, back to the start). */
export const segmentCount = (e: SketchEntity): number => (e.type === "poly" ? (e.closed ? e.pts.length : e.pts.length - 1) : 0);

/** Drops constraints that point at entities or segments that no longer exist. */
export function pruneConstraints(entities: SketchEntity[], cons: Constraint[]): Constraint[] {
  const by = new Map(entities.map((e) => [e.id, e]));
  const okSeg = (r: ConstraintRef) => { const e = by.get(r.e); return !!e && e.type === "poly" && r.i >= 0 && r.i < segmentCount(e); };
  const okPt = (r: ConstraintRef) => { const e = by.get(r.e); return !!e && ((e.type === "poly" && r.i >= 0 && r.i < e.pts.length) || (e.type === "circle" && r.i === -1)); };
  const okCircle = (r: ConstraintRef) => by.get(r.e)?.type === "circle";
  return cons.filter((c) => {
    switch (c.type) {
      case "horizontal": case "vertical": return okSeg(c.a);
      case "parallel": case "perpendicular": case "equal": return okSeg(c.a) && okSeg(c.b);
      case "coincident": return okPt(c.a) && okPt(c.b);
      case "equalRadius": return okCircle(c.a) && okCircle(c.b);
      case "tangent": return okSeg(c.a) && okCircle(c.b);
    }
  });
}

export function solveConstraints(entities: SketchEntity[], cons: Constraint[]): SolveResult {
  const live = pruneConstraints(entities, cons);
  if (!live.length) return { entities, ok: true, error: 0 };

  // variable layout
  const off = new Map<string, number>();
  const x: number[] = [];
  for (const e of entities) {
    if (e.type === "poly") { off.set(e.id, x.length); for (const p of e.pts) x.push(p[0], p[1]); }
    else if (e.type === "circle") { off.set(e.id, x.length); x.push(e.c[0], e.c[1], e.r); }
  }
  const by = new Map(entities.map((e) => [e.id, e]));
  const pt = (v: number[], r: ConstraintRef): Vec2 => {
    const e = by.get(r.e)!;
    const o = off.get(r.e)!;
    return e.type === "circle" ? [v[o], v[o + 1]] : [v[o + 2 * r.i], v[o + 2 * r.i + 1]];
  };
  const seg = (v: number[], r: ConstraintRef): [Vec2, Vec2] => {
    const e = by.get(r.e)!;
    if (e.type !== "poly") throw new Error("segment expected");
    const o = off.get(r.e)!;
    const j = (r.i + 1) % e.pts.length;
    return [[v[o + 2 * r.i], v[o + 2 * r.i + 1]], [v[o + 2 * j], v[o + 2 * j + 1]]];
  };
  const radius = (v: number[], r: ConstraintRef) => v[off.get(r.e)! + 2];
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
        case "equalRadius": out.push(radius(v, c.a) - radius(v, c.b)); break;
        case "tangent": {
          const [p, q] = seg(v, c.a);
          const o = off.get(c.b.e)!;
          const d = sub(q, p);
          const dist = Math.abs(d[0] * (v[o + 1] - p[1]) - d[1] * (v[o] - p[0])) / len(d);
          out.push(dist - v[o + 2]);
          break;
        }
      }
    }
    return out;
  };

  const n = x.length;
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
      let s = 0; for (let k = 0; k < n; k++) s += J[i][k] * J[j][k];
      return s + (i === j ? 1e-9 : 0);
    }));
    const y = solveLinear(A, r.map((v) => -v));
    if (!y) break;
    let stepMax = 0;
    for (let k = 0; k < n; k++) {
      let dx = 0; for (let i = 0; i < m; i++) dx += J[i][k] * y[i];
      cur[k] += dx;
      stepMax = Math.max(stepMax, Math.abs(dx));
    }
    if (!Number.isFinite(stepMax)) break;
    if (stepMax < 1e-13) break;
  }
  err = Math.max(...residuals(cur).map(Math.abs), 0);
  let ok = err < 1e-6;
  // a solution that collapses a segment or a circle is not a drawing: treat it as incompatible
  if (ok) {
    for (const e of entities) {
      const o = off.get(e.id);
      if (o === undefined) continue;
      if (e.type === "poly") {
        for (let i = 0; i + 1 < e.pts.length; i++) {
          const before = Math.hypot(e.pts[i + 1][0] - e.pts[i][0], e.pts[i + 1][1] - e.pts[i][1]);
          const after = Math.hypot(cur[o + 2 * i + 2] - cur[o + 2 * i], cur[o + 2 * i + 3] - cur[o + 2 * i + 1]);
          if (before > 1e-3 && after < 1e-3) ok = false;
        }
      } else if (e.type === "circle" && cur[o + 2] < 1e-6) ok = false;
    }
  }
  if (!ok) return { entities, ok: false, error: err };

  const rounded = (v: number) => Math.round(v * 1e9) / 1e9;
  const out = entities.map((e) => {
    if (e.type === "poly") {
      const o = off.get(e.id)!;
      return { ...e, pts: e.pts.map((_, i) => [rounded(cur[o + 2 * i]), rounded(cur[o + 2 * i + 1])] as Vec2) };
    }
    if (e.type === "circle") {
      const o = off.get(e.id)!;
      return { ...e, c: [rounded(cur[o]), rounded(cur[o + 1])] as Vec2, r: rounded(cur[o + 2]) };
    }
    return e;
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
