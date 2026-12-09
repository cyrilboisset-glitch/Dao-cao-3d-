import opencascade from "replicad-opencascadejs";
import { setOC } from "replicad";
import { Engine } from "../src/engine/engine";
import type {
  ChamferFeature, DocumentModel, EdgeRef, Feature, FilletFeature, HoleFeature, MeshResult, PrimitiveFeature,
  SketchEntity, SketchFeature, ExtrudeFeature, RevolveFeature, PlaneDef,
} from "../src/model/types";

let ready = false;
export async function initOC() {
  if (ready) return;
  setOC(await opencascade());
  ready = true;
}

export const OPT = { tolerance: 0.01, angularTolerance: 0.1, detail: true };
let n = 0;
export const id = (p = "f") => `${p}${++n}`;

export const XY: PlaneDef = { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] };
export const XZ: PlaneDef = { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, -1, 0] };

export const box = (w: number, d: number, h: number, pos: [number, number, number] = [0, 0, 0], mode: PrimitiveFeature["mode"] = "union"): PrimitiveFeature =>
  ({ id: id(), kind: "primitive", shape: "box", p: { w, d, h }, pos, axis: "z", mode });
export const cyl = (r: number, h: number, pos: [number, number, number] = [0, 0, 0], axis: "x" | "y" | "z" = "z", mode: PrimitiveFeature["mode"] = "union"): PrimitiveFeature =>
  ({ id: id(), kind: "primitive", shape: "cylinder", p: { r, h }, pos, axis, mode });
export const sphere = (r: number, pos: [number, number, number] = [0, 0, 0], mode: PrimitiveFeature["mode"] = "union"): PrimitiveFeature =>
  ({ id: id(), kind: "primitive", shape: "sphere", p: { r }, pos, axis: "z", mode });
export const cone = (r: number, r2: number, h: number, pos: [number, number, number] = [0, 0, 0], axis: "x" | "y" | "z" = "z"): PrimitiveFeature =>
  ({ id: id(), kind: "primitive", shape: "cone", p: { r, r2, h }, pos, axis, mode: "union" });
export const sketch = (entities: SketchEntity[], plane: PlaneDef = XY): SketchFeature => ({ id: id("s"), kind: "sketch", plane, entities });
export const extrude = (sk: SketchFeature, dist: number, o: Partial<ExtrudeFeature> = {}): ExtrudeFeature =>
  ({ id: id(), kind: "extrude", sketch: sk.id, dist, symmetric: false, flip: false, through: false, mode: "union", ...o });
export const revolve = (sk: SketchFeature, angle = 360, axis: "x" | "y" = "y", mode: RevolveFeature["mode"] = "union"): RevolveFeature =>
  ({ id: id(), kind: "revolve", sketch: sk.id, angle, axis, mode });
export const hole = (point: [number, number, number], dia: number, depth: number | null, o: Partial<HoleFeature> = {}): HoleFeature =>
  ({ id: id(), kind: "hole", point, normal: [0, 0, 1], dia, depth, type: "simple", cbDia: 0, cbDepth: 0, ...o });
export const rect = (x1: number, y1: number, x2: number, y2: number, r = 0): SketchEntity => ({ id: id("e"), type: "rect", p1: [x1, y1], p2: [x2, y2], r });
export const circle = (x: number, y: number, r: number): SketchEntity => ({ id: id("e"), type: "circle", c: [x, y], r });

export function run(features: Feature[], engine = new Engine(), opt = OPT) {
  const doc = { features } as Pick<DocumentModel, "features">;
  return { engine, res: engine.compute(doc, opt) };
}

export const ref = (mesh: MeshResult, pred: (e: MeshResult["edges"][number]) => boolean): EdgeRef[] =>
  mesh.edges.filter(pred).map((e) => ({ mid: e.mid, len: e.length }));

export const fillet = (edges: EdgeRef[], r: number): FilletFeature => ({ id: id(), kind: "fillet", edges, r });
export const chamfer = (edges: EdgeRef[], d: number): ChamferFeature => ({ id: id(), kind: "chamfer", edges, d });

export const near = (a: number, b: number, rel = 1e-3, abs = 1e-3) => Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b));

import { defaultPattern } from "../src/model/doc";
import type { PatternFeature } from "../src/model/types";
export const pattern = (source: Feature, o: Partial<PatternFeature> = {}): PatternFeature => ({ ...defaultPattern(source.id), ...o });
import type { ShellFeature, FaceRef } from "../src/model/types";
export const shell = (faces: FaceRef[], t: number): ShellFeature => ({ id: id(), kind: "shell", faces, t });
