// Surface textures as real relief: the faces chosen by the user are refined (every triangle edge is
// cut until it is shorter than a fraction of the pattern) and their vertices are pushed along the
// surface normal by the pattern's height. The solid itself is not changed: this works on the mesh,
// so it applies to the preview and to the STL / 3MF / OBJ exports alike.
import type { FaceInfo, MeshResult, TexFaceRef, TextureFeature, Vec3 } from "../model/types";
import { textureById, textureHeight } from "../model/texture";
import { faceAxes } from "../model/textface";
import { checkWatertight } from "./mesh";

/** Triangle budget: beyond this the preview and the export would become too heavy. */
export const MAX_TRIANGLES = 450_000;

interface Work {
  /** Welded vertex positions. */
  wpos: number[];
  /** Three welded vertex ids per triangle. */
  tw: number[];
  /** Three corner normals (9 numbers) per triangle. */
  tn: number[];
  /** Face id per triangle. */
  tf: number[];
}

export interface TextureOutcome {
  mesh: MeshResult;
  /** Error message per texture id (the texture is then skipped). */
  errors: Record<string, string>;
  /** Short information per texture id. */
  notes: Record<string, string>;
}

const KEY = 4194304; // 2^22: welded ids stay below this
const ekey = (a: number, b: number) => (a < b ? a * KEY + b : b * KEY + a);

function weld(mesh: MeshResult): Work {
  const ids = new Map<string, number>();
  const wpos: number[] = [];
  const map = new Int32Array(mesh.vertices.length / 3);
  const q = 1e4;
  for (let i = 0; i < map.length; i++) {
    const x = mesh.vertices[3 * i], y = mesh.vertices[3 * i + 1], z = mesh.vertices[3 * i + 2];
    const k = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
    let id = ids.get(k);
    if (id === undefined) { id = ids.size; ids.set(k, id); wpos.push(x, y, z); }
    map[i] = id;
  }
  const T = mesh.indices.length / 3;
  const tw = new Array<number>(3 * T), tn = new Array<number>(9 * T), tf = new Array<number>(T).fill(-1);
  for (let t = 0; t < T; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = mesh.indices[3 * t + k];
      tw[3 * t + k] = map[vi];
      tn[9 * t + 3 * k] = mesh.normals[3 * vi];
      tn[9 * t + 3 * k + 1] = mesh.normals[3 * vi + 1];
      tn[9 * t + 3 * k + 2] = mesh.normals[3 * vi + 2];
    }
  }
  mesh.faces.forEach((f, i) => { for (let t = f.triStart; t < f.triStart + f.triCount; t++) tf[t] = i; });
  return { wpos, tw, tn, tf };
}

function distPointTri(p: Vec3, a: Vec3, b: Vec3, c: Vec3): number {
  // closest point on a triangle (Ericson, Real-Time Collision Detection)
  const sub = (u: Vec3, v: Vec3): Vec3 => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const dot = (u: Vec3, v: Vec3) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  let q: Vec3;
  if (d1 <= 0 && d2 <= 0) q = a;
  else {
    const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
    if (d3 >= 0 && d4 <= d3) q = b;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); q = [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
      else {
        const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
        if (d6 >= 0 && d5 <= d6) q = c;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); q = [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); q = [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]; }
            else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; q = [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]; }
          }
        }
      }
    }
  }
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Finds the face a reference points at: the closest face of the same kind. */
export function matchFace(mesh: MeshResult, ref: TexFaceRef): number {
  let best = -1, bestD = Infinity;
  const P = mesh.vertices, I = mesh.indices;
  mesh.faces.forEach((f, fi) => {
    if (f.type !== ref.type) return;
    for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
      const v = (k: number): Vec3 => { const i = I[3 * t + k] * 3; return [P[i], P[i + 1], P[i + 2]]; };
      const d = distPointTri(ref.point, v(0), v(1), v(2));
      if (d < bestD) { bestD = d; best = fi; }
    }
  });
  return bestD < 0.5 ? best : -1;
}

// ------------------------------------------------------- face parametrisation ----

type Mapper = (p: Vec3, n: Vec3) => [number, number];

function faceMapper(work: Work, faceId: number, info: FaceInfo, pitch: number, rot: number): Mapper {
  const T = work.tf.length;
  const pts: Vec3[] = [], nrm: Vec3[] = [];
  for (let t = 0; t < T; t++) {
    if (work.tf[t] !== faceId) continue;
    for (let k = 0; k < 3; k++) {
      const w = work.tw[3 * t + k];
      pts.push([work.wpos[3 * w], work.wpos[3 * w + 1], work.wpos[3 * w + 2]]);
      nrm.push([work.tn[9 * t + 3 * k], work.tn[9 * t + 3 * k + 1], work.tn[9 * t + 3 * k + 2]]);
    }
  }
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const generic: Mapper = (p, n) => {
    const a = Math.abs(n[0]), b = Math.abs(n[1]), c = Math.abs(n[2]);
    if (c >= a && c >= b) return [p[0] / pitch, p[1] / pitch];
    if (a >= b) return [p[1] / pitch, p[2] / pitch];
    return [p[0] / pitch, p[2] / pitch];
  };
  if (!pts.length) return generic;
  const type = info.type.toUpperCase();

  if (type === "PLANE" && info.normal) {
    const { u, v } = faceAxes(info.normal);
    const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const U: Vec3 = [c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]];
    const V: Vec3 = [-s * u[0] + c * v[0], -s * u[1] + c * v[1], -s * u[2] + c * v[2]];
    let u0 = Infinity, v0 = Infinity;
    for (const p of pts) { u0 = Math.min(u0, dot(p, U)); v0 = Math.min(v0, dot(p, V)); }
    return (p) => [(dot(p, U) - u0) / pitch, (dot(p, V) - v0) / pitch];
  }

  // centre and radius from two vertices with different normals: p - R n is the same point (the axis / the centre)
  const centreOf = (): { c: Vec3; R: number } | null => {
    const A = 0;
    let B = -1, bd = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(nrm[A][0] - nrm[i][0], nrm[A][1] - nrm[i][1], nrm[A][2] - nrm[i][2]);
      if (d > bd) { bd = d; B = i; }
    }
    if (B < 0 || bd < 0.05) return null;
    const dn: Vec3 = [nrm[A][0] - nrm[B][0], nrm[A][1] - nrm[B][1], nrm[A][2] - nrm[B][2]];
    const dp: Vec3 = [pts[A][0] - pts[B][0], pts[A][1] - pts[B][1], pts[A][2] - pts[B][2]];
    const R = dot(dp, dn) / dot(dn, dn);
    return { c: [pts[A][0] - R * nrm[A][0], pts[A][1] - R * nrm[A][1], pts[A][2] - R * nrm[A][2]], R };
  };

  if (type.startsWith("CYL")) {
    let axis = -1;
    for (let k = 0; k < 3 && axis < 0; k++) if (nrm.every((n) => Math.abs(n[k]) < 0.03)) axis = k;
    const ce = axis >= 0 ? centreOf() : null;
    if (ce && Math.abs(ce.R) > 0.2) {
      const e1 = (axis + 1) % 3, e2 = (axis + 2) % 3;
      const R = Math.abs(ce.R), L = 2 * Math.PI * R, n = Math.max(1, Math.round(L / pitch)), unit = L / n;
      let v0 = Infinity;
      for (const p of pts) v0 = Math.min(v0, p[axis]);
      return (p) => [(Math.atan2(p[e2] - ce.c[e2], p[e1] - ce.c[e1]) / (2 * Math.PI)) * n, (p[axis] - v0) / unit];
    }
    return generic;
  }

  if (type.startsWith("SPHER")) {
    const ce = centreOf();
    if (ce && Math.abs(ce.R) > 0.2) {
      const R = Math.abs(ce.R), L = 2 * Math.PI * R, n = Math.max(1, Math.round(L / pitch)), unit = L / n;
      return (p) => {
        const dx = p[0] - ce.c[0], dy = p[1] - ce.c[1], dz = p[2] - ce.c[2];
        const lat = Math.asin(Math.max(-1, Math.min(1, dz / (Math.hypot(dx, dy, dz) || 1))));
        return [(Math.atan2(dy, dx) / (2 * Math.PI)) * n, (R * lat) / unit];
      };
    }
    return generic;
  }
  return generic;
}

// ----------------------------------------------------------------- refinement ----

/** Cuts every edge longer than `h` that belongs to a selected face, keeping the mesh conforming (shared midpoints). */
function refine(work: Work, selected: Set<number>, h: number): Work {
  let cur = work;
  for (let pass = 0; pass < 14; pass++) {
    const T = cur.tf.length;
    const split = new Map<number, number>(); // edge key → midpoint welded id (-1: to create)
    const wp = cur.wpos;
    const len = (a: number, b: number) => Math.hypot(wp[3 * a] - wp[3 * b], wp[3 * a + 1] - wp[3 * b + 1], wp[3 * a + 2] - wp[3 * b + 2]);
    for (let t = 0; t < T; t++) {
      if (!selected.has(cur.tf[t])) continue;
      for (let k = 0; k < 3; k++) {
        const a = cur.tw[3 * t + k], b = cur.tw[3 * t + ((k + 1) % 3)];
        if (a !== b && len(a, b) > h) split.set(ekey(a, b), -1);
      }
    }
    if (!split.size) return cur;
    const wpos = wp.slice();
    const mid = (a: number, b: number): number => {
      const k = ekey(a, b);
      let m = split.get(k) as number;
      if (m < 0) {
        m = wpos.length / 3;
        wpos.push((wp[3 * a] + wp[3 * b]) / 2, (wp[3 * a + 1] + wp[3 * b + 1]) / 2, (wp[3 * a + 2] + wp[3 * b + 2]) / 2);
        split.set(k, m);
      }
      return m;
    };
    const tw: number[] = [], tn: number[] = [], tf: number[] = [];
    const emit = (f: number, c: [number, Vec3][]) => {
      for (const [w, n] of c) { tw.push(w); tn.push(n[0], n[1], n[2]); }
      tf.push(f);
    };
    for (let t = 0; t < T; t++) {
      const w = [cur.tw[3 * t], cur.tw[3 * t + 1], cur.tw[3 * t + 2]];
      const n: Vec3[] = [0, 1, 2].map((k) => [cur.tn[9 * t + 3 * k], cur.tn[9 * t + 3 * k + 1], cur.tn[9 * t + 3 * k + 2]] as Vec3);
      const f = cur.tf[t];
      const has = [0, 1, 2].map((k) => { const a = w[k], b = w[(k + 1) % 3]; return a !== b && split.has(ekey(a, b)); });
      const cnt = (has[0] ? 1 : 0) + (has[1] ? 1 : 0) + (has[2] ? 1 : 0);
      if (cnt === 0) { emit(f, [[w[0], n[0]], [w[1], n[1]], [w[2], n[2]]]); continue; }
      const mn = (i: number, j: number): Vec3 => {
        const x = n[i][0] + n[j][0], y = n[i][1] + n[j][1], z = n[i][2] + n[j][2], l = Math.hypot(x, y, z) || 1;
        return [x / l, y / l, z / l];
      };
      if (cnt === 3) {
        const m0 = mid(w[0], w[1]), m1 = mid(w[1], w[2]), m2 = mid(w[2], w[0]);
        const n0 = mn(0, 1), n1 = mn(1, 2), n2 = mn(2, 0);
        emit(f, [[w[0], n[0]], [m0, n0], [m2, n2]]);
        emit(f, [[m0, n0], [w[1], n[1]], [m1, n1]]);
        emit(f, [[m2, n2], [m1, n1], [w[2], n[2]]]);
        emit(f, [[m0, n0], [m1, n1], [m2, n2]]);
        continue;
      }
      // rotate so that the split edge(s) come first: edge k is (k, k+1)
      if (cnt === 1) {
        const k = has.indexOf(true);
        const a = k, b = (k + 1) % 3, c = (k + 2) % 3;
        const m = mid(w[a], w[b]), nm = mn(a, b);
        emit(f, [[w[a], n[a]], [m, nm], [w[c], n[c]]]);
        emit(f, [[m, nm], [w[b], n[b]], [w[c], n[c]]]);
        continue;
      }
      // two split edges: the unsplit one is edge u = (u, u+1); the corner opposite to it, (u+2), is cut off
      const u = has.indexOf(false);
      const a = u, b = (u + 1) % 3, c = (u + 2) % 3; // edges (b,c) and (c,a) are split
      const mbc = mid(w[b], w[c]), mca = mid(w[c], w[a]);
      const nbc = mn(b, c), nca = mn(c, a);
      emit(f, [[mca, nca], [mbc, nbc], [w[c], n[c]]]);
      // quad a, b, mbc, mca: cut along the shorter diagonal
      const dAm = Math.hypot(wpos[3 * w[a]] - wpos[3 * mbc], wpos[3 * w[a] + 1] - wpos[3 * mbc + 1], wpos[3 * w[a] + 2] - wpos[3 * mbc + 2]);
      const dBm = Math.hypot(wpos[3 * w[b]] - wpos[3 * mca], wpos[3 * w[b] + 1] - wpos[3 * mca + 1], wpos[3 * w[b] + 2] - wpos[3 * mca + 2]);
      if (dAm <= dBm) {
        emit(f, [[w[a], n[a]], [w[b], n[b]], [mbc, nbc]]);
        emit(f, [[w[a], n[a]], [mbc, nbc], [mca, nca]]);
      } else {
        emit(f, [[w[a], n[a]], [w[b], n[b]], [mca, nca]]);
        emit(f, [[w[b], n[b]], [mbc, nbc], [mca, nca]]);
      }
    }
    cur = { wpos, tw, tn, tf };
    if (tf.length > MAX_TRIANGLES) throw new TextureError("Surface trop grande pour cette taille de motif : augmentez la taille du motif ou choisissez moins de faces.");
  }
  return cur;
}

export class TextureError extends Error {}

// ----------------------------------------------------------------- displacement ----

function applyOne(work: Work, mesh: MeshResult, f: TextureFeature): { work: Work; note: string } {
  const def = textureById(f.tex);
  if (!def) throw new TextureError("Cette texture n'existe plus dans la bibliothèque.");
  if (!(f.pitch > 0.3)) throw new TextureError("La taille du motif doit dépasser 0,3 mm.");
  if (!(f.depth >= 0)) throw new TextureError("La hauteur du relief est invalide.");
  if (!f.faces.length) throw new TextureError("Choisissez au moins une face.");
  const selected = new Set<number>();
  for (const r of f.faces) {
    const fi = matchFace(mesh, r);
    if (fi < 0) throw new TextureError("Une face choisie n'existe plus : retouchez la texture et choisissez de nouveau la face.");
    selected.add(fi);
  }
  if (def.id === "lisse" || f.depth === 0) return { work, note: "Aucun relief" };

  // face parametrisations, built from the unrefined faces
  const mappers = new Map<number, Mapper>();
  for (const fi of selected) mappers.set(fi, faceMapper(work, fi, mesh.faces[fi], f.pitch, f.rot));

  const h = Math.max(0.15, f.pitch / 20);
  const w2 = refine(work, selected, h);
  const T = w2.tf.length;
  const W = w2.wpos.length / 3;

  // boundary vertices: shared by triangles of different faces (they must not move, or the part would open)
  const firstFace = new Int32Array(W).fill(-1);
  const isBoundary = new Uint8Array(W);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
    const w = w2.tw[3 * t + k];
    if (firstFace[w] < 0) firstFace[w] = w2.tf[t];
    else if (firstFace[w] !== w2.tf[t]) isBoundary[w] = 1;
  }
  const F = Math.min(3, Math.max(0.5, f.depth * 2));
  const cell = F;
  const grid = new Map<string, number[]>();
  const gk = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  for (let w = 0; w < W; w++) if (isBoundary[w]) {
    const k = gk(w2.wpos[3 * w], w2.wpos[3 * w + 1], w2.wpos[3 * w + 2]);
    (grid.get(k) ?? (grid.set(k, []), grid.get(k)!)).push(w);
  }
  const distToBoundary = (x: number, y: number, z: number): number => {
    let best = Infinity;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const l = grid.get(`${cx + i},${cy + j},${cz + k}`);
      if (!l) continue;
      for (const w of l) best = Math.min(best, Math.hypot(x - w2.wpos[3 * w], y - w2.wpos[3 * w + 1], z - w2.wpos[3 * w + 2]));
    }
    return best;
  };

  // displacement of each welded vertex of the selected faces
  const disp = new Float64Array(W * 3);
  const moved = new Uint8Array(W);
  const sign = f.mode === "hollow" ? -1 : 1;
  for (let t = 0; t < T; t++) {
    const fi = w2.tf[t];
    if (!selected.has(fi)) continue;
    const map = mappers.get(fi)!;
    for (let k = 0; k < 3; k++) {
      const w = w2.tw[3 * t + k];
      if (moved[w] || isBoundary[w]) continue;
      const p: Vec3 = [w2.wpos[3 * w], w2.wpos[3 * w + 1], w2.wpos[3 * w + 2]];
      const n: Vec3 = [w2.tn[9 * t + 3 * k], w2.tn[9 * t + 3 * k + 1], w2.tn[9 * t + 3 * k + 2]];
      const [s, tt] = map(p, n);
      const d = distToBoundary(p[0], p[1], p[2]);
      const wt = d >= F ? 1 : d <= 0 ? 0 : (d / F) * (d / F) * (3 - (2 * d) / F);
      const a = sign * f.depth * textureHeight(def, s, tt) * wt;
      disp[3 * w] = n[0] * a; disp[3 * w + 1] = n[1] * a; disp[3 * w + 2] = n[2] * a;
      moved[w] = 1;
    }
  }
  const wpos = w2.wpos.slice();
  for (let w = 0; w < W; w++) if (moved[w]) { wpos[3 * w] += disp[3 * w]; wpos[3 * w + 1] += disp[3 * w + 1]; wpos[3 * w + 2] += disp[3 * w + 2]; }

  // smooth normals of the displaced vertices (area weighted)
  const acc = new Float64Array(W * 3);
  for (let t = 0; t < T; t++) {
    if (!selected.has(w2.tf[t])) continue;
    const a = w2.tw[3 * t], b = w2.tw[3 * t + 1], c = w2.tw[3 * t + 2];
    const ux = wpos[3 * b] - wpos[3 * a], uy = wpos[3 * b + 1] - wpos[3 * a + 1], uz = wpos[3 * b + 2] - wpos[3 * a + 2];
    const vx = wpos[3 * c] - wpos[3 * a], vy = wpos[3 * c + 1] - wpos[3 * a + 1], vz = wpos[3 * c + 2] - wpos[3 * a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // keep the orientation of the original normals (the mesh winding is not trusted blindly)
    const o = w2.tn[9 * t] + w2.tn[9 * t + 3] + w2.tn[9 * t + 6], o1 = w2.tn[9 * t + 1] + w2.tn[9 * t + 4] + w2.tn[9 * t + 7], o2 = w2.tn[9 * t + 2] + w2.tn[9 * t + 5] + w2.tn[9 * t + 8];
    if (nx * o + ny * o1 + nz * o2 < 0) { nx = -nx; ny = -ny; nz = -nz; }
    for (const w of [a, b, c]) { acc[3 * w] += nx; acc[3 * w + 1] += ny; acc[3 * w + 2] += nz; }
  }
  const tn = w2.tn.slice();
  for (let t = 0; t < T; t++) {
    if (!selected.has(w2.tf[t])) continue;
    for (let k = 0; k < 3; k++) {
      const w = w2.tw[3 * t + k];
      if (!moved[w]) continue;
      const l = Math.hypot(acc[3 * w], acc[3 * w + 1], acc[3 * w + 2]) || 1;
      tn[9 * t + 3 * k] = acc[3 * w] / l; tn[9 * t + 3 * k + 1] = acc[3 * w + 1] / l; tn[9 * t + 3 * k + 2] = acc[3 * w + 2] / l;
    }
  }
  return { work: { wpos, tw: w2.tw, tn, tf: w2.tf }, note: `${T.toLocaleString("fr-FR")} triangles` };
}

// -------------------------------------------------------------------- output ----

function assemble(work: Work, base: MeshResult): MeshResult {
  const T = work.tf.length, nf = base.faces.length;
  const count = new Int32Array(nf + 1);
  for (let t = 0; t < T; t++) count[work.tf[t] < 0 ? nf : work.tf[t]]++;
  const start = new Int32Array(nf + 2);
  for (let i = 0; i <= nf; i++) start[i + 1] = start[i] + count[i];
  const order = new Int32Array(T), fill = start.slice();
  for (let t = 0; t < T; t++) order[fill[work.tf[t] < 0 ? nf : work.tf[t]]++] = t;
  const vmap = new Map<number, number>();
  const vx: number[] = [], vn: number[] = [];
  const indices = new Uint32Array(3 * T);
  let volume = 0, area = 0;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let o = 0; o < T; o++) {
    const t = order[o], face = work.tf[t] < 0 ? nf : work.tf[t];
    const P: Vec3[] = [];
    for (let k = 0; k < 3; k++) {
      const w = work.tw[3 * t + k];
      const key = w * 65536 + face;
      let id = vmap.get(key);
      if (id === undefined) {
        id = vx.length / 3; vmap.set(key, id);
        vx.push(work.wpos[3 * w], work.wpos[3 * w + 1], work.wpos[3 * w + 2]);
        vn.push(work.tn[9 * t + 3 * k], work.tn[9 * t + 3 * k + 1], work.tn[9 * t + 3 * k + 2]);
      }
      indices[3 * o + k] = id;
      P.push([work.wpos[3 * w], work.wpos[3 * w + 1], work.wpos[3 * w + 2]]);
    }
    for (const p of P) for (let c = 0; c < 3; c++) { if (p[c] < min[c]) min[c] = p[c]; if (p[c] > max[c]) max[c] = p[c]; }
    const [a, b, c] = P;
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    area += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
  }
  const vertices = Float32Array.from(vx), normals = Float32Array.from(vn);
  const faces = base.faces.map((f, i) => ({ ...f, triStart: start[i], triCount: count[i] }));
  const integrity = checkWatertight(vertices, indices);
  return {
    ...base, vertices, normals, indices, faces, bbox: { min, max },
    volume: Math.abs(volume), area, triangles: T, ...integrity,
  };
}

/** Applies the textures, in order, to a detailed mesh. A texture that fails is skipped and reported. */
export function applyTextures(mesh: MeshResult, feats: TextureFeature[]): TextureOutcome {
  const errors: Record<string, string> = {}, notes: Record<string, string> = {};
  if (!feats.length || !mesh.faces.length) return { mesh, errors, notes };
  let work = weld(mesh);
  let changed = false;
  for (const f of feats) {
    try {
      const r = applyOne(work, mesh, f);
      if (r.work !== work) changed = true;
      work = r.work;
      notes[f.id] = r.note;
    } catch (e) {
      errors[f.id] = e instanceof TextureError ? e.message : "Cette texture n'a pas pu être calculée.";
    }
  }
  if (!changed) return { mesh, errors, notes };
  const out = assemble(work, mesh);
  if (!out.watertight) {
    for (const f of feats) if (!errors[f.id]) errors[f.id] = "Le relief rendrait la pièce non étanche : texture ignorée.";
    return { mesh, errors, notes: {} };
  }
  return { mesh: out, errors, notes };
}
