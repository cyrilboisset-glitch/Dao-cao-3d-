// Screw heads and threads from the faces of a round rod: detects circular end faces and complete cylindrical faces
// in the mesh, and proposes starting dimensions (proportions only: the user adjusts them in the panel).
import { specsForDiameter } from "./threads";
import { defaultHole, defaultPrimitive } from "./doc";
import { newId } from "../sketch/entities";
import type { Axis, HoleFeature, MeshResult, PrimitiveFeature, ThreadFeature, Vec3 } from "./types";

export interface RodEnd { axis: Axis; /** +1 when the outward normal points to +axis, −1 otherwise. */ sign: 1 | -1; /** Coordinate of the face along the axis. */ at: number; centre: Vec3; r: number }
export interface Rod { axis: Axis; centre: Vec3; r: number; min: number; max: number }

const AX: Axis[] = ["x", "y", "z"];
const idx = (a: Axis) => AX.indexOf(a);

function faceBox(mesh: MeshResult, i: number) {
  const f = mesh.faces[i];
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const verts: Vec3[] = [];
  const nsum: Vec3 = [0, 0, 0];
  for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k] * 3;
      const p: Vec3 = [mesh.vertices[v], mesh.vertices[v + 1], mesh.vertices[v + 2]];
      verts.push(p);
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a], p[a]); max[a] = Math.max(max[a], p[a]);
        nsum[a] += Math.abs(mesh.normals[v + a]);
      }
    }
  }
  return { min, max, verts, nsum };
}

/** A planar face bounded by a full circle whose normal is along an axis (the end of a rod). */
export function circleFace(mesh: MeshResult, i: number): RodEnd | null {
  const f = mesh.faces[i];
  if (!f || f.type !== "PLANE" || !f.normal) return null;
  const axis = AX.find((_, k) => Math.abs(f.normal![k]) > 0.9999);
  if (!axis) return null;
  const a = idx(axis);
  const [p, q] = [0, 1, 2].filter((k) => k !== a);
  const { min, max, verts } = faceBox(mesh, i);
  const w1 = max[p] - min[p], w2 = max[q] - min[q];
  if (w1 < 1e-6 || Math.abs(w1 - w2) > 1e-3 * w1 + 1e-4) return null;
  const c: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const r = w1 / 2;
  // a square also has equal sides: the outermost vertices must lie on the circle, not at the corners
  const far = Math.max(...verts.map((v) => Math.hypot(v[p] - c[p], v[q] - c[q])));
  if (Math.abs(far - r) > 2e-3 * r + 1e-4) return null;
  return { axis, sign: f.normal[a] > 0 ? 1 : -1, at: c[a], centre: c, r };
}

/** A complete cylindrical face with its axis along x, y or z (the length of a rod). */
export function rodFace(mesh: MeshResult, i: number): Rod | null {
  const f = mesh.faces[i];
  if (!f || f.type !== "CYLINDRE") return null;
  const { min, max, nsum } = faceBox(mesh, i);
  const a = nsum.indexOf(Math.min(...nsum)); // the normals of a cylinder are perpendicular to its axis
  const [p, q] = [0, 1, 2].filter((k) => k !== a);
  const w1 = max[p] - min[p], w2 = max[q] - min[q];
  if (w1 < 1e-6 || Math.abs(w1 - w2) > 1e-3 * w1 + 1e-4) return null; // a part of a cylinder, not the whole turn
  const centre: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  return { axis: AX[a], centre, r: w1 / 2, min: min[a], max: max[a] };
}

export interface Bore { axis: Axis; centre: Vec3; r: number; min: number; max: number }

/** A complete cylindrical face seen from inside (a bore: the wall of a hole), axis along x, y or z. */
export function boreFace(mesh: MeshResult, i: number): Bore | null {
  const rod = rodFace(mesh, i);
  if (!rod) return null;
  const f = mesh.faces[i];
  const a = idx(rod.axis);
  const [p, q] = [0, 1, 2].filter((k) => k !== a);
  const v = mesh.indices[3 * f.triStart] * 3;
  const radial = [mesh.vertices[v + p] - rod.centre[p], mesh.vertices[v + q] - rod.centre[q]];
  const n = [mesh.normals[v + p], mesh.normals[v + q]];
  if (radial[0] * n[0] + radial[1] * n[1] >= 0) return null; // normal pointing outwards: a rod, not a hole
  // the radius from the vertices themselves (they lie on the circle, the bounding box may miss the quadrants)
  const { verts } = faceBox(mesh, i);
  const r = Math.max(...verts.map((w) => Math.hypot(w[p] - rod.centre[p], w[q] - rod.centre[q])));
  return { axis: rod.axis, centre: rod.centre, r, min: rod.min, max: rod.max };
}

/** A hole to thread from its wall: where it starts, which way is outwards, its diameter, and its depth (null = open at both ends). */
export function boreTapFeature(mesh: MeshResult, bore: Bore, near: Vec3 | null): HoleFeature | null {
  const a = idx(bore.axis);
  const tol = 0.02;
  // a blind hole has a disc at one end, as wide as the bore, whose normal points into the cavity
  let bottom: RodEnd | null = null;
  for (let k = 0; k < mesh.faces.length; k++) {
    const e = circleFace(mesh, k);
    if (!e || e.axis !== bore.axis) continue;
    if (Math.abs(e.r - bore.r) > 0.01 * bore.r + 0.01) continue;
    if ([0, 1, 2].some((c) => c !== a && Math.abs(e.centre[c] - bore.centre[c]) > tol)) continue;
    const atMin = Math.abs(e.at - bore.min) < tol && e.sign === 1;
    const atMax = Math.abs(e.at - bore.max) < tol && e.sign === -1;
    if (atMin || atMax) { bottom = e; break; }
  }
  const point: Vec3 = [...bore.centre] as Vec3;
  const normal: Vec3 = [0, 0, 0];
  let depth: number | null;
  if (bottom) {
    const mouthAtMax = Math.abs(bottom.at - bore.min) < tol; // bottom at the min end: the hole opens towards +axis
    point[a] = mouthAtMax ? bore.max : bore.min;
    normal[a] = mouthAtMax ? 1 : -1;
    depth = bore.max - bore.min;
  } else {
    const fromMin = !near || Math.abs(near[a] - bore.min) <= Math.abs(near[a] - bore.max);
    point[a] = fromMin ? bore.min : bore.max;
    normal[a] = fromMin ? -1 : 1;
    depth = null;
  }
  // the mesh is a polygon: measured values are a few thousandths off. Snap to a tenth when that close, else keep two decimals.
  const r3 = (v: number) => { const t = Math.round(v * 10) / 10; return Math.abs(t - v) < 0.02 ? t : Math.round(v * 100) / 100; };
  const f = defaultHole(point.map(r3) as Vec3, normal);
  f.dia = r3(bore.r * 2);
  f.depth = depth === null ? null : r3(depth);
  f.existing = true;
  return f;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export type HeadKind = "round" | "hexmale" | "hexfemale";

/** Starting proportions of the heads (editable afterwards): round head Ø 1.5 D × D, hex head across flats 1.6 D × 0.65 D, hex socket across flats 0.5 D × 0.5 D deep. */
export function headFeature(kind: HeadKind, end: RodEnd): PrimitiveFeature {
  const D = end.r * 2;
  const f = defaultPrimitive(kind === "round" ? "cylinder" : "prism", true);
  f.axis = end.axis;
  const base: Vec3 = [...end.centre] as Vec3;
  const a = idx(end.axis);
  let h: number;
  if (kind === "round") { f.p = { r: round1(0.75 * D) || 0.1, h: (h = round1(D)) }; }
  else if (kind === "hexmale") { f.p = { r: round1((1.6 * D) / Math.sqrt(3)), n: 6, h: (h = round1(0.65 * D)) }; }
  else { const depth = round1(0.5 * D); f.p = { r: round1((0.5 * D) / Math.sqrt(3)), n: 6, h: (h = depth + 1) }; f.mode = "cut"; }
  if (kind === "hexfemale") {
    // pocket: from 1 mm outside the face down into the material
    base[a] = end.sign > 0 ? end.at - (h - 1) : end.at - 1;
  } else {
    base[a] = end.sign > 0 ? end.at : end.at - h;
  }
  f.pos = base;
  return f;
}

/** Default thread on a rod: from the end nearest to `near`, over the whole length. Pitch: the coarse metric pitch when the diameter is an M size. */
export function threadFeature(rod: Rod, near: Vec3 | null): ThreadFeature {
  const a = idx(rod.axis);
  const fromMin = !near || Math.abs(near[a] - rod.min) <= Math.abs(near[a] - rod.max);
  const point: Vec3 = [...rod.centre] as Vec3;
  point[a] = fromMin ? rod.min : rod.max;
  const dir: Vec3 = [0, 0, 0];
  dir[a] = fromMin ? 1 : -1;
  const D = rod.r * 2;
  const match = specsForDiameter(D)[0];
  const len = rod.max - rod.min;
  return { id: newId("f"), kind: "thread", point, dir, r: rod.r, pitch: match ? match.pitch : 1, profile: match?.profile, length: len, offset: 0, rodLen: len };
}
