// An imported STL as compact project data: welded vertices and consistently oriented triangles.
// The mesh must be closed, otherwise it cannot become a solid that the other operations can modify.
import type { StlMesh } from "./stl";
import type { Vec3 } from "./types";

export interface IndexedMesh {
  /** xyz triples (mm). */
  vertices: Float32Array;
  /** Vertex index triples, counter-clockwise seen from outside. */
  triangles: Uint32Array;
}

/** Above this the geometry kernel becomes too slow on a phone. */
export const MAX_SOLID_TRIANGLES = 20000;

/** Welds coincident vertices (1e-4 mm) and drops the triangles that collapse. */
export function weld(positions: Float32Array): IndexedMesh {
  const ids = new Map<string, number>();
  const verts: number[] = [];
  const tris: number[] = [];
  const idOf = (o: number) => {
    const x = positions[o], y = positions[o + 1], z = positions[o + 2];
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = ids.get(k);
    if (id === undefined) {
      id = verts.length / 3;
      ids.set(k, id);
      verts.push(x, y, z);
    }
    return id;
  };
  for (let o = 0; o + 9 <= positions.length; o += 9) {
    const a = idOf(o), b = idOf(o + 3), c = idOf(o + 6);
    if (a !== b && b !== c && c !== a) tris.push(a, b, c);
  }
  return { vertices: Float32Array.from(verts), triangles: Uint32Array.from(tris) };
}

/**
 * Checks that every edge joins exactly two triangles, turns the triangles of each body the same way,
 * and makes the whole outward (positive volume). Throws a French message when the mesh is open.
 */
export function closeAndOrient(m: IndexedMesh): IndexedMesh {
  const n = m.vertices.length / 3;
  const count = m.triangles.length / 3;
  if (!count) throw new Error("Fichier STL vide.");
  const tris = Uint32Array.from(m.triangles);
  const byEdge = new Map<number, number[]>();
  const key = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 3; k++) {
      const e = key(tris[3 * t + k], tris[3 * t + ((k + 1) % 3)]);
      const list = byEdge.get(e);
      if (list) list.push(t);
      else byEdge.set(e, [t]);
    }
  }
  let open = 0, many = 0;
  for (const l of byEdge.values()) {
    if (l.length === 1) open++;
    else if (l.length > 2) many++;
  }
  if (open || many) {
    throw new Error(`Ce STL n'est pas fermé proprement (${open} arête(s) ouverte(s), ${many} partagée(s) par plus de deux triangles).`);
  }
  const has = (t: number, a: number, b: number) => [0, 1, 2].some((k) => tris[3 * t + k] === a && tris[3 * t + ((k + 1) % 3)] === b);
  const seen = new Uint8Array(count);
  for (let start = 0; start < count; start++) {
    if (seen[start]) continue;
    seen[start] = 1;
    const stack = [start];
    while (stack.length) {
      const t = stack.pop()!;
      for (let k = 0; k < 3; k++) {
        const a = tris[3 * t + k], b = tris[3 * t + ((k + 1) % 3)];
        for (const u of byEdge.get(key(a, b))!) {
          if (u === t || seen[u]) continue;
          // a neighbour must run along the shared edge in the opposite direction
          if (has(u, a, b)) { const s = tris[3 * u + 1]; tris[3 * u + 1] = tris[3 * u + 2]; tris[3 * u + 2] = s; }
          seen[u] = 1;
          stack.push(u);
        }
      }
    }
  }
  const v = m.vertices;
  let vol = 0;
  for (let t = 0; t < count; t++) {
    const a = 3 * tris[3 * t], b = 3 * tris[3 * t + 1], c = 3 * tris[3 * t + 2];
    vol += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
  }
  if (vol < 0) for (let t = 0; t < count; t++) { const s = tris[3 * t + 1]; tris[3 * t + 1] = tris[3 * t + 2]; tris[3 * t + 2] = s; }
  return { vertices: v, triangles: tris };
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** "<vertex count>:<base64 of float32 vertices then uint32 indices>" */
export function encodeMesh(m: IndexedMesh): string {
  const bytes = new Uint8Array(m.vertices.byteLength + m.triangles.byteLength);
  bytes.set(new Uint8Array(m.vertices.buffer, m.vertices.byteOffset, m.vertices.byteLength), 0);
  bytes.set(new Uint8Array(m.triangles.buffer, m.triangles.byteOffset, m.triangles.byteLength), m.vertices.byteLength);
  return `${m.vertices.length / 3}:${toBase64(bytes)}`;
}

export function decodeMesh(data: string): IndexedMesh {
  const i = data.indexOf(":");
  const n = Number(data.slice(0, i));
  const bytes = fromBase64(data.slice(i + 1));
  const vBytes = n * 12;
  if (!Number.isInteger(n) || n <= 0 || bytes.length <= vBytes || (bytes.length - vBytes) % 12) throw new Error("Données STL illisibles.");
  return { vertices: new Float32Array(bytes.buffer, 0, n * 3), triangles: new Uint32Array(bytes.buffer, vBytes, (bytes.length - vBytes) / 4) };
}

/**
 * Scales and rotates about the middle of the box, then puts the middle of the bottom at `pos`.
 */
export function placeMesh(m: IndexedMesh, at: { scale: number; rot: Vec3; pos: Vec3 }): IndexedMesh {
  const v = Float32Array.from(m.vertices);
  const rad = at.rot.map((d) => (d * Math.PI) / 180);
  // exact values for quarter turns, so that flat faces stay exactly flat and axis-aligned
  const trig = (f: (x: number) => number) => rad.map((a) => { const r = f(a); return Math.abs(r - Math.round(r)) < 1e-12 ? Math.round(r) : r; });
  const [cx, cy, cz] = trig(Math.cos), [sx, sy, sz] = trig(Math.sin);
  const box = () => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < v.length; i++) { const a = i % 3; if (v[i] < min[a]) min[a] = v[i]; if (v[i] > max[a]) max[a] = v[i]; }
    return { min, max };
  };
  const b0 = box();
  const c = [0, 1, 2].map((a) => (b0.min[a] + b0.max[a]) / 2);
  for (let i = 0; i < v.length; i += 3) {
    let x = (v[i] - c[0]) * at.scale, y = (v[i + 1] - c[1]) * at.scale, z = (v[i + 2] - c[2]) * at.scale;
    [y, z] = [y * cx - z * sx, y * sx + z * cx];
    [x, z] = [x * cy + z * sy, -x * sy + z * cy];
    [x, y] = [x * cz - y * sz, x * sz + y * cz];
    v[i] = x; v[i + 1] = y; v[i + 2] = z;
  }
  const b = box();
  const move = [at.pos[0] - (b.min[0] + b.max[0]) / 2, at.pos[1] - (b.min[1] + b.max[1]) / 2, at.pos[2] - b.min[2]];
  for (let i = 0; i < v.length; i++) v[i] += move[i % 3];
  return { vertices: v, triangles: m.triangles };
}

/** A parsed STL file, ready to be stored in a project. Throws a French message when it cannot become a solid. */
export function solidMeshFromStl(stl: StlMesh): { data: string; triangles: number; bbox: { min: Vec3; max: Vec3 } } {
  if (stl.triangles > MAX_SOLID_TRIANGLES) {
    throw new Error(`Ce STL a ${stl.triangles} triangles : au-delà de ${MAX_SOLID_TRIANGLES}, il est trop lourd pour être modifié.`);
  }
  const m = closeAndOrient(weld(stl.positions));
  const centred = placeMesh(m, { scale: 1, rot: [0, 0, 0], pos: [0, 0, 0] });
  return { data: encodeMesh(centred), triangles: m.triangles.length / 3, bbox: stl.bbox };
}
