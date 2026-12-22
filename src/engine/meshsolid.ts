// Turns a closed triangle mesh into an OpenCascade solid. Coplanar neighbouring triangles become one
// flat face (with its holes), so that the faces of the part can be sketched on, drilled or measured.
import { cast, getOC, type Shape3D } from "replicad";
import { decodeMesh, placeMesh, type IndexedMesh } from "../model/meshdata";
import type { MeshFeature, Vec3 } from "../model/types";
import { FeatureError } from "./build";

/** Largest distance (mm) between a vertex and the plane of the face it is merged into. */
const FLAT = 5e-4;

interface Region {
  normal: Vec3;
  /** Closed boundary loops (vertex indices), the outer one first. */
  loops: number[][];
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Groups the triangles into flat regions. With `merge` false every triangle stays on its own. */
export function flatRegions(m: IndexedMesh, merge = true): Region[] {
  const nv = m.vertices.length / 3;
  const t = m.triangles;
  const count = t.length / 3;
  const P = (i: number): Vec3 => [m.vertices[3 * i], m.vertices[3 * i + 1], m.vertices[3 * i + 2]];
  const normals: Vec3[] = [];
  const area = new Float64Array(count);
  const owner = new Map<number, number>(); // directed edge a->b => its triangle
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [t[3 * i], t[3 * i + 1], t[3 * i + 2]];
    const n = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    const l = Math.hypot(...n);
    area[i] = l;
    normals.push(l > 0 ? [n[0] / l, n[1] / l, n[2] / l] : [0, 0, 0]);
    owner.set(a * nv + b, i);
    owner.set(b * nv + c, i);
    owner.set(c * nv + a, i);
  }

  // largest triangles first: they give the most reliable plane
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => area[b] - area[a]);
  const region = new Int32Array(count).fill(-1);
  const groups: number[][] = [];
  for (const seed of order) {
    if (region[seed] >= 0) continue;
    const id = groups.length;
    const n = normals[seed];
    const origin = P(t[3 * seed]);
    const list = [seed];
    region[seed] = id;
    for (let h = 0; merge && h < list.length; h++) {
      const i = list[h];
      for (let k = 0; k < 3; k++) {
        const a = t[3 * i + k], b = t[3 * i + ((k + 1) % 3)];
        const j = owner.get(b * nv + a);
        if (j === undefined || region[j] >= 0 || dot(normals[j], n) < 0.999) continue;
        if ([0, 1, 2].some((q) => Math.abs(dot(sub(P(t[3 * j + q]), origin), n)) > FLAT)) continue;
        region[j] = id;
        list.push(j);
      }
    }
    groups.push(list);
  }

  const out: Region[] = [];
  const single = (i: number) => out.push({ normal: normals[i], loops: [[t[3 * i], t[3 * i + 1], t[3 * i + 2]]] });
  for (let id = 0; id < groups.length; id++) {
    const list = groups[id];
    if (list.length === 1) { single(list[0]); continue; }
    const next = new Map<number, number>();
    let pinched = false;
    for (const i of list) {
      for (let k = 0; k < 3; k++) {
        const a = t[3 * i + k], b = t[3 * i + ((k + 1) % 3)];
        const j = owner.get(b * nv + a);
        if (j !== undefined && region[j] === id) continue;
        if (next.has(a)) pinched = true;
        next.set(a, b);
      }
    }
    const n = normals[list[0]];
    const loops: { pts: number[]; area: number }[] = [];
    while (!pinched && next.size) {
      const [start] = next.keys();
      const pts: number[] = [];
      let v = start;
      do {
        pts.push(v);
        const w = next.get(v);
        if (w === undefined) { pinched = true; break; }
        next.delete(v);
        v = w;
      } while (v !== start);
      let s: Vec3 = [0, 0, 0];
      for (let k = 1; k + 1 < pts.length; k++) {
        const c = cross(sub(P(pts[k]), P(pts[0])), sub(P(pts[k + 1]), P(pts[0])));
        s = [s[0] + c[0], s[1] + c[1], s[2] + c[2]];
      }
      loops.push({ pts, area: dot(s, n) });
    }
    loops.sort((a, b) => b.area - a.area);
    if (pinched || !loops.length || loops.filter((l) => l.area > 0).length !== 1) { list.forEach(single); continue; }
    out.push({ normal: n, loops: loops.map((l) => l.pts) });
  }
  return merge ? dropStraightPoints(m, out) : out;
}

/** Removes the points in the middle of a straight side shared by two faces, so that the side is one edge. */
function dropStraightPoints(m: IndexedMesh, regions: Region[]): Region[] {
  const P = (i: number): Vec3 => [m.vertices[3 * i], m.vertices[3 * i + 1], m.vertices[3 * i + 2]];
  const around = new Map<number, Set<number>>();
  const link = (a: number, b: number) => { (around.get(a) ?? around.set(a, new Set()).get(a)!).add(b); };
  for (const r of regions) for (const l of r.loops) l.forEach((a, i) => { const b = l[(i + 1) % l.length]; link(a, b); link(b, a); });
  const drop = new Set<number>();
  for (const [v, set] of around) {
    if (set.size !== 2) continue;
    const [a, b] = set;
    const u = sub(P(a), P(v)), w = sub(P(b), P(v));
    const lu = Math.hypot(...u), lw = Math.hypot(...w);
    if (dot(u, w) < 0 && Math.hypot(...cross(u, w)) / Math.max(lu + lw, 1e-9) < FLAT / 5) drop.add(v);
  }
  if (!drop.size) return regions;
  // never leave a loop with fewer than three corners
  for (const r of regions) for (const l of r.loops) if (l.filter((v) => !drop.has(v)).length < 3) l.forEach((v) => drop.delete(v));
  return regions.map((r) => ({ normal: r.normal, loops: r.loops.map((l) => l.filter((v) => !drop.has(v))) }));
}

/** Builds faces sharing their edges; returns null when the kernel refuses one of them. */
function build(m: IndexedMesh, regions: Region[]): Shape3D | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oc = getOC() as any;
  const made: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(x: T): T => { made.push(x); return x; };
  const P = (i: number) => [m.vertices[3 * i], m.vertices[3 * i + 1], m.vertices[3 * i + 2]] as const;
  const nv = m.vertices.length / 3;
  const vertex = new Map<number, unknown>();
  const vert = (i: number) => {
    let v = vertex.get(i);
    if (!v) {
      const p = keep(new oc.gp_Pnt(...P(i)));
      v = keep(keep(new oc.BRepBuilderAPI_MakeVertex(p)).Vertex() as { delete(): void });
      vertex.set(i, v);
    }
    return v;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const edges = new Map<number, any>();
  const edge = (a: number, b: number) => {
    const key = a < b ? a * nv + b : b * nv + a;
    let e = edges.get(key);
    if (!e) {
      e = keep(keep(new oc.BRepBuilderAPI_MakeEdge(vert(Math.min(a, b)), vert(Math.max(a, b)))).Edge());
      edges.set(key, e);
    }
    return a < b ? e : keep(oc.TopoDS.Edge(keep(e.Reversed())));
  };
  const builder = keep(new oc.TopoDS_Builder());
  const shell = keep(new oc.TopoDS_Shell());
  builder.MakeShell(shell);
  try {
    for (const r of regions) {
      const wires = r.loops.map((l) => {
        const mw = keep(new oc.BRepBuilderAPI_MakeWire());
        for (let i = 0; i < l.length; i++) mw.Add(edge(l[i], l[(i + 1) % l.length]));
        return keep(mw.Wire() as { delete(): void });
      });
      const mf = keep(new oc.BRepBuilderAPI_MakeFace(wires[0], true));
      for (let i = 1; i < wires.length; i++) mf.Add(wires[i]);
      if (!mf.IsDone()) return null;
      builder.Add(shell, keep(mf.Face() as { delete(): void }));
    }
    const ms = keep(new oc.BRepBuilderAPI_MakeSolid());
    ms.Add(shell);
    return cast(ms.Solid()) as Shape3D;
  } catch {
    return null;
  } finally {
    for (const x of made) try { x.delete(); } catch { /* already freed */ }
  }
}

/** Null when no valid solid can be built. */
export function solidFromMesh(m: IndexedMesh): Shape3D | null {
  return build(m, flatRegions(m)) ?? build(m, flatRegions(m, false));
}

export function buildImported(f: MeshFeature): Shape3D {
  if (!(f.scale > 0)) throw new FeatureError("L'échelle doit être supérieure à 0.");
  const shape = solidFromMesh(placeMesh(decodeMesh(f.data), f));
  if (!shape) throw new FeatureError("Ce STL ne peut pas être transformé en volume.");
  return shape;
}
