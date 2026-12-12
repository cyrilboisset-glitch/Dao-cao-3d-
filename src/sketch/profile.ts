// Turns sketch entities into closed profiles (loops), and decides which loops are solid
// material and which are holes (nesting depth, even = material, odd = hole).
import type { SketchEntity, Vec2 } from "../model/types";
import {
  JOIN_TOL, bboxOf, dist, filletCorner, pointInPolygon, polygonArea, same, sampleArc,
} from "./geometry";

export type Seg = { t: "l"; a: Vec2; b: Vec2 } | { t: "a"; a: Vec2; m: Vec2; b: Vec2 };

export type Loop =
  | { kind: "path"; segs: Seg[] }
  | { kind: "circle"; c: Vec2; r: number }
  | { kind: "ellipse"; c: Vec2; rx: number; ry: number };

const rev = (s: Seg): Seg => (s.t === "l" ? { t: "l", a: s.b, b: s.a } : { t: "a", a: s.b, m: s.m, b: s.a });

/** Removes consecutive duplicate points (and the matching fillet radius). */
function dedupe(pts: Vec2[], radii: number[], closed: boolean): { pts: Vec2[]; radii: number[] } {
  const p: Vec2[] = [];
  const r: number[] = [];
  pts.forEach((pt, i) => {
    if (p.length && same(p[p.length - 1], pt)) return;
    p.push(pt);
    r.push(radii[i] ?? 0);
  });
  if (closed && p.length > 1 && same(p[0], p[p.length - 1])) {
    p.pop();
    r.pop();
  }
  return { pts: p, radii: r };
}

/** Segments of a polyline, with its rounded corners expanded into arcs. */
export function polySegments(ptsIn: Vec2[], closed: boolean, radiiIn: number[]): Seg[] {
  const { pts, radii } = dedupe(ptsIn, radiiIn, closed);
  const n = pts.length;
  if (n < 2) return [];
  const segs: Seg[] = [];
  const line = (a: Vec2, b: Vec2) => {
    if (!same(a, b)) segs.push({ t: "l", a, b });
  };
  type Node = { v: Vec2; entry: Vec2; exit: Vec2; arcMid?: Vec2 };
  const nodes: Node[] = pts.map((v, i) => {
    const canRound = closed ? n >= 3 : i > 0 && i < n - 1;
    if (canRound && radii[i] > 0) {
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const f = filletCorner(prev, v, next, radii[i]);
      if (f) return { v, entry: f.t1, exit: f.t2, arcMid: f.m };
    }
    return { v, entry: v, exit: v };
  });
  const emit = (node: Node, from: Vec2): Vec2 => {
    line(from, node.entry);
    if (node.arcMid && !same(node.entry, node.exit)) segs.push({ t: "a", a: node.entry, m: node.arcMid, b: node.exit });
    return node.exit;
  };
  if (closed && n >= 3) {
    let cur = nodes[0].exit;
    for (let i = 1; i < n; i++) cur = emit(nodes[i], cur);
    emit(nodes[0], cur);
  } else {
    let cur = nodes[0].v;
    for (let i = 1; i < n - 1; i++) cur = emit(nodes[i], cur);
    line(cur, nodes[n - 1].v);
  }
  return segs;
}

export function rectCorners(e: Extract<SketchEntity, { type: "rect" }>): Vec2[] {
  const [x1, y1] = e.p1;
  const [x2, y2] = e.p2;
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
}

/** Corner radius of a rectangle, limited so that it always fits. */
export function rectRadius(e: Extract<SketchEntity, { type: "rect" }>): number {
  const w = Math.abs(e.p2[0] - e.p1[0]);
  const h = Math.abs(e.p2[1] - e.p1[1]);
  return Math.max(0, Math.min(e.r, Math.min(w, h) / 2 - 1e-6));
}

export function polygonVertices(e: Extract<SketchEntity, { type: "polygon" }>): Vec2[] {
  const out: Vec2[] = [];
  for (let k = 0; k < e.n; k++) {
    const a = e.rot + (2 * Math.PI * k) / e.n;
    out.push([e.c[0] + e.r * Math.cos(a), e.c[1] + e.r * Math.sin(a)]);
  }
  return out;
}

export interface ProfileAnalysis {
  /** Closed profiles that can be extruded or revolved. */
  loops: Loop[];
  /** Number of chains of segments that do not close (they are ignored). */
  openChains: number;
}

/** Chains open segments (lines, arcs, open polylines) end to end into closed loops. */
function chainOpen(segs: Seg[]): { loops: Seg[][]; open: number } {
  const used = new Array(segs.length).fill(false);
  const loops: Seg[][] = [];
  let open = 0;
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const chain: Seg[] = [segs[i]];
    const start = segs[i].a;
    let cur = segs[i].b;
    while (!same(cur, start)) {
      let found = -1;
      let flip = false;
      for (let j = 0; j < segs.length; j++) {
        if (used[j]) continue;
        if (same(segs[j].a, cur)) { found = j; break; }
        if (same(segs[j].b, cur)) { found = j; flip = true; break; }
      }
      if (found < 0) break;
      used[found] = true;
      const s = flip ? rev(segs[found]) : segs[found];
      chain.push(s);
      cur = s.b;
    }
    if (same(cur, start) && chain.length >= 2) loops.push(chain);
    else open++;
  }
  return { loops, open };
}

export function analyzeProfile(entities: SketchEntity[]): ProfileAnalysis {
  const loops: Loop[] = [];
  const openSegs: Seg[] = [];
  for (const e of entities) {
    if (e.construction || e.anchor) continue; // helper and fixing-helper geometry is never extruded
    switch (e.type) {
      case "circle":
        if (e.r > 1e-6) loops.push({ kind: "circle", c: e.c, r: e.r });
        break;
      case "ellipse":
        if (e.rx > 1e-6 && e.ry > 1e-6) loops.push({ kind: "ellipse", c: e.c, rx: e.rx, ry: e.ry });
        break;
      case "rect": {
        const w = Math.abs(e.p2[0] - e.p1[0]);
        const h = Math.abs(e.p2[1] - e.p1[1]);
        if (w < 1e-6 || h < 1e-6) break;
        const r = rectRadius(e);
        const segs = polySegments(rectCorners(e), true, [r, r, r, r]);
        if (segs.length >= 3) loops.push({ kind: "path", segs });
        break;
      }
      case "polygon": {
        if (e.r < 1e-6 || e.n < 3) break;
        const segs = polySegments(polygonVertices(e), true, []);
        if (segs.length >= 3) loops.push({ kind: "path", segs });
        break;
      }
      case "poly": {
        const segs = polySegments(e.pts, e.closed, e.radii);
        if (e.closed && segs.length >= 3) loops.push({ kind: "path", segs });
        else openSegs.push(...segs);
        break;
      }
      case "arc":
        if (!same(e.p1, e.p2)) openSegs.push({ t: "a", a: e.p1, m: e.pm, b: e.p2 });
        break;
    }
  }
  const chained = chainOpen(openSegs);
  for (const c of chained.loops) loops.push({ kind: "path", segs: c });
  return { loops, openChains: chained.open };
}

/** Samples a loop to a polygon (used for nesting, hit-testing and drawing). */
export function loopPolygon(l: Loop): Vec2[] {
  if (l.kind === "circle") {
    const pts: Vec2[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (2 * Math.PI * i) / 72;
      pts.push([l.c[0] + l.r * Math.cos(a), l.c[1] + l.r * Math.sin(a)]);
    }
    return pts;
  }
  if (l.kind === "ellipse") {
    const pts: Vec2[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (2 * Math.PI * i) / 72;
      pts.push([l.c[0] + l.rx * Math.cos(a), l.c[1] + l.ry * Math.sin(a)]);
    }
    return pts;
  }
  const pts: Vec2[] = [];
  for (const s of l.segs) {
    if (s.t === "l") pts.push(s.a);
    else pts.push(...sampleArc(s.a, s.m, s.b).slice(0, -1));
  }
  return pts;
}

export interface ProfileStep {
  loop: Loop;
  op: "fuse" | "cut";
  depth: number;
}

/**
 * Orders loops for 2D boolean construction. A loop fully inside another one is a hole
 * (depth 1), an island inside a hole is material again (depth 2), and so on. Loops that
 * merely overlap are not nested: they are merged (fuse).
 */
export function orderProfile(loops: Loop[]): ProfileStep[] {
  const polys = loops.map(loopPolygon);
  const boxes = polys.map(bboxOf);
  const depth = loops.map((_, i) => {
    let d = 0;
    for (let j = 0; j < loops.length; j++) {
      if (i === j) continue;
      if (inside(polys[i], boxes[i], polys[j], boxes[j])) d++;
    }
    return d;
  });
  return loops
    .map((loop, i) => ({ loop, depth: depth[i], op: (depth[i] % 2 === 0 ? "fuse" : "cut") as "fuse" | "cut", area: Math.abs(polygonArea(polys[i])) }))
    .sort((a, b) => a.depth - b.depth || b.area - a.area)
    .map(({ loop, op, depth }) => ({ loop, op, depth }));
}

function inside(a: Vec2[], ba: ReturnType<typeof bboxOf>, b: Vec2[], bb: ReturnType<typeof bboxOf>): boolean {
  if (!ba || !bb) return false;
  const tol = 1e-6;
  if (ba.min[0] < bb.min[0] - tol || ba.max[0] > bb.max[0] + tol || ba.min[1] < bb.min[1] - tol || ba.max[1] > bb.max[1] + tol) return false;
  // all sample points of a must be inside b (a point lying on b's boundary counts as inside)
  for (const p of a) {
    if (!pointInPolygon(p, b) && minDistToPoly(p, b) > 1e-4) return false;
  }
  return true;
}

function minDistToPoly(p: Vec2, poly: Vec2[]): number {
  let m = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j];
    const b = poly[i];
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const l2 = abx * abx + aby * aby;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / l2));
    m = Math.min(m, dist(p, [a[0] + abx * t, a[1] + aby * t]));
  }
  return m;
}

export { JOIN_TOL };
