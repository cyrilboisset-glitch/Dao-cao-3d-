// Where a text goes on a face: the face's rectangle, in axes that make the text read naturally.
import type { MeshResult, TextFeature, TextRegion, Vec3 } from "./types";
import { hasCircleOutline } from "./topology";

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const r9 = (x: number) => Math.round(x * 1e9) / 1e9;

/** Axes of a face seen from outside: "right" along the text, "up" as the sky when possible (horizontal faces: +X right, +Y up when facing up). */
export function faceAxes(n: Vec3): { u: Vec3; v: Vec3 } {
  const u = Math.abs(n[2]) > 0.9 ? ([1, 0, 0] as Vec3) : unit(cross([0, 0, 1], n));
  const v = cross(n, u);
  return { u: unit(u).map(r9) as Vec3, v: unit(v).map(r9) as Vec3 };
}

export interface FaceTextZone {
  region: TextRegion;
  /** Share of the rectangle that is really face (1 for a plain rectangle). Less means the rectangle sticks out of the face. */
  fill: number;
  circle: boolean;
}

/** Rectangle of a planar face: its bounding box in the face axes (the inscribed square for a disc). */
export function textZoneOfFace(mesh: MeshResult, faceIndex: number): FaceTextZone | null {
  const face = mesh.faces[faceIndex];
  if (!face || face.type !== "PLANE" || !face.normal) return null;
  const n = unit(face.normal);
  const { u, v } = faceAxes(n);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, area = 0, nOff = 0, cnt = 0;
  const P = mesh.vertices, I = mesh.indices;
  for (let t = face.triStart; t < face.triStart + face.triCount; t++) {
    const pts: Vec3[] = [0, 1, 2].map((k) => { const i = I[3 * t + k] * 3; return [P[i], P[i + 1], P[i + 2]] as Vec3; });
    for (const p of pts) {
      const a = dot(p, u), b = dot(p, v);
      if (a < u0) u0 = a; if (a > u1) u1 = a;
      if (b < v0) v0 = b; if (b > v1) v1 = b;
      nOff += dot(p, n); cnt++;
    }
    const e1: Vec3 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]];
    const e2: Vec3 = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
    const c = cross(e1, e2);
    area += Math.hypot(c[0], c[1], c[2]) / 2;
  }
  if (!cnt || !(u1 > u0) || !(v1 > v0)) return null;
  const circle = hasCircleOutline(mesh as never, faceIndex);
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, cn = nOff / cnt;
  let w = u1 - u0, h = v1 - v0, fill = area / (w * h);
  if (circle) { const s = Math.min(w, h) / Math.SQRT2; w = s; h = s; fill = 1; }
  const o: Vec3 = [cu * u[0] + cv * v[0] + cn * n[0], cu * u[1] + cv * v[1] + cn * n[1], cu * u[2] + cv * v[2] + cn * n[2]];
  return { region: { o: o.map(r4) as Vec3, u, v, n: n.map(r9) as Vec3, w: r4(w), h: r4(h) }, fill: Math.min(1, fill), circle };
}

/**
 * Triangles of the mesh that belong to the letters (side walls and top of raised letters, walls and floor of
 * engraved ones): inside the text's rectangle and between the face and the letters' end. Used to tint the text.
 */
export function textTriangles(mesh: Pick<MeshResult, "vertices" | "indices">, f: TextFeature): number[] {
  const r = f.region;
  const out: number[] = [];
  const P = mesh.vertices, I = mesh.indices;
  const lo = f.mode === "raised" ? 0.02 : -f.depth - 0.02;
  const hi = f.mode === "raised" ? f.depth + 0.02 : -0.02;
  for (let t = 0; t < I.length / 3; t++) {
    let ok = true;
    for (let k = 0; k < 3 && ok; k++) {
      const i = I[3 * t + k] * 3;
      const d: Vec3 = [P[i] - r.o[0], P[i + 1] - r.o[1], P[i + 2] - r.o[2]];
      const x = dot(d, r.u), y = dot(d, r.v), z = dot(d, r.n);
      // a letter triangle lies wholly between the face and the end of the letters, and not on the face itself
      ok = Math.abs(x) <= r.w / 2 + 0.01 && Math.abs(y) <= r.h / 2 + 0.01 && z >= (f.mode === "raised" ? -0.01 : lo) && z <= (f.mode === "raised" ? hi : 0.01);
    }
    if (!ok) continue;
    // exclude triangles lying exactly on the face plane (z = 0 for all three vertices)
    let onFace = true;
    for (let k = 0; k < 3; k++) {
      const i = I[3 * t + k] * 3;
      const z = (P[i] - r.o[0]) * r.n[0] + (P[i + 1] - r.o[1]) * r.n[1] + (P[i + 2] - r.o[2]) * r.n[2];
      if (Math.abs(z) > 0.01) onFace = false;
    }
    if (!onFace) out.push(t);
  }
  return out;
}

/** A point on the surface of a face (centre of its biggest triangle) and its kind, to find the face again later. */
export function texFaceRefOf(mesh: Pick<MeshResult, "vertices" | "indices" | "faces">, faceIndex: number): { point: Vec3; type: string } | null {
  const f = mesh.faces[faceIndex];
  if (!f || !f.triCount) return null;
  const P = mesh.vertices, I = mesh.indices;
  let best = f.triStart, bestA = -1;
  for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
    const a = I[3 * t] * 3, b = I[3 * t + 1] * 3, c = I[3 * t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (area > bestA) { bestA = area; best = t; }
  }
  const a = I[3 * best] * 3, b = I[3 * best + 1] * 3, c = I[3 * best + 2] * 3;
  return { point: [r4((P[a] + P[b] + P[c]) / 3), r4((P[a + 1] + P[b + 1] + P[c + 1]) / 3), r4((P[a + 2] + P[b + 2] + P[c + 2]) / 3)], type: f.type };
}

/**
 * The flat face whose outline the selected edges belong to: among the flat faces holding all of
 * them, the one turned most towards the top, then the largest.
 */
export function faceOfEdges(mesh: Pick<MeshResult, "faces" | "vertices" | "indices">, edges: number[]): number | null {
  if (!edges.length) return null;
  const area = (f: MeshResult["faces"][number]) => {
    let sum = 0;
    for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * mesh.indices[3 * t + k]);
      const u = [0, 1, 2].map((i) => mesh.vertices[b + i] - mesh.vertices[a + i]);
      const w = [0, 1, 2].map((i) => mesh.vertices[c + i] - mesh.vertices[a + i]);
      sum += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    }
    return sum;
  };
  let best: { i: number; z: number; area: number } | null = null;
  mesh.faces.forEach((f, i) => {
    if (f.type !== "PLANE" || !f.normal || !edges.every((e) => f.edges.includes(e))) return;
    const c = { i, z: f.normal[2], area: area(f) };
    if (!best || c.z > best.z + 1e-3 || (Math.abs(c.z - best.z) <= 1e-3 && c.area > best.area)) best = c;
  });
  return best ? (best as { i: number }).i : null;
}
