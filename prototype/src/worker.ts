/// <reference lib="webworker" />
// CAD engine worker: OpenCascade (WASM) through Replicad. All heavy geometry runs here,
// so the UI thread (rendering, touch) never blocks.
import opencascade from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import {
  setOC,
  draw,
  drawCircle,
  makeCylinder,
  makeSphere,
  type Shape3D,
} from "replicad";
import type { FromWorker, MeshData, StepResult, ToWorker } from "./protocol";

const post = (m: FromWorker, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(m, transfer);

const now = () => performance.now();

/** OpenCascade throws opaque WebAssembly.Exception objects: try to read a message from them. */
let OCRef: any = null;
function describe(e: unknown): string {
  if (typeof WebAssembly !== "undefined" && e instanceof (WebAssembly as any).Exception) {
    try {
      const fn = OCRef?.getExceptionMessage;
      if (fn) return `OpenCascade: ${fn(e).filter(Boolean).join(" - ")}`;
    } catch { /* ignore */ }
    return "Exception OpenCascade (opération géométrique refusée)";
  }
  return String((e as Error)?.stack ?? e);
}

// ---------------------------------------------------------------- model -----

const BASE_W = 80;
const BASE_H = 50;
const BASE_T = 20;
const BOSS_H = 12;

/** Step 1: 2D sketch with rounded corners, extruded to a plate. */
function makePlate(): Shape3D {
  return draw()
    .hLine(BASE_W)
    .vLine(BASE_H)
    .hLine(-BASE_W)
    .close()
    .translate(-BASE_W / 2, -BASE_H / 2)
    .fillet(6) // 2D fillet on every sketch corner
    .sketchOnPlane("XY")
    .extrude(BASE_T) as Shape3D;
}

/** Step 2: four through holes + one counterbore, by boolean subtraction. */
function drillHoles(plate: Shape3D): Shape3D {
  let s = plate;
  const pts: [number, number][] = [
    [-30, -17],
    [30, -17],
    [-30, 17],
    [30, 17],
  ];
  for (const [x, y] of pts) {
    const hole = makeCylinder(3, BASE_T + 2, [x, y, -1], [0, 0, 1]);
    const next = s.cut(hole);
    if (s !== plate) s.delete();
    hole.delete();
    s = next;
  }
  const cb = makeCylinder(6, 4, [-30, -17, BASE_T - 3], [0, 0, 1]);
  const next = s.cut(cb);
  s.delete();
  cb.delete();
  return next;
}

/** Step 3: union with a cylindrical boss, then a central bore. */
function addBoss(plate: Shape3D): Shape3D {
  const boss = makeCylinder(15, BOSS_H, [0, 0, BASE_T], [0, 0, 1]);
  const fused = plate.fuse(boss);
  boss.delete();
  const bore = makeCylinder(7, BASE_T + BOSS_H + 2, [0, 0, -1], [0, 0, 1]);
  const out = fused.cut(bore);
  fused.delete();
  bore.delete();
  return out;
}

/** Step 4: revolution of a 2D profile (pulley-like part). */
function makeRevolved(): Shape3D {
  return draw([0, 0])
    .lineTo([20, 0])
    .lineTo([20, 8])
    .lineTo([12, 12])
    .lineTo([12, 40])
    .lineTo([0, 40])
    .close()
    .sketchOnPlane("XZ")
    .revolve([0, 0, 1]) as Shape3D;
}

/** Top edge of the boss, the one the live slider fillets. */
function filletBossTop(pre: Shape3D, r: number): Shape3D {
  return pre.fillet(r, (e) => e.inPlane("XY", BASE_T + BOSS_H));
}

// ----------------------------------------------------------------- mesh -----

function meshOf(shape: Shape3D, tolerance: number): MeshData {
  const m = shape.mesh({ tolerance, angularTolerance: 0.3 });
  const e = shape.meshEdges({ tolerance, angularTolerance: 0.3 });
  const vertices = Float32Array.from(m.vertices);
  const normals = Float32Array.from(m.normals);
  const triangles = Uint32Array.from(m.triangles);
  const integrity = checkWatertight(vertices, triangles);
  return {
    vertices,
    normals,
    triangles,
    edgeLines: Float32Array.from(e.lines),
    ...integrity,
  };
}

/**
 * Welds coincident vertices (1e-4 mm grid), then counts, for each undirected edge, the
 * number of triangles using it. Watertight <=> every edge is used exactly twice.
 */
function checkWatertight(v: Float32Array, t: Uint32Array) {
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
    add(a, b);
    add(b, c);
    add(c, a);
  }
  let open = 0, nonManifold = 0;
  for (const c of edges.values()) {
    if (c === 1) open++;
    else if (c > 2) nonManifold++;
  }
  return { watertight: open === 0 && nonManifold === 0, openEdges: open, nonManifoldEdges: nonManifold };
}

// ---------------------------------------------------------------- state -----

let pre: Shape3D | null = null; // plate + holes + boss, before the live fillet
let current: Shape3D | null = null; // last result of the live fillet

function buildPre(): Shape3D {
  const plate = makePlate();
  const drilled = drillHoles(plate);
  plate.delete();
  const withBoss = addBoss(drilled);
  drilled.delete();
  return withBoss;
}

function rebuild(radius: number, tolerance: number) {
  const t0 = now();
  if (!pre) pre = buildPre();
  const next = filletBossTop(pre, radius);
  const t1 = now();
  const mesh = meshOf(next, tolerance);
  const t2 = now();
  // OpenCascade can return a broken solid WITHOUT throwing (seen with a fillet wider than
  // the face). A non-watertight result is therefore rejected like an error, and the last
  // valid shape is kept.
  if (!mesh.watertight) {
    next.delete();
    throw new Error(`Résultat invalide (${mesh.openEdges} arêtes ouvertes)`);
  }
  current?.delete();
  current = next;
  return { mesh, ms: t2 - t0, meshMs: t2 - t1 };
}

// ---------------------------------------------------------------- bench -----

function timed<T>(name: string, fn: () => T, info?: (r: T) => string): T | undefined {
  const t0 = now();
  let step: StepResult;
  let result: T | undefined;
  try {
    result = fn();
    step = { name, ms: now() - t0, ok: true, info: info ? info(result) : undefined };
  } catch (e) {
    step = { name, ms: now() - t0, ok: false, info: describe(e) };
  }
  post({ type: "step", step });
  return result;
}

function runBench(sliderRuns: number) {
  // Fresh start so that timings do not depend on earlier slider use.
  pre?.delete();
  current?.delete();
  pre = null;
  current = null;

  const plate = timed("Esquisse + congé 2D + extrusion", makePlate);
  const drilled = plate && timed("4 perçages + lamage (5 soustractions)", () => drillHoles(plate));
  const body = drilled && timed("Union bossage + alésage", () => addBoss(drilled));
  const rev = timed("Révolution d'un profil 2D", makeRevolved);
  if (body && rev) {
    timed("Intersection (révolution ∩ sphère)", () => {
      const ball = makeSphere(30);
      const r = rev.intersect(ball);
      ball.delete();
      r.delete();
      return r;
    });
  }
  const filleted =
    body &&
    timed("Congé 3D (arête du bossage)", () => filletBossTop(body, 3));
  const chamf =
    filleted &&
    timed("Chanfrein 3D (arêtes du dessous)", () => filleted.chamfer(1.5, (e) => e.inPlane("XY", 0)));
  const target = chamf ?? filleted ?? body;
  if (target) {
    const display = timed("Maillage d'affichage (tol. 0,1 mm)", () => meshOf(target, 0.1), (m) => `${m.triangles.length / 3} triangles`);
    timed("Vérification étanchéité", () => display && display.watertight, (ok) => (ok ? "étanche" : "NON étanche"));
    timed("Maillage fin + STL binaire (tol. 0,02 mm)", () => target.blobSTL({ tolerance: 0.02, angularTolerance: 0.1, binary: true }).size, (n) => `${(n / 1024).toFixed(0)} Ko`);
  }

  // Heavier part: a plate with a 6 x 6 grid of holes (36 successive booleans) then fillets.
  timed("Plaque lourde : grille 6×6 de trous (36 soustractions)", () => {
    let s: Shape3D = draw()
      .hLine(120).vLine(120).hLine(-120).close()
      .sketchOnPlane("XY").extrude(8) as Shape3D;
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        const c = makeCylinder(4, 10, [10 + i * 20, 10 + j * 20, -1], [0, 0, 1]);
        const n = s.cut(c);
        s.delete();
        c.delete();
        s = n;
      }
    }
    heavy?.delete();
    heavy = s;
    return s;
  });
  if (heavy) {
    const h = heavy;
    timed("Plaque lourde : congé sur 36 arêtes", () => {
      const f = h.fillet(1, (e) => e.inPlane("XY", 8));
      f.delete();
      return f;
    });
  }
  heavy?.delete();
  heavy = null;
  plate?.delete();
  drilled?.delete();
  body?.delete();
  rev?.delete();
  filleted?.delete();
  chamf?.delete();

  // Live-slider simulation: successive rebuilds with a different radius each time.
  const sliderMs: number[] = [];
  for (let i = 0; i < sliderRuns; i++) {
    const r = 0.5 + ((i * 3) % 7) * 0.5; // 0.5 .. 3.5 mm (all valid), no consecutive repeats
    const out = rebuild(r, 0.1);
    sliderMs.push(out.ms);
  }
  post({ type: "benchDone", sliderMs });
}
let heavy: Shape3D | null = null;

// -------------------------------------------------------------- dispatch -----

self.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    if (msg.type === "init") {
      const t0 = now();
      const OC = await opencascade({ locateFile: () => wasmUrl });
      OCRef = OC;
      setOC(OC);
      post({ type: "ready", ms: now() - t0 });
    } else if (msg.type === "bench") {
      runBench(msg.sliderRuns);
    } else if (msg.type === "rebuild") {
      let out: ReturnType<typeof rebuild>;
      try {
        out = rebuild(msg.radius, msg.tolerance);
      } catch (e) {
        // A refused operation (e.g. fillet radius larger than the face allows) must never
        // break the session: report it and keep the last valid shape.
        post({ type: "rebuildFailed", id: msg.id, radius: msg.radius, message: describe(e) });
        return;
      }
      const m = out.mesh;
      post(
        { type: "mesh", id: msg.id, ms: out.ms, meshMs: out.meshMs, mesh: m, triangles: m.triangles.length / 3 },
        [m.vertices.buffer, m.normals.buffer, m.triangles.buffer, m.edgeLines.buffer],
      );
    } else if (msg.type === "stl") {
      const t0 = now();
      if (!current) {
        if (!pre) pre = buildPre();
        current = filletBossTop(pre, 3);
      }
      const blob = current.blobSTL({ tolerance: msg.tolerance, angularTolerance: 0.1, binary: true });
      const bytes = await blob.arrayBuffer();
      post({ type: "stl", ms: now() - t0, bytes }, [bytes]);
    }
  } catch (e) {
    post({ type: "error", message: describe(e) });
  }
};
