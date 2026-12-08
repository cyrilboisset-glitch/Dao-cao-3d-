// Meshing and mesh checks for OpenCascade shapes (shared by the worker and the Node tests).
import { measureArea, measureVolume, type Shape3D } from "replicad";
import type { EdgeInfo, FaceInfo, MeshResult, Vec3 } from "../model/types";

export interface MeshOptions {
  tolerance: number;
  angularTolerance: number;
  /** Also compute face/edge descriptors (needed for picking, not for exports or checks). */
  detail: boolean;
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l < 1e-12 ? [0, 0, 0] : [v[0] / l, v[1] / l, v[2] / l];
};

export function meshShape(shape: Shape3D, opt: MeshOptions): MeshResult {
  const m = shape.mesh({ tolerance: opt.tolerance, angularTolerance: opt.angularTolerance });
  const e = shape.meshEdges({ tolerance: opt.tolerance, angularTolerance: opt.angularTolerance });
  const vertices = Float32Array.from(m.vertices);
  const normals = Float32Array.from(m.normals);
  const indices = Uint32Array.from(m.triangles);
  const edgeLines = Float32Array.from(e.lines);
  const integrity = checkWatertight(vertices, indices);

  const bounds = shape.boundingBox.bounds;
  const faces: FaceInfo[] = [];
  const edges: EdgeInfo[] = [];
  if (opt.detail) {
    const edgeList = shape.edges;
    const edgeIndex = new Map<number, number>();
    edgeList.forEach((ed, i) => edgeIndex.set(ed.hashCode, i));
    const groupByFace = new Map<number, { start: number; count: number }>();
    for (const g of m.faceGroups) groupByFace.set(g.faceId, g);
    const faceList = shape.faces;
    faceList.forEach((f, i) => {
      const g = groupByFace.get(f.hashCode) ?? m.faceGroups[i];
      let normal: Vec3 | undefined;
      const type = String(f.geomType);
      if (type === "PLANE") {
        const n = f.normalAt();
        normal = unit([n.x, n.y, n.z]);
      }
      faces.push({
        type,
        normal,
        triStart: g ? g.start / 3 : 0,
        triCount: g ? g.count / 3 : 0,
        edges: f.edges.map((x) => edgeIndex.get(x.hashCode)).filter((x): x is number => x !== undefined),
      });
    });
    const groupByEdge = new Map<number, { start: number; count: number }>();
    for (const g of e.edgeGroups) groupByEdge.set(g.edgeId, g);
    edgeList.forEach((ed, i) => {
      const g = groupByEdge.get(ed.hashCode) ?? e.edgeGroups[i];
      const mid = ed.pointAt(0.5);
      const a = ed.startPoint;
      const b = ed.endPoint;
      const ta = ed.tangentAt(0);
      const tb = ed.tangentAt(1);
      edges.push({
        type: String(ed.geomType),
        length: ed.length,
        mid: [mid.x, mid.y, mid.z],
        a: [a.x, a.y, a.z],
        b: [b.x, b.y, b.z],
        ta: unit([ta.x, ta.y, ta.z]),
        tb: unit([tb.x, tb.y, tb.z]),
        segStart: g ? g.start / 2 : 0,
        segCount: g ? g.count / 2 : 0,
      });
    });
  }

  return {
    vertices,
    normals,
    indices,
    edgeLines,
    faces,
    edges,
    bbox: { min: bounds[0] as Vec3, max: bounds[1] as Vec3 },
    volume: measureVolume(shape),
    area: measureArea(shape),
    triangles: indices.length / 3,
    ...integrity,
  };
}

/**
 * Welds coincident vertices (1e-4 mm grid), then counts, for each undirected edge, how many
 * triangles use it. A watertight mesh uses every edge exactly twice.
 */
export function checkWatertight(v: Float32Array, t: Uint32Array) {
  const q = 1e4;
  const ids = new Map<string, number>();
  const map = new Uint32Array(v.length / 3);
  for (let i = 0; i < map.length; i++) {
    const k = `${Math.round(v[3 * i] * q)},${Math.round(v[3 * i + 1] * q)},${Math.round(v[3 * i + 2] * q)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = ids.size;
      ids.set(k, id);
    }
    map[i] = id;
  }
  const edges = new Map<number, number>();
  const n = ids.size + 1;
  const add = (a: number, b: number) => {
    if (a === b) return;
    const key = a < b ? a * n + b : b * n + a;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  };
  for (let i = 0; i < t.length; i += 3) {
    const a = map[t[i]], b = map[t[i + 1]], c = map[t[i + 2]];
    // A collapsed triangle (two coincident vertices, e.g. at a pole) has no area: it must not
    // count, otherwise its two identical edges would be seen as a non-manifold edge.
    if (a === b || b === c || c === a) continue;
    add(a, b);
    add(b, c);
    add(c, a);
  }
  let open = 0, nonManifold = 0;
  for (const c of edges.values()) {
    if (c === 1) open++;
    else if (c > 2) nonManifold++;
  }
  return { watertight: t.length > 0 && open === 0 && nonManifold === 0, openEdges: open, nonManifoldEdges: nonManifold };
}

/** Quick integrity test of a shape: meshes it coarsely (relative to its size). */
export function isWatertightShape(shape: Shape3D): boolean {
  const b = shape.boundingBox.bounds;
  const diag = Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]);
  const tol = Math.max(0.02, diag * 0.002);
  const m = shape.mesh({ tolerance: tol, angularTolerance: 0.4 });
  return checkWatertight(Float32Array.from(m.vertices), Uint32Array.from(m.triangles)).watertight;
}

/** Binary STL (mm) written from an already checked mesh. */
export function toBinaryStl(mesh: Pick<MeshResult, "vertices" | "indices">): ArrayBuffer {
  const n = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const header = "Binary STL, units: mm";
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, n, true);
  const v = mesh.vertices;
  let o = 84;
  for (let i = 0; i < n; i++) {
    const a = mesh.indices[3 * i] * 3, b = mesh.indices[3 * i + 1] * 3, c = mesh.indices[3 * i + 2] * 3;
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2];
    const wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
    for (const [k, base] of [[0, a], [1, b], [2, c]] as const) {
      dv.setFloat32(o + 12 + k * 12, v[base], true);
      dv.setFloat32(o + 16 + k * 12, v[base + 1], true);
      dv.setFloat32(o + 20 + k * 12, v[base + 2], true);
    }
    dv.setUint16(o + 48, 0, true);
    o += 50;
  }
  return buf;
}

/** Signed volume of a closed triangle mesh (positive when triangles face outwards). */
export function meshSignedVolume(v: Float32Array, idx: Uint32Array): number {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    s +=
      (v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) -
        v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) +
        v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])) / 6;
  }
  return s;
}
