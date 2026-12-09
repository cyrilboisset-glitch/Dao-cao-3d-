// Pure helpers on mesh topology descriptors: tangent-chain selection of edges, measurements.
import type { EdgeInfo, Vec3 } from "./types";

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Edges connected to `start` through tangent-continuous joints (e.g. the outline of a rounded
 * plate: straight edges and corner arcs form one chain). Two edges join where their end points
 * coincide AND their tangents are parallel (within ~2 degrees), whichever way they point.
 */
export function tangentChain(edges: EdgeInfo[], start: number, tol = 1e-3): number[] {
  if (!edges[start]) return [];
  const ends = (e: EdgeInfo) => [
    { p: e.a, t: e.ta },
    { p: e.b, t: e.tb },
  ];
  const seen = new Set<number>([start]);
  const queue = [start];
  while (queue.length) {
    const i = queue.pop()!;
    for (const ei of ends(edges[i])) {
      for (let j = 0; j < edges.length; j++) {
        if (seen.has(j)) continue;
        for (const ej of ends(edges[j])) {
          if (dist3(ei.p, ej.p) > tol) continue;
          if (Math.abs(dot(ei.t, ej.t)) >= 0.9994) {
            seen.add(j);
            queue.push(j);
          }
        }
      }
    }
  }
  return [...seen].sort((a, b) => a - b);
}

export const distance3 = dist3;

/** Angle in degrees at vertex b between rays b->a and b->c. */
export function angleAt(a: Vec3, b: Vec3, c: Vec3): number | null {
  const u: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const v: Vec3 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
  const lu = Math.hypot(...u);
  const lv = Math.hypot(...v);
  if (lu < 1e-9 || lv < 1e-9) return null;
  const cos = Math.max(-1, Math.min(1, dot(u, v) / (lu * lv)));
  return (Math.acos(cos) * 180) / Math.PI;
}


// ---------------------------------------------------------------- sketch on a face --

type V3 = [number, number, number];
const v3sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const v3dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const v3len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const v3unit = (a: V3): V3 => { const l = v3len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const v3cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const r4 = (v: V3): V3 => v.map((x) => Math.round(x * 1e4) / 1e4) as V3;
const r9 = (v: V3): V3 => v.map((x) => Math.round(x * 1e9) / 1e9) as V3;

/**
 * Sketch plane for a planar face. The plane origin sits on a meaningful point of the face:
 *  - circular face (outline made of circles): the centre of the outer circle;
 *  - rectangular face: the corner nearest to the tapped point, with the axes running along the two edges
 *    so that the rectangle lies in the positive quadrant;
 *  - any other face: the tapped point.
 */
/** True when every edge of the face is a full circle: `sketchPlaneForFace` then centres the plane exactly on the (outer) circle. */
export function hasCircleOutline(mesh: { faces: { edges: number[] }[]; edges: { type: string; a: V3; b: V3 }[] }, faceIndex: number): boolean {
  const edges = (mesh.faces[faceIndex]?.edges ?? []).map((i) => mesh.edges[i]).filter(Boolean);
  return edges.length > 0 && edges.every((e) => e.type === "CIRCLE" && v3len(v3sub(e.a, e.b)) < 1e-6);
}

export function sketchPlaneForFace(
  mesh: { faces: { normal?: V3; edges: number[] }[]; edges: { type: string; length: number; a: V3; b: V3; mid: V3 }[] },
  faceIndex: number,
  tap: V3,
): { origin: V3; xDir: V3; normal: V3 } {
  const face = mesh.faces[faceIndex];
  const n = v3unit(face.normal ?? [0, 0, 1]);
  const stableX = (): V3 => v3unit(v3cross(Math.abs(n[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], n));
  const fallback = () => ({ origin: r4(tap), xDir: r9(stableX()), normal: r9(n) });
  const edges = face.edges.map((i) => mesh.edges[i]).filter(Boolean);
  if (!edges.length) return fallback();

  if (edges.every((e) => e.type === "CIRCLE" && v3len(v3sub(e.a, e.b)) < 1e-6)) {
    const outer = edges.reduce((m, e) => (e.length > m.length ? e : m));
    const c: V3 = [(outer.a[0] + outer.mid[0]) / 2, (outer.a[1] + outer.mid[1]) / 2, (outer.a[2] + outer.mid[2]) / 2];
    return { origin: r4(c), xDir: r9(stableX()), normal: r9(n) };
  }

  if (edges.length === 4 && edges.every((e) => e.type === "LINE")) {
    const same = (p: V3, q: V3) => v3len(v3sub(p, q)) < 1e-4;
    const corners: V3[] = [];
    for (const e of edges) for (const p of [e.a, e.b]) if (!corners.some((c) => same(c, p))) corners.push(p);
    if (corners.length === 4) {
      const c = corners.reduce((m, p) => (v3len(v3sub(p, tap)) < v3len(v3sub(m, tap)) ? p : m));
      const nbrs: V3[] = [];
      for (const e of edges) {
        if (same(e.a, c)) nbrs.push(e.b);
        else if (same(e.b, c)) nbrs.push(e.a);
      }
      if (nbrs.length === 2) {
        const u = v3sub(nbrs[0], c), v = v3sub(nbrs[1], c);
        if (Math.abs(v3dot(u, v)) < 1e-6 * v3len(u) * v3len(v)) {
          let x = v3unit(u);
          if (v3dot(v3cross(n, x), v) < 0) x = v3unit(v);
          return { origin: r4(c), xDir: r9(x), normal: r9(n) };
        }
      }
    }
  }
  return fallback();
}
