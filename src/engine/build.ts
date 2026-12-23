// Builds OpenCascade shapes from features (via Replicad). Runs in the worker and in Node tests.
import {
  Plane, draw, drawText, drawCircle, drawEllipse, drawPolysides, genericSweep, makeCylinder, makeBaseBox, makeHelix, makeSphere, measureVolume,
  type Drawing, type Edge, type Face, type Shape3D, type Sketch,
} from "replicad";
import type {
  BoolMode, EdgeRef, ExtrudeFeature, FilletFeature, ChamferFeature, HoleFeature, PlaneDef,
  FaceRef, TextFeature, PatternFeature, PrimitiveFeature, ShellFeature, ThreadFeature, RevolveFeature, SketchFeature, Vec3,
} from "../model/types";
import { THREAD_PROFILES, externalShift, internalShift, threadDepth, type ThreadProfile } from "../model/threads";
import { holeThreadInfo } from "../model/pairing";
import { isWatertightShape } from "./mesh";
import { decoOutline, isDeco, type DecoShape } from "../model/deco";
import { FONT_FAMILY, getFont, measureText } from "../text/font";
import { CAP, fitText, type Layout } from "../text/layout";
import { analyzeProfile, orderProfile, type Loop } from "../sketch/profile";
import { same } from "../sketch/geometry";

/** User-facing error: the message is shown as is (French). */
export class FeatureError extends Error {}

const v3 = (v: { x: number; y: number; z: number }): Vec3 => [v.x, v.y, v.z];
const norm3 = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function planeOf(p: PlaneDef): Plane {
  return new Plane(p.origin, norm3(p.xDir), norm3(p.normal));
}

/** Rotates a shape built along +Z (base at the origin) so that +Z points to `dir`, then moves it to `at`. */
function orient(shape: Shape3D, dir: Vec3, at: Vec3): Shape3D {
  const d = norm3(dir);
  let s = shape;
  const c = d[2];
  if (c < -0.999999) s = s.rotate(180, [0, 0, 0], [1, 0, 0]);
  else if (c < 0.999999) {
    const axis = cross3([0, 0, 1], d);
    s = s.rotate((Math.acos(c) * 180) / Math.PI, [0, 0, 0], axis);
  }
  return s.translate(at[0], at[1], at[2]);
}

/** Cone/frustum along +Z, base radius r1 at z=0, top radius r2 at z=h. */
function frustum(r1: number, r2: number, h: number): Shape3D {
  const pen = draw([0, 0]);
  if (r1 > 1e-9) pen.lineTo([r1, 0]); // r1 = 0: the apex is at the base
  if (r2 > 1e-9) pen.lineTo([r2, h]);
  pen.lineTo([0, h]);
  const profile = pen.close();
  const plane = new Plane([0, 0, 0], [1, 0, 0], [0, -1, 0]); // local x -> X, local y -> Z
  return profile.sketchOnPlane(plane).revolve([0, 0, 1], { origin: [0, 0, 0] }) as Shape3D;
}

function need(v: number | undefined, what: string): number {
  if (v === undefined || !Number.isFinite(v) || v <= 0) throw new FeatureError(`${what} doit être supérieur à zéro.`);
  return v;
}

// ---------------------------------------------------------------- threads ----

const TAN30 = Math.tan(Math.PI / 6);

/**
 * Helical solid along +Z (z = 0 … length): `profile` is the section in the (radius, z) half plane, taken at the start of the
 * helix. The sweep starts one pitch below 0 and ends one pitch above `length`, then is trimmed flat at both ends.
 */
function helicalSolid(profile: [number, number][], helixR: number, pitch: number, length: number): Shape3D {
  const helix = makeHelix(pitch, length + 2 * pitch, helixR, [0, 0, -pitch]);
  const pen = draw([profile[0][0], profile[0][1] - pitch]);
  for (let i = 1; i < profile.length; i++) pen.lineTo([profile[i][0], profile[i][1] - pitch]);
  const wire = (pen.close().sketchOnPlane("XZ") as Sketch).face().outerWire();
  let swept: Shape3D;
  try { swept = genericSweep(wire, helix, { frenet: true }); } finally { helix.delete(); }
  const rMax = Math.max(...profile.map((p) => p[0])) + 1;
  const box = makeCylinder(rMax, length, [0, 0, 0], [0, 0, 1]);
  try { return swept.intersect(box, { simplify: false }); } finally { swept.delete(); box.delete(); }
}

/** ISO 262/724 basic profile (60° thread): external thread minor radius = R − 0.61343·P. */
export const externalMinorRadius = (R: number, pitch: number) => R - 0.61343 * pitch;

/** Helical groove of an external thread along +Z (z = 0 … length), cut from a rod of outer radius R. */
/** Half width of the crest flat of an ISO-like external thread, in pitches (crest flat 0.2 P). A tapped hole's groove adds HOLE_PLAY to it. */
export const CREST_HALF = 0.1;
export const HOLE_PLAY = 0.0125;

export function buildThreadGroove(R: number, pitch: number, length: number, phase = 0, profile: ThreadProfile = "iso", shift = 0): Shape3D {
  const h = threadDepth(profile, pitch);
  // Clearance: the whole profile moves towards the axis by `shift`, so the root goes deeper and the groove gets wider by shift × tan(flank).
  const flank = shift * Math.tan(((profile === "iso" ? 30 : THREAD_PROFILES[profile].half) * Math.PI) / 180);
  const rMin = R - h - shift;
  if (rMin < 0.3) throw new FeatureError("Le pas est trop grand pour ce diamètre.");
  if (profile !== "iso") {
    // Wide profile: the groove is the gap between two teeth. Its half width at the crest line is (P − crest)/2 and it narrows
    // towards the root by the flank angle. It starts 0.1 P outside the rod, like the ISO groove.
    const shape = THREAD_PROFILES[profile];
    const t = Math.tan((shape.half * Math.PI) / 180);
    const e = 0.1 * pitch;
    const hwR = (pitch - shape.crest * pitch) / 2 + flank;
    const hwRoot = Math.min(Math.max(hwR - h * t, 0.03 * pitch), 0.45 * pitch);
    const hwOut = Math.min(hwR + e * t, 0.45 * pitch);
    const g = helicalSolid([[rMin, -hwRoot], [R + e, -hwOut], [R + e, hwOut], [rMin, hwRoot]], rMin, pitch, length);
    return phase ? g.rotate(phase, [0, 0, 0], [0, 0, 1]) : g;
  }
  // ISO-like profile: 30° flanks. The groove is about 0.8 P wide at the crest and narrow at the root. Two neighbouring turns
  // never come closer than 0.1 P: nearly touching helical faces make the boolean operations unreliable.
  const e = 0.1 * pitch; // the tool starts outside the rod, so no vertex lies on its surface
  const wRoot = Math.min(Math.max(0.4 * pitch - h * TAN30, 0.03 * pitch) + flank, 0.45 * pitch);
  const wOut = Math.min(wRoot + (h + e) * TAN30, 0.45 * pitch);
  const g = helicalSolid([[rMin, -wRoot], [R + e, -wOut], [R + e, wOut], [rMin, wRoot]], rMin, pitch, length);
  return phase ? g.rotate(phase, [0, 0, 0], [0, 0, 1]) : g;
}

/**
 * OpenCascade's booleans between a helical sweep and a cylinder sometimes return the part unchanged, depending on where the helix
 * starts relative to the cylinder's seam. Rotating the thread about its axis by a golden-angle step and trying again gets around it.
 */
export const THREAD_PHASES = Array.from({ length: 14 }, (_, i) => (i * 137.508) % 360);

/** Runs `boolean(tool)` for successive phases until the result is watertight and `plausible(volume removed)` holds. */
export function withThreadPhases(prev: Shape3D, make: (phase: number) => Shape3D, plausible: (removed: number) => boolean, mode: "cut" | "fuse" = "cut"): Shape3D {
  const v0 = measureVolume(prev);
  const t0 = Date.now();
  for (const phase of THREAD_PHASES) {
    if (Date.now() - t0 > 30000) break; // a failed attempt can take 10 s or more: give up rather than freeze the app
    const tool = make(phase);
    let out: Shape3D | null = null;
    try {
      out = mode === "cut" ? prev.cut(tool) : prev.fuse(tool);
      const delta = mode === "cut" ? v0 - measureVolume(out) : measureVolume(out) - v0;
      if (Number.isFinite(delta) && plausible(delta) && isWatertightShape(out)) return out;
    } catch { /* try the next phase */ } finally { tool.delete(); }
    out?.delete();
  }
  throw new FeatureError("Le filet n'a pas pu être calculé pour cette combinaison de diamètre, de pas et de longueur : raccourcissez la longueur filetée (moins de tours) ou changez légèrement le pas. Les petits diamètres (M3) et les pas fins sont les moins fiables.");
}

/** Cutting tool of a thread feature, placed in the model. */
export function buildThread(f: ThreadFeature, phase = 0): Shape3D {
  const R = need(f.r, "Le rayon"), pitch = need(f.pitch, "Le pas"), len = need(f.length, "La longueur filetée");
  const dir = norm3(f.dir);
  const margin = f.offset <= 1e-9 ? 1 : 0; // a thread that starts at the end of the rod begins 1 mm outside it
  const start: Vec3 = [f.point[0] + dir[0] * (f.offset - margin), f.point[1] + dir[1] * (f.offset - margin), f.point[2] + dir[2] * (f.offset - margin)];
  let g = buildThreadGroove(R, pitch, len + margin, phase, f.profile ?? "iso", externalShift(f.fit, pitch, 2 * R));
  if (f.left) g = g.mirror("XZ", [0, 0, 0]); // mirrored helix = left-handed thread
  return orient(g, dir, start);
}

/** Cuts the external thread of a thread feature into `prev`. */
export function cutThread(prev: Shape3D, f: ThreadFeature): Shape3D {
  const R = need(f.r, "Le rayon"), pitch = need(f.pitch, "Le pas"), len = need(f.length, "La longueur filetée");
  const shift = externalShift(f.fit, pitch, 2 * R);
  const band = Math.PI * (R * R - (R - threadDepth(f.profile, pitch) - shift) ** 2) * len;
  const cut = withThreadPhases(prev, (phase) => buildThread(f, phase), (removed) => removed > 0.08 * band && removed < band);
  if (shift < 0.0005) return cut;
  // Clearance: the crests of the threaded length come down by `shift` (a plain tube cut, so it stays reliable).
  const dir = norm3(f.dir);
  const before = f.offset <= 1e-9 ? 1 : 0;
  const after = f.offset + len >= f.rodLen - 1e-6 ? 1 : 0;
  const at = f.offset - before;
  const start: Vec3 = [f.point[0] + dir[0] * at, f.point[1] + dir[1] * at, f.point[2] + dir[2] * at];
  const L = len + before + after;
  const outer = makeCylinder(R + 1, L, [0, 0, 0], [0, 0, 1]);
  const inner = makeCylinder(R - shift, L, [0, 0, 0], [0, 0, 1]);
  const tube = outer.cut(inner);
  outer.delete(); inner.delete();
  const placed = orient(tube, dir, start);
  try {
    const out = cut.cut(placed);
    if (!isWatertightShape(out)) throw new FeatureError("Le jeu du filet n'a pas pu être appliqué à cette tige.");
    return out;
  } finally { placed.delete(); }
}

/** Threaded rod along +Z: core at the minor diameter plus the helical ridge. */
export function buildScrew(R: number, pitch: number, length: number): Shape3D {
  const h = R - externalMinorRadius(R, pitch);
  const r0 = R - h;
  const d = 0.6 * h; // the ridge sinks into the core: a shallow overlap makes the boolean fuse fail silently
  // Same ridge as the rod's thread (crest flat 0.2 P, 30° flanks): a screw, a rod and a tapped hole all mate without hidden slack.
  const hw = (depth: number) => Math.min(CREST_HALF * pitch + depth * TAN30, 0.4 * pitch); // half width at `depth` below the crest; turns stay 0.2 P apart
  const r1 = r0 + 0.25 * h; // the flank stops short of the core surface: a vertex lying exactly on it breaks the boolean
  const wb = hw(h - 0.25 * h);
  const core = makeCylinder(r0, length, [0, 0, 0], [0, 0, 1]);
  const band = Math.PI * (R * R - r0 * r0) * length;
  try {
    return withThreadPhases(core, (phase) => {
      const ridge = helicalSolid([[r0 - d, -wb], [r1, -wb], [R, -CREST_HALF * pitch], [R, CREST_HALF * pitch], [r1, wb], [r0 - d, wb]], r0 - d, pitch, length);
      return phase ? ridge.rotate(phase, [0, 0, 0], [0, 0, 1]) : ridge;
    }, (added) => added > 0.1 * band && added < band, "fuse");
  } finally { core.delete(); }
}

/** Thread groove of a tapped hole along +Z: cut it after the plain bore (radius r) to open the thread out to the nominal radius R. */
export function buildTapGroove(r: number, R: number, pitch: number, depth: number, phase = 0, profile: ThreadProfile = "iso"): Shape3D {
  const hd = R - r;
  if (hd <= 0.01) throw new FeatureError("Le diamètre du trou est trop proche du diamètre nominal pour tailler un filet.");
  if (profile !== "iso") {
    // The groove cut into the nut is the screw's tooth: crest flat at the nominal radius, widening towards the bore.
    const shape = THREAD_PROFILES[profile];
    const t = Math.tan((shape.half * Math.PI) / 180);
    const d = Math.max(0.75 * hd, 0.2 * pitch);
    const r1 = r + 0.25 * hd;
    const w0 = (shape.crest * pitch) / 2;
    const wb = Math.min(w0 + (R - r1) * t, 0.4 * pitch);
    const g = helicalSolid([[r - d, -wb], [r1, -wb], [R, -w0], [R, w0], [r1, wb], [r - d, wb]], r - d, pitch, depth);
    return phase ? g.rotate(phase, [0, 0, 0], [0, 0, 1]) : g;
  }
  const d = Math.max(0.75 * hd, 0.2 * pitch); // the groove reaches well inside the bore
  // The groove is the negative of the external ridge (crest flat 0.2 P) plus a hair of play (HOLE_PLAY): about 0.025 P of axial slack in all.
  const root = (CREST_HALF + HOLE_PLAY) * pitch;
  const w = (dep: number) => Math.min(root + dep * TAN30, 0.4 * pitch); // turns stay 0.2 P apart
  const r1 = r + 0.25 * hd; // no vertex exactly on the bore surface
  const wb = w(R - r1);
  const g = helicalSolid([[r - d, -wb], [r1, -wb], [R, -root], [R, root], [r1, wb], [r - d, wb]], r - d, pitch, depth);
  return phase ? g.rotate(phase, [0, 0, 0], [0, 0, 1]) : g;
}

/** Cuts the helical thread of a tapped hole (feature `f`) into `prev`, which already has the plain bore. */
export function cutHoleThread(prev: Shape3D, f: HoleFeature): Shape3D {
  const spec = holeThreadInfo(f);
  if (!spec) throw new FeatureError(f.thread?.size === "custom" ? "Réglez le pas du filet." : "Taille de vis inconnue pour le filetage.");
  const pitch = spec.pitch;
  const r = need(f.dia, "Le diamètre") / 2, R = spec.D / 2 + internalShift(f.thread?.fitPos, spec.pitch);
  const into = norm3([-f.normal[0], -f.normal[1], -f.normal[2]]);
  // A through hole is threaded over the whole part: the depth is how far the part extends from the hole's face along the hole's axis.
  let depth = f.depth ?? 0;
  if (f.depth === null) {
    const [lo, hi] = prev.boundingBox.bounds;
    let far = 0;
    for (const x of [lo[0], hi[0]]) for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]])
      far = Math.max(far, (x - f.point[0]) * into[0] + (y - f.point[1]) * into[1] + (z - f.point[2]) * into[2]);
    depth = far;
    if (depth < 0.5) throw new FeatureError("Le trou traversant n'a rien à tarauder.");
  }
  const out = [-into[0], -into[1], -into[2]];
  const margin = 1;
  const start: Vec3 = [f.point[0] + out[0] * margin, f.point[1] + out[1] * margin, f.point[2] + out[2] * margin];
  const band = Math.PI * (R * R - r * r) * depth;
  return withThreadPhases(prev, (phase) => orient(buildTapGroove(r, R, pitch, depth + margin + (f.depth === null ? 1 + 0.37 * Math.max(0, THREAD_PHASES.indexOf(phase)) : 0), phase, spec.profile), into, start), (removed) => removed > 0.08 * band && removed < band);
}

function buildDeco(shape: DecoShape, f: PrimitiveFeature): Shape3D {
  const h = need(f.p.h, "L'épaisseur");
  let outline;
  try { outline = decoOutline(shape, f.p.d ?? 0, f.p); } catch (e) { throw new FeatureError((e as Error).message); }
  const prism = (l: Loop, z: number, height: number) => (loopToDrawing(l).sketchOnPlane("XY", z) as Sketch).extrude(height) as Shape3D;
  let out: Shape3D | null = null;
  for (const l of outline.add) {
    const s = prism(l, 0, h);
    out = out ? out.fuse(s) : s;
  }
  for (const l of outline.cut) out = out!.cut(prism(l, -1, h + 2));
  return out!.translate(f.pos[0], f.pos[1], f.pos[2]);
}

export function buildPrimitive(f: PrimitiveFeature): Shape3D {
  if (isDeco(f.shape)) return buildDeco(f.shape, f);
  const [x, y, z] = f.pos;
  const dir: Vec3 = f.axis === "x" ? [1, 0, 0] : f.axis === "y" ? [0, 1, 0] : [0, 0, 1];
  switch (f.shape) {
    case "box":
      return makeBaseBox(need(f.p.w, "La largeur"), need(f.p.d, "La profondeur"), need(f.p.h, "La hauteur")).translate(x, y, z);
    case "cylinder":
      return makeCylinder(need(f.p.r, "Le rayon"), need(f.p.h, "La hauteur"), [x, y, z], dir);
    case "sphere":
      return makeSphere(need(f.p.r, "Le rayon")).translate(x, y, z);
    case "cone": {
      const r1 = f.p.r ?? 0;
      const r2 = f.p.r2 ?? 0;
      if (r1 < 0 || r2 < 0 || r1 + r2 <= 1e-9) throw new FeatureError("Un des deux rayons du cône doit être supérieur à zéro.");
      return orient(frustum(r1, r2, need(f.p.h, "La hauteur")), dir, [x, y, z]);
    }
    case "prism": {
      const n = Math.round(f.p.n ?? 6);
      if (n < 3 || n > 64) throw new FeatureError("Un prisme a entre 3 et 64 côtés.");
      const solid = drawPolysides(need(f.p.r, "Le rayon"), n).sketchOnPlane("XY").extrude(need(f.p.h, "La hauteur")) as Shape3D;
      return orient(solid, dir, [x, y, z]);
    }
    case "trapezoid": {
      const w = need(f.p.w, "La largeur du bas"), w2 = need(f.p.w2, "La largeur du haut"), d = need(f.p.d, "La longueur"), h = need(f.p.h, "La hauteur");
      const solid = draw([-w / 2, 0]).lineTo([w / 2, 0]).lineTo([w2 / 2, h]).lineTo([-w2 / 2, h]).close().sketchOnPlane("XZ").extrude(d) as Shape3D;
      return solid.translate(x, y + d / 2, z); // the XZ plane extrudes towards -Y: re-centre on Y
    }
    case "screw": {
      const R = need(f.p.r, "Le rayon"), pitch = need(f.p.pitch, "Le pas");
      if (pitch > R) throw new FeatureError("Le pas est trop grand pour ce diamètre.");
      const shift = externalShift(f.fit, pitch, 2 * R);
      if (R - shift - threadDepth("iso", pitch) < 0.3) throw new FeatureError("Le jeu du filet est trop grand pour ce diamètre.");
      return orient(buildScrew(R - shift, pitch, need(f.p.h, "La longueur")), dir, [x, y, z]);
    }
    default:
      throw new FeatureError("Forme inconnue.");
  }
}

// ---------------------------------------------------------------- sketch ----

function loopToDrawing(l: Loop): Drawing {
  if (l.kind === "circle") return drawCircle(l.r).translate(l.c[0], l.c[1]);
  if (l.kind === "ellipse") {
    const d = l.rx >= l.ry ? drawEllipse(l.rx, l.ry) : drawEllipse(l.ry, l.rx).rotate(90);
    return d.translate(l.c[0], l.c[1]);
  }
  const first = l.segs[0];
  const pen = draw(first.a);
  for (const s of l.segs) {
    if (s.t === "l") pen.lineTo(s.b);
    else pen.threePointsArcTo(s.b, s.m);
  }
  const last = l.segs[l.segs.length - 1];
  return same(last.b, first.a) ? pen.done() : pen.close();
}

/** Combines the sketch loops into one drawing: material, holes, islands. */
export function sketchToDrawing(sk: SketchFeature): Drawing {
  const { loops } = analyzeProfile(sk.entities);
  if (!loops.length) throw new FeatureError("L'esquisse n'a aucun contour fermé : fermez la forme pour pouvoir l'extruder.");
  const steps = orderProfile(loops);
  let acc: Drawing | null = null;
  for (const st of steps) {
    const d = loopToDrawing(st.loop);
    if (!acc) acc = d;
    else acc = st.op === "fuse" ? acc.fuse(d) : acc.cut(d);
  }
  return acc as Drawing;
}

export function buildExtrude(f: ExtrudeFeature, sk: SketchFeature, bigLen: number): Shape3D {
  const drawing = sketchToDrawing(sk);
  const n = norm3(sk.plane.normal);
  const plane = planeOf(sk.plane);
  const sketch = drawing.sketchOnPlane(plane);
  let dist = f.dist;
  let symmetric = f.symmetric;
  if (f.mode === "cut" && f.through) {
    dist = bigLen;
    symmetric = true;
  }
  if (!Number.isFinite(dist) || Math.abs(dist) < 1e-6) throw new FeatureError("La longueur d'extrusion doit être différente de zéro.");
  const absDist = Math.abs(dist);
  const solid = (sketch as unknown as { extrude(d: number): Shape3D }).extrude(absDist);
  // Convention: add -> along the plane normal; cut -> into the material (opposite the normal).
  let sign = f.mode === "cut" ? -1 : 1;
  if (f.flip) sign = -sign;
  if (dist < 0) sign = -sign;
  if (symmetric) return solid.translate(-n[0] * absDist / 2, -n[1] * absDist / 2, -n[2] * absDist / 2);
  if (sign < 0) return solid.translate(-n[0] * absDist, -n[1] * absDist, -n[2] * absDist);
  return solid;
}

export function buildRevolve(f: RevolveFeature, sk: SketchFeature): Shape3D {
  const drawing = sketchToDrawing(sk);
  const plane = planeOf(sk.plane);
  const sketch = drawing.sketchOnPlane(plane);
  const axisDir = f.axis === "x" ? v3(plane.xDir) : v3(plane.yDir);
  const angle = Math.max(1, Math.min(360, f.angle));
  return (sketch as unknown as { revolve(a: Vec3, o: { origin: Vec3; angle: number }): Shape3D }).revolve(axisDir, {
    origin: sk.plane.origin,
    angle,
  });
}

// ----------------------------------------------------------------- hole -----

export function buildHole(f: HoleFeature, bigLen: number): Shape3D {
  const dia = need(f.dia, "Le diamètre");
  const into = norm3([-f.normal[0], -f.normal[1], -f.normal[2]]);
  const out = [-into[0], -into[1], -into[2]];
  const margin = 1; // the tool starts 1 mm outside the face to avoid coplanar faces
  const start: Vec3 = [f.point[0] + out[0] * margin, f.point[1] + out[1] * margin, f.point[2] + out[2] * margin];
  const depth = f.depth === null ? bigLen : need(f.depth, "La profondeur");
  let tool: Shape3D = makeCylinder(dia / 2, depth + margin, start, into);
  if (f.type === "cbore") {
    const cd = Math.max(f.cbDia, dia + 0.1);
    const ch = need(f.cbDepth, "La profondeur du lamage");
    tool = tool.fuse(makeCylinder(cd / 2, ch + margin, start, into));
  } else if (f.type === "csink") {
    const cd = Math.max(f.cbDia, dia + 0.1);
    const t = (cd - dia) / 2; // 90 degrees included angle: depth = radius difference
    // Small end at depth t, wide end 1 mm above the surface: 45 degrees on each side (90 degrees included).
    const wide = orient(frustum(dia / 2, cd / 2 + margin, t + margin), [out[0], out[1], out[2]], [
      f.point[0] + into[0] * t, f.point[1] + into[1] * t, f.point[2] + into[2] * t,
    ]);
    tool = tool.fuse(wide);
  }
  return tool;
}

// ------------------------------------------------------- fillet / chamfer ---

/** Finds the edges of `shape` that match the stored geometric signatures. */
export function findEdges(shape: Shape3D, refs: EdgeRef[]): Edge[] {
  const all = shape.edges;
  const sig = all.map((e) => ({ e, mid: v3(e.pointAt(0.5)), len: e.length }));
  const found: Edge[] = [];
  for (const r of refs) {
    const tol = 1e-3 + 1e-4 * Math.max(1, r.len);
    let best: Edge | null = null;
    let bestD = Infinity;
    for (const s of sig) {
      if (Math.abs(s.len - r.len) > tol * 5) continue;
      const d = Math.hypot(s.mid[0] - r.mid[0], s.mid[1] - r.mid[1], s.mid[2] - r.mid[2]);
      if (d < tol * 5 && d < bestD) {
        bestD = d;
        best = s.e;
      }
    }
    if (!best) throw new FeatureError("Une arête choisie n'existe plus (la pièce a changé en amont). Refaites la sélection.");
    if (!found.includes(best)) found.push(best);
  }
  return found;
}

export function buildFillet(shape: Shape3D, f: FilletFeature): Shape3D {
  if (!f.edges.length) throw new FeatureError("Aucune arête sélectionnée.");
  const r = need(f.r, "Le rayon");
  const edges = findEdges(shape, f.edges);
  try {
    return shape.fillet(r, (e) => e.inList(edges));
  } catch {
    throw new FeatureError("Rayon trop grand pour ces arêtes : réduisez-le.");
  }
}

/** Face A of an edge: of the two adjacent faces, the one turned most towards +Z (then +X, then +Y); `swap` takes the other. */
function chamferFace(shape: Shape3D, edge: Edge, swap: boolean): Face {
  const adj = shape.faces.filter((fc) => fc.edges.some((e) => e.isSame(edge)));
  if (adj.length !== 2) throw new FeatureError("Un chanfrein à deux longueurs demande une arête entre deux faces.");
  const score = (fc: Face) => { const n = fc.normalAt(); return n.z + 1e-3 * n.x + 1e-6 * n.y; };
  const [a, b] = score(adj[0]) >= score(adj[1]) ? [adj[0], adj[1]] : [adj[1], adj[0]];
  return swap ? b : a;
}

export function buildChamfer(shape: Shape3D, f: ChamferFeature): Shape3D {
  if (!f.edges.length) throw new FeatureError("Aucune arête sélectionnée.");
  const d = need(f.d, "La distance");
  const edges = findEdges(shape, f.edges);
  try {
    if (f.d2 === undefined || Math.abs(f.d2 - d) < 1e-9) return shape.chamfer(d, (e) => e.inList(edges));
    const d2 = need(f.d2, "La seconde distance");
    // asymmetric: `d` on face A and `d2` on face B of each edge
    const faceA = new Map<Edge, Face>();
    for (const e of edges) faceA.set(e, chamferFace(shape, e, !!f.swap));
    return shape.chamfer((e: Edge) => {
      const hit = edges.find((x) => x.isSame(e));
      if (!hit) return null;
      const face = faceA.get(hit)!;
      return { distances: [d, d2] as [number, number], selectedFace: (ff) => ff.inList([face]) };
    });
  } catch (err) {
    if (err instanceof FeatureError) throw err;
    throw new FeatureError("Chanfrein trop grand pour ces arêtes : réduisez-le.");
  }
}

// ------------------------------------------------------------- booleans -----

export function combine(prev: Shape3D | null, tool: Shape3D, mode: BoolMode): Shape3D {
  if (!prev) {
    if (mode === "union") return tool;
    throw new FeatureError(mode === "cut" ? "Il n'y a encore rien à couper : créez d'abord un volume." : "Il n'y a encore aucun volume à intersecter.");
  }
  let out: Shape3D;
  if (mode === "union") out = prev.fuse(tool);
  else if (mode === "cut") out = prev.cut(tool);
  else out = prev.intersect(tool) as Shape3D;
  if (!(measureVolume(out) > 1e-9)) {
    throw new FeatureError(mode === "intersect" ? "Les deux volumes ne se recouvrent pas : l'intersection est vide." : "Le résultat est vide.");
  }
  return out;
}

// -------------------------------------------------------------- patterns ----

/** One transform per extra copy of a pattern (the original operation is already in the part). */
export function patternMoves(f: PatternFeature): ((tool: Shape3D) => Shape3D)[] {
  if (f.type === "mirror") {
    const n: Vec3 = f.mirrorAxis === "x" ? [1, 0, 0] : f.mirrorAxis === "y" ? [0, 1, 0] : [0, 0, 1];
    const origin: Vec3 = [n[0] * f.offset, n[1] * f.offset, n[2] * f.offset];
    return [(t) => t.mirror(n, origin)];
  }
  const count = Math.round(f.count);
  if (!Number.isFinite(count) || count < 2) throw new FeatureError("Il faut au moins 2 exemplaires (l'original compte).");
  if (count > 200) throw new FeatureError("Trop d'exemplaires (200 au maximum).");
  const moves: ((tool: Shape3D) => Shape3D)[] = [];
  if (f.type === "linear") {
    if (Math.hypot(...f.step) < 1e-6) throw new FeatureError("L'écart entre les exemplaires doit être supérieur à zéro.");
    for (let i = 1; i < count; i++) moves.push((t) => t.translate(f.step[0] * i, f.step[1] * i, f.step[2] * i));
  } else {
    if (Math.hypot(...f.axis) < 1e-9) throw new FeatureError("L'axe de la répétition est invalide.");
    const full = Math.abs(f.angle - 360) < 1e-9 || f.angle >= 360;
    const per = full ? 360 / count : f.angle / (count - 1);
    for (let i = 1; i < count; i++) moves.push((t) => t.rotate(per * i, f.center, f.axis));
  }
  return moves;
}

// ----------------------------------------------------------------- shell ----

/** Finds the planar faces matching stored (point, normal) references. */
export function findFaces(shape: Shape3D, refs: FaceRef[]): Face[] {
  const all = shape.faces;
  const sig = all.map((f) => ({ f, n: v3(f.normalAt()), c: v3(f.center) }));
  const found: Face[] = [];
  for (const r of refs) {
    const n = norm3(r.normal);
    let best: Face | null = null;
    let bestD = Infinity;
    for (const s of sig) {
      if (s.n[0] * n[0] + s.n[1] * n[1] + s.n[2] * n[2] < 0.999) continue;
      const off = Math.abs((s.c[0] - r.point[0]) * n[0] + (s.c[1] - r.point[1]) * n[1] + (s.c[2] - r.point[2]) * n[2]);
      if (off > 1e-2) continue;
      const d = Math.hypot(s.c[0] - r.point[0], s.c[1] - r.point[1], s.c[2] - r.point[2]);
      if (d < bestD) { bestD = d; best = s.f; }
    }
    if (!best) throw new FeatureError("Une face à ouvrir n'existe plus (la pièce a changé en amont). Refaites la sélection.");
    if (!found.includes(best)) found.push(best);
  }
  return found;
}

export function buildShell(shape: Shape3D, f: ShellFeature): Shape3D {
  if (!f.faces.length) throw new FeatureError("Choisissez au moins une face à ouvrir.");
  const t = need(f.t, "L'épaisseur");
  const faces = findFaces(shape, f.faces);
  // necessary condition per axis: walls on both sides need dim > 2t, a side left open only needs dim > t
  const bb = shape.boundingBox.bounds;
  for (let k = 0; k < 3; k++) {
    const open = f.faces.some((r) => Math.abs(norm3(r.normal)[k]) > 0.99);
    const dim = bb[1][k] - bb[0][k];
    if (dim <= (open ? 1 : 2) * t + 1e-9) throw new FeatureError("Épaisseur trop grande pour cette pièce : réduisez-la.");
  }
  try {
    return shape.shell(t, (fc) => fc.inList(faces));
  } catch {
    throw new FeatureError("Épaisseur trop grande pour cette pièce : réduisez-la.");
  }
}

/** Region of a text feature after its rotation: the axes and the size actually used. */
export function textFrame(f: TextFeature) {
  const r = f.region;
  const a = (f.rot * Math.PI) / 180;
  const c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  const u: Vec3 = [c * r.u[0] + s * r.v[0], c * r.u[1] + s * r.v[1], c * r.u[2] + s * r.v[2]];
  const v: Vec3 = [-s * r.u[0] + c * r.v[0], -s * r.u[1] + c * r.v[1], -s * r.u[2] + c * r.v[2]];
  const swap = f.rot === 90 || f.rot === 270;
  const w = swap ? r.h : r.w, h = swap ? r.w : r.h;
  const m = Math.max(0, f.margin);
  return { u, v, n: r.n, w, h, usableW: w - 2 * m, usableH: h - 2 * m, m };
}

export function layoutOfText(f: TextFeature): Layout {
  const fr = textFrame(f);
  if (!(fr.usableW > 0.5 && fr.usableH > 0.5)) throw new FeatureError("La zone du texte est trop petite : réduisez la marge.");
  const opt = { lineSpacing: Math.max(0.8, f.lineSpacing), letterSpacing: f.letterSpacing };
  return fitText(f.text, fr.usableW, fr.usableH, measureText, opt, f.auto ? undefined : need(f.size, "La taille du texte"));
}

/** Writes a text on a flat face: letters are extruded along the face normal and fused (raised) or cut (engraved). */
export function buildText(prev: Shape3D | null, f: TextFeature): { shape: Shape3D; note: string } {
  const font = getFont();
  if (!font) throw new FeatureError("La police du texte n'est pas encore chargée : réessayez dans un instant.");
  if (!prev) throw new FeatureError("Il faut un volume pour y écrire un texte.");
  if (!f.text.trim()) throw new FeatureError("Saisissez un texte.");
  const depth = need(f.depth, "La hauteur du texte");
  if (depth <= 0) throw new FeatureError("La hauteur du texte doit être positive.");
  const fr = textFrame(f);
  const lay = layoutOfText(f);
  if (!lay.fits) throw new FeatureError("Le texte ne tient pas dans la zone, même à la plus petite taille : agrandissez la zone, réduisez la marge ou raccourcissez le texte.");
  const left = -fr.usableW / 2;
  const top = f.valign === "top" ? fr.usableH / 2 : f.valign === "bottom" ? -fr.usableH / 2 + lay.blockH : lay.blockH / 2;
  let ink: Drawing | null = null;
  // replicad's drawText negates startX (the path is mirrored), hence the minus signs below
  const add = (d: Drawing) => { ink = ink ? ink.fuse(d) : d; };
  lay.lines.forEach((line, i) => {
    if (!line.trim()) return;
    const y = top - CAP * lay.size - i * lay.lineH;
    const w = lay.widths[i];
    const x0 = f.align === "left" ? left : f.align === "right" ? left + fr.usableW - w : -w / 2;
    if (f.letterSpacing === 0) {
      add(drawText(line, { fontSize: lay.size, startX: -x0, startY: y, fontFamily: FONT_FAMILY }));
      return;
    }
    const chars = [...line];
    chars.forEach((ch, k) => {
      if (!ch.trim()) return;
      const x = x0 + measureText(chars.slice(0, k).join(""), lay.size) + k * f.letterSpacing * lay.size;
      add(drawText(ch, { fontSize: lay.size, startX: -x, startY: y, fontFamily: FONT_FAMILY }));
    });
  });
  if (!ink) throw new FeatureError("Ce texte ne contient aucun caractère visible.");
  const eps = 0.05;
  const base: Vec3 = f.mode === "raised"
    ? [f.region.o[0] - fr.n[0] * eps, f.region.o[1] - fr.n[1] * eps, f.region.o[2] - fr.n[2] * eps]
    : [f.region.o[0] - fr.n[0] * depth, f.region.o[1] - fr.n[1] * depth, f.region.o[2] - fr.n[2] * depth];
  const sk = (ink as Drawing).sketchOnPlane(new Plane(base, fr.u, fr.n)) as unknown as { extrude(h: number): Shape3D };
  const tool = sk.extrude(depth + eps);
  const shape = combine(prev, tool, f.mode === "raised" ? "union" : "cut");
  const nl = lay.lines.length;
  return { shape, note: `Taille ${Math.round(lay.size * 100) / 100} mm · ${nl} ligne${nl > 1 ? "s" : ""}` };
}
