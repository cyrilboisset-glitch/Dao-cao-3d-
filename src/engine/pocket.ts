// « Extruder à l'intérieur » : the outline of a flat face, moved inwards by the wall thickness,
// is cut straight down into the part (leaving a bottom, or right through like a cookie cutter).
import { Vector, basicFaceExtrusion, cast, getOC, makeCompound, measureArea, measureVolume, type Face, type Shape3D, type Wire } from "replicad";
import type { PocketFeature, Vec3 } from "../model/types";
import { FeatureError, findFaces } from "./build";

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vec = (v: { x: number; y: number; z: number }): Vec3 => [v.x, v.y, v.z];

/** The faces enclosed by a closed wire moved by `d` (sign as understood by the kernel). */
function offsetFaces(wire: Wire, d: number): Face[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oc = getOC() as any;
  const out: Face[] = [];
  const builder = new oc.BRepOffsetAPI_MakeOffset(wire.wrapped, oc.GeomAbs_JoinType.GeomAbs_Arc, false);
  try {
    builder.Perform(d, 0);
    if (!builder.IsDone()) return out;
    const shape = builder.Shape();
    if (shape.IsNull()) return out;
    const ex = new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_WIRE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE);
    for (; ex.More(); ex.Next()) {
      const mf = new oc.BRepBuilderAPI_MakeFace(oc.TopoDS.Wire(ex.Current()), true);
      if (mf.IsDone()) out.push(cast(mf.Face()) as Face);
      mf.delete();
    }
    ex.delete();
    return out;
  } catch {
    return out;
  } finally {
    builder.delete();
  }
}

/** The outline moved towards the inside (smaller area) or the outside (larger area), whatever its direction. */
function moved(wire: Wire, t: number, inwards: boolean): Face[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oc = getOC() as any;
  const own = new oc.BRepBuilderAPI_MakeFace(wire.wrapped, true);
  if (!own.IsDone()) return [];
  const area = measureArea(cast(own.Face()) as Face);
  own.delete();
  for (const d of [-t, t]) {
    const faces = offsetFaces(wire, d);
    const a = faces.reduce((s, f) => s + measureArea(f), 0);
    if (faces.length && a > 1e-6 && (inwards ? a < area : a > area)) return faces;
  }
  return [];
}

export function buildPocket(shape: Shape3D, f: PocketFeature): { shape: Shape3D; note?: string } {
  if (!(f.t > 0)) throw new FeatureError("L'épaisseur des parois doit être supérieure à 0.");
  if (!f.through && !(f.bottom > 0)) throw new FeatureError("L'épaisseur du fond doit être supérieure à 0 (ou choisissez « Traversant »).");
  let face: Face;
  try { face = findFaces(shape, [f.face])[0]; } catch { throw new FeatureError("La face choisie n'existe plus (la pièce a changé en amont). Refaites la sélection."); }
  const n = vec(face.normalAt());
  const c = vec(face.center);

  // how far the part goes below the face
  const [min, max] = shape.boundingBox.bounds as [Vec3, Vec3];
  let extent = 0;
  for (let k = 0; k < 8; k++) {
    const p: Vec3 = [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]];
    extent = Math.max(extent, dot([c[0] - p[0], c[1] - p[1], c[2] - p[2]], n));
  }
  const depth = f.through ? extent + 1 : extent - f.bottom;
  if (!(depth > 0.01)) throw new FeatureError("Le fond est aussi épais que la pièce : réduisez-le.");

  const outer = face.clone().outerWire();
  const holes = face.clone().innerWires();
  const inside = moved(outer, f.t, true);
  if (!inside.length) throw new FeatureError("Parois trop épaisses pour cette forme : réduisez-les.");

  const down = (depthOf: number) => new Vector([-n[0] * depthOf, -n[1] * depthOf, -n[2] * depthOf]);
  const prisms = inside.map((x) => basicFaceExtrusion(x, down(depth)) as unknown as Shape3D);
  let tool: Shape3D = prisms.length === 1 ? prisms[0] : (makeCompound(prisms) as unknown as Shape3D);
  // holes of the face keep a wall around them too
  for (const hole of holes) {
    for (const around of moved(hole, f.t, false)) {
      const up = around.translate(n[0] * 0.5, n[1] * 0.5, n[2] * 0.5) as Face;
      const column = basicFaceExtrusion(up, down(depth + 1.5)) as unknown as Shape3D;
      tool = tool.cut(column);
      column.delete();
    }
  }
  const before = measureVolume(shape);
  const out = shape.cut(tool);
  const after = measureVolume(out);
  if (!(after > 1e-6) || !(after < before - 1e-6)) {
    out.delete();
    throw new FeatureError("Parois trop épaisses pour cette forme : réduisez-les.");
  }

  // the walls have the chosen thickness only if the sides under the face are straight
  const rim = face.edges;
  const tapered = shape.faces.some((side) => {
    if (side.isSame(face) || !side.edges.some((e) => rim.some((r) => r.isSame(e)))) return false;
    return Math.abs(dot(vec(side.normalAt()), n)) > 0.02;
  });
  return { shape: out, note: tapered ? "Les côtés sous cette face ne sont pas droits : vérifiez l'épaisseur des parois (ou utilisez Coque)." : undefined };
}
