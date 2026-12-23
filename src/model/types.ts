// Core data model. The project is a LIST OF OPERATIONS (features), not a mesh:
// the solid is recomputed by replaying them. Units: millimetres, degrees for angles. Z is up.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** A plane frozen as geometry (origin, x axis, normal): never a reference to a face index. */
export interface PlaneDef {
  origin: Vec3;
  xDir: Vec3;
  normal: Vec3;
}

// ---------------------------------------------------------------- sketch ----

export type SketchEntity = SketchShape & {
  /** Helper geometry: drawn dashed, snappable, but never part of the profile that gets extruded. */
  construction?: boolean;
  /** Fixing helper ("aide fixation"): like a helper it is never extruded, and it marks where a link to another project goes. */
  anchor?: boolean;
};

type SketchShape =
  /** Polyline (closed or open). radii[i] = 2D fillet radius at vertex i (0 = sharp corner). */
  | { id: string; type: "poly"; pts: Vec2[]; closed: boolean; radii: number[] }
  /** Axis-aligned rectangle given by two opposite corners; r = fillet radius of the 4 corners. */
  | { id: string; type: "rect"; p1: Vec2; p2: Vec2; r: number }
  | { id: string; type: "circle"; c: Vec2; r: number }
  /** Axis-aligned ellipse. */
  | { id: string; type: "ellipse"; c: Vec2; rx: number; ry: number }
  /** Circular arc through three points: start, a point on the arc, end. */
  | { id: string; type: "arc"; p1: Vec2; pm: Vec2; p2: Vec2 }
  /** Regular polygon: c = centre, r = circumradius, n sides, rot = angle (rad) of the first vertex. */
  | { id: string; type: "polygon"; c: Vec2; r: number; n: number; rot: number };

/** Points to a part of an entity: a polyline segment (i → i+1) or vertex i, a circle (i = -1: its centre). */
export interface ConstraintRef {
  e: string;
  i: number;
}

export type Constraint = { id: string } & (
  /** Segment is horizontal / vertical in the sketch plane. */
  | { type: "horizontal" | "vertical"; a: ConstraintRef }
  /** Two segments: parallel, perpendicular, or the same length. */
  | { type: "parallel" | "perpendicular" | "equal"; a: ConstraintRef; b: ConstraintRef }
  /** Two points (polyline vertices or circle centres) at the same place. */
  | { type: "coincident"; a: ConstraintRef; b: ConstraintRef }
  /** Two circles with the same radius. */
  | { type: "equalRadius"; a: ConstraintRef; b: ConstraintRef }
  /** A segment (a) tangent to a circle (b). */
  | { type: "tangent"; a: ConstraintRef; b: ConstraintRef }
);

export type SketchEntityType = SketchEntity["type"];

// -------------------------------------------------------------- features ----

export type BoolMode = "union" | "cut" | "intersect";
export type PrimitiveShape = "box" | "cylinder" | "sphere" | "cone" | "prism" | "trapezoid" | "screw"
  /** Christmas decorations (see deco.ts): d = size, h = thickness, n = star points, w = width. */
  | "star" | "moon" | "heart" | "tree" | "snowflake" | "bauble" | "bell" | "cane";
export type Axis = "x" | "y" | "z";

/** Geometric signature of an edge (stable across edits, unlike an index). */
export interface EdgeRef {
  mid: Vec3;
  len: number;
}

interface FeatureBase {
  id: string;
  /** Optional user label. */
  name?: string;
  /** Parameters driven by an expression over the named variables (key as in doc.ts PARAMS). The numeric value stored in the feature is the last evaluation. */
  bind?: Record<string, string>;
  /** Disabled in the tree: skipped by the engine but kept in the project. */
  suppressed?: boolean;
}

export interface PrimitiveFeature extends FeatureBase {
  kind: "primitive";
  shape: PrimitiveShape;
  /** box: w (X), d (Y), h (Z) · cylinder: r, h · sphere: r · cone: r (base), r2 (top), h ·
   *  prism: regular polygon of n sides and circumradius r, height h (hexagon n = 6) ·
   *  trapezoid: section w (bottom) × w2 (top) × h (Z), extruded over d (Y) ·
   *  screw: threaded rod, r = major radius, h = length, pitch = thread pitch. */
  p: { w?: number; w2?: number; d?: number; h?: number; r?: number; r2?: number; n?: number; pitch?: number };
  /** Box/cylinder/cone: centre of the base. Sphere: centre. */
  pos: Vec3;
  /** Axis of cylinders and cones. */
  axis: Axis;
  mode: BoolMode;
  /** Threaded rod (screw): ISO 965 position and extra diametral clearance, as for ThreadFeature. */
  fit?: { pos: string; extra: number; /** Extra clearance as a percentage of the nominal diameter. */ pct?: number };
}

export interface SketchFeature extends FeatureBase {
  kind: "sketch";
  plane: PlaneDef;
  entities: SketchEntity[];
  /** Geometric constraints, enforced by the sketch solver whenever the sketch is edited. */
  constraints?: Constraint[];
}

export interface ExtrudeFeature extends FeatureBase {
  kind: "extrude";
  sketch: string;
  dist: number;
  /** Extrude half the distance on each side of the sketch plane. */
  symmetric: boolean;
  /** Reverse the direction (default: along the plane normal for add, opposite for cut). */
  flip: boolean;
  /** Cut only: go through everything. */
  through: boolean;
  mode: BoolMode;
}

export interface RevolveFeature extends FeatureBase {
  kind: "revolve";
  sketch: string;
  angle: number;
  /** Local sketch axis (through the sketch origin) around which the profile turns. */
  axis: "x" | "y";
  mode: BoolMode;
}

export type HoleType = "simple" | "cbore" | "csink";

export interface HoleFeature extends FeatureBase {
  kind: "hole";
  /** Point on the face where the hole starts, and the outward normal of the face. */
  point: Vec3;
  normal: Vec3;
  dia: number;
  /** null = through all. */
  depth: number | null;
  type: HoleType;
  /** The bore already exists (e.g. a circle cut out of the part): only the helical thread is cut, nothing is drilled. `dia` and `depth` then describe that existing bore. */
  existing?: boolean;
  /** Counterbore diameter / depth, or countersink diameter (90° included angle). */
  cbDia: number;
  cbDepth: number;
  /** Set when the diameter came from a metric screw preset (label only: the diameter itself is stored in `dia`). */
  thread?: { size: string; kind: "pass" | "tap"; /** Real helical thread cut in the hole (needs a depth). */ helical?: boolean; /** "custom": any hole diameter, the thread adapts to it (inner diameter = `dia`). */ pitch?: number; profile?: "iso" | "trap" | "acme" | "square"; /** ISO 965 position of the internal thread (G = positive allowance, H = none). */ fitPos?: string };
}

export interface FilletFeature extends FeatureBase {
  kind: "fillet";
  edges: EdgeRef[];
  r: number;
}

export interface ChamferFeature extends FeatureBase {
  kind: "chamfer";
  edges: EdgeRef[];
  /** Length on face A (symmetric 45° chamfer when `d2` is absent). */
  d: number;
  /** Length on face B: with `d2` the chamfer is asymmetric, its angle follows atan(d2 / d). */
  d2?: number;
  /** Face A of an edge is the adjacent face turned most towards +Z (then +X, then +Y); `swap` takes the other one. */
  swap?: boolean;
}

/** A planar face identified by geometry (a point on it and its outward normal), never by index. */
export interface FaceRef {
  point: Vec3;
  normal: Vec3;
}

/** Hollows the part inwards, leaving the walls `t` thick and the listed faces open. */
export interface ShellFeature extends FeatureBase {
  kind: "shell";
  faces: FaceRef[];
  t: number;
}

/** Flat rectangle of a face, in the face's own (u, v) axes: where a text may be written. */
export interface TextRegion {
  /** Centre of the rectangle. */
  o: Vec3;
  /** Unit axes along the text direction and its "up"; n = u × v is the face's outward normal. */
  u: Vec3;
  v: Vec3;
  n: Vec3;
  /** Size along u and along v. */
  w: number;
  h: number;
}

/** Text written on a flat face, raised (added) or engraved (cut). Size and line breaks fit the region by themselves. */
export interface TextFeature extends FeatureBase {
  kind: "text";
  text: string;
  mode: "raised" | "engraved";
  region: TextRegion;
  /** Height of the letters above the face (raised) or depth cut into it (engraved). */
  depth: number;
  /** Free border kept around the text inside the region. */
  margin: number;
  /** Rotation of the text in the face, a multiple of 90°. */
  rot: 0 | 90 | 180 | 270;
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  /** Line height as a multiple of the font size. */
  lineSpacing: number;
  /** Extra space between letters as a multiple of the font size. */
  letterSpacing: number;
  /** Automatic size (largest that fits) or a fixed size in mm. */
  auto: boolean;
  size: number;
}

/** A face the texture is applied to, found again on the final part by its type and a point on its surface. */
export interface TexFaceRef {
  point: Vec3;
  /** "PLANE", "CYLINDRE", "SPHERE"... as reported by OpenCascade. */
  type: string;
}

/**
 * Surface finish (relief texture) on chosen faces. It changes the mesh, not the solid: it is applied
 * after all other operations, so fillets, holes and threads must come first.
 */
export interface TextureFeature extends FeatureBase {
  kind: "texture";
  faces: TexFaceRef[];
  /** Id of the texture in the library. */
  tex: string;
  /** Size of one pattern (mm). */
  pitch: number;
  /** Height of the relief (mm). */
  depth: number;
  /** Relief: the pattern stands out of the face. Hollow: it is cut into it. */
  mode: "relief" | "hollow";
  /** Rotation of the pattern on flat faces (degrees). */
  rot: number;
}

/** Repeats or mirrors another operation (a hole, a shape, an extrusion or a revolution) with the same Add/Remove mode. */
export interface PatternFeature extends FeatureBase {
  kind: "pattern";
  /** Id of the operation being repeated. */
  source: string;
  type: "linear" | "circular" | "mirror";
  /** linear / circular: total number of copies, the original included. */
  count: number;
  /** linear: offset between two copies (mm). */
  step: Vec3;
  /** circular: axis through `center` along `axis`; `angle` = total sweep in degrees (360 = full turn, copies evenly spaced). */
  center: Vec3;
  axis: Vec3;
  angle: number;
  /** mirror: plane perpendicular to `mirrorAxis` at `offset` mm from the origin along it. */
  mirrorAxis: Axis;
  offset: number;
}

/** External thread cut into a round rod (ISO 60° profile, helical groove). */
export interface ThreadFeature extends FeatureBase {
  kind: "thread";
  /** Point of the rod's axis at the end the thread starts from, and the unit axis direction pointing into the rod. */
  point: Vec3;
  dir: Vec3;
  /** Nominal (outer) radius of the rod. */
  r: number;
  pitch: number;
  /** Threaded length along the axis, and its distance from the starting end. */
  length: number;
  offset: number;
  /** Full length of the rod (to restart the thread from its other end). */
  rodLen: number;
  left?: boolean;
  /** Flank shape; undefined = ISO 60°. */
  profile?: "iso" | "trap" | "acme" | "square";
  /** Id of the tapped hole this thread was adapted to. */
  pair?: string;
  /** Set when that hole lives in another project: a copy of what was read there (the projects are not linked afterwards). */
  pairFrom?: { project: string; name: string; hole: string; label: string };
  /** ISO 965 tolerance position of the external thread (h = no allowance) and the extra diametral clearance typed by the user. */
  fit?: { pos: string; extra: number; /** Extra clearance as a percentage of the nominal diameter. */ pct?: number };
}

/** A closed mesh read from an STL file, turned into a solid: a part that the other operations can modify. */
export interface MeshFeature extends FeatureBase {
  kind: "mesh";
  /** Original file name (label only). */
  file: string;
  /** Welded vertices and triangles, centred on the middle of their box (see meshdata.ts). */
  data: string;
  /** Where the middle of the bottom of the part sits. */
  pos: Vec3;
  /** Rotations in degrees about X, then Y, then Z. */
  rot: Vec3;
  /** 1 = the file is in millimetres. */
  scale: number;
  mode: BoolMode;
}

/** The outline of a flat face moved inwards by the wall thickness and cut into the part. */
export interface PocketFeature extends FeatureBase {
  kind: "pocket";
  face: FaceRef;
  /** Wall thickness kept all around. */
  t: number;
  /** Thickness kept at the bottom, unless the cut goes right through. */
  bottom: number;
  through: boolean;
}

export type Feature =
  | PocketFeature
  | MeshFeature
  | ThreadFeature
  | PrimitiveFeature
  | SketchFeature
  | ExtrudeFeature
  | RevolveFeature
  | HoleFeature
  | FilletFeature
  | ChamferFeature
  | PatternFeature
  | ShellFeature
  | TextFeature
  | TextureFeature;

export type FeatureKind = Feature["kind"];

// -------------------------------------------------------------- document ----

export interface DocSettings {
  printerId: string;
  filamentId: string;
  /** Density of the printed material in g/cm³, typed by the user (no default is invented). */
  density?: number;
}

export interface DocumentModel {
  /** Format version, for future migrations. */
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: DocSettings;
  features: Feature[];
  /** Named variables, evaluated in order (a variable may use the ones above it). */
  variables?: Variable[];
}

export interface Variable {
  name: string;
  /** Number or expression, e.g. "largeur*2+3". */
  expr: string;
}

// ------------------------------------------------------- engine results -----

export interface FeatureStatus {
  ok: boolean;
  message?: string;
  /** Information about a successful operation (e.g. the size a text was fitted to). */
  note?: string;
}

export interface FaceInfo {
  /** "PLANE", "CYLINDRE", ... as reported by OpenCascade. */
  type: string;
  /** Outward unit normal for planar faces. */
  normal?: Vec3;
  /** Triangle range in the index buffer. */
  triStart: number;
  triCount: number;
  /** Indices of the boundary edges. */
  edges: number[];
}

export interface EdgeInfo {
  type: string;
  length: number;
  mid: Vec3;
  /** Start / end points and unit tangents at both ends (for tangent-chain selection). */
  a: Vec3;
  b: Vec3;
  ta: Vec3;
  tb: Vec3;
  /** Range in the edge line buffer (segments, 2 vertices each). */
  segStart: number;
  segCount: number;
}

export interface MeshResult {
  vertices: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Flat xyz pairs: every 2 vertices = one segment. */
  edgeLines: Float32Array;
  faces: FaceInfo[];
  edges: EdgeInfo[];
  bbox: { min: Vec3; max: Vec3 } | null;
  volume: number;
  area: number;
  watertight: boolean;
  openEdges: number;
  nonManifoldEdges: number;
  triangles: number;
}

export interface ComputeResult {
  statuses: Record<string, FeatureStatus>;
  /** null when the document produces no solid yet. */
  mesh: MeshResult | null;
  ms: number;
  /** Number of features that had to be recomputed (the rest came from the cache). */
  recomputed: number;
}
