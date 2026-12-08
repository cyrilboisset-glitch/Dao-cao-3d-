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
