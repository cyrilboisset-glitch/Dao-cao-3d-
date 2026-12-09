// Screw heads and threads from the faces of a round rod: detects circular end faces and complete cylindrical faces
// in the mesh, and proposes starting dimensions (proportions only: the user adjusts them in the panel).
import { METRIC_COARSE_PITCH } from "./profiles";
import { defaultPrimitive } from "./doc";
import { newId } from "../sketch/entities";
import type { Axis, MeshResult, PrimitiveFeature, ThreadFeature, Vec3 } from "./types";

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
  const match = Object.entries(METRIC_COARSE_PITCH).find(([size]) => Math.abs(Number(size.slice(1)) - D) < 0.06);
  const len = rod.max - rod.min;
  return { id: newId("f"), kind: "thread", point, dir, r: rod.r, pitch: match ? match[1] : 1, length: len, offset: 0, rodLen: len };
}
