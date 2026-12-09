import { beforeAll, describe, expect, it } from "vitest";
import { Engine } from "../src/engine/engine";
import { meshSignedVolume } from "../src/engine/mesh";
import {
  OPT, XY, XZ, box, chamfer, circle, cone, cyl, extrude, fillet, hole, initOC, near, rect, ref, revolve, run, sketch, sphere,
} from "./helpers";
import type { Feature, SketchEntity } from "../src/model/types";

beforeAll(initOC);

const PI = Math.PI;
const vol = (f: Feature[]) => run(f).res.mesh!.volume;

describe("primitives", () => {
  it("box: volume, bbox (base centred on XY, z from 0), watertight", () => {
    const { res } = run([box(10, 20, 30)]);
    const m = res.mesh!;
    expect(m.volume).toBeCloseTo(6000, 3);
    expect(m.bbox!.min).toEqual([-5, -10, 0]);
    expect(m.bbox!.max).toEqual([5, 10, 30]);
    expect(m.watertight).toBe(true);
  });
  it("cylinder along each axis", () => {
    for (const axis of ["x", "y", "z"] as const) {
      const { res } = run([cyl(5, 10, [0, 0, 0], axis)]);
      expect(near(res.mesh!.volume, PI * 25 * 10, 1e-6)).toBe(true);
      expect(res.mesh!.watertight).toBe(true);
      const b = res.mesh!.bbox!;
      const ext = [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
      const expected = axis === "x" ? [10, 10, 10] : axis === "y" ? [10, 10, 10] : [10, 10, 10];
      expect(ext.map((v) => Math.round(v))).toEqual(expected);
      const along = axis === "x" ? 0 : axis === "y" ? 1 : 2;
      expect(near(b.max[along] - b.min[along], 10, 1e-6)).toBe(true);
    }
  });
  it("sphere", () => {
    const { res } = run([sphere(7, [1, 2, 3])]);
    expect(near(res.mesh!.volume, (4 / 3) * PI * 343, 1e-6)).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
    expect(res.mesh!.bbox!.min.map((v) => Math.round(v))).toEqual([-6, -5, -4]);
  });
  it("cone and frustum, pointing up and along X", () => {
    const frustum = (r1: number, r2: number, h: number) => (PI * h / 3) * (r1 * r1 + r1 * r2 + r2 * r2);
    let r = run([cone(6, 0, 12)]).res.mesh!;
    expect(near(r.volume, frustum(6, 0, 12), 1e-6)).toBe(true);
    expect(r.watertight).toBe(true);
    r = run([cone(6, 3, 12)]).res.mesh!;
    expect(near(r.volume, frustum(6, 3, 12), 1e-6)).toBe(true);
    r = run([cone(0, 5, 8)]).res.mesh!; // pointing down
    expect(near(r.volume, frustum(0, 5, 8), 1e-6)).toBe(true);
    r = run([cone(6, 0, 12, [0, 0, 0], "x")]).res.mesh!;
    expect(r.bbox!.max[0]).toBeCloseTo(12, 6);
    expect(near(r.volume, frustum(6, 0, 12), 1e-6)).toBe(true);
  });
  it("rejects zero or negative sizes with a clear message", () => {
    const f = box(0, 5, 5);
    const { res } = run([f]);
    expect(res.statuses[f.id].ok).toBe(false);
    expect(res.statuses[f.id].message).toMatch(/supérieur à zéro/);
    expect(res.mesh).toBeNull();
  });
});

describe("booleans", () => {
  it("union of overlapping boxes", () => {
    expect(near(vol([box(10, 10, 10), box(10, 10, 10, [5, 0, 0])]), 1500)).toBe(true);
  });
  it("cut a cylinder through a box", () => {
    const v = vol([box(20, 20, 10), cyl(3, 20, [0, 0, -5], "z", "cut")]);
    expect(near(v, 4000 - PI * 9 * 10, 1e-5)).toBe(true);
  });
  it("intersect", () => {
    expect(near(vol([box(10, 10, 10), box(10, 10, 10, [5, 0, 0], "intersect")]), 500)).toBe(true);
  });
  it("cut or intersect with nothing is a clear error, not a crash", () => {
    const c = cyl(3, 5, [0, 0, 0], "z", "cut");
    const r = run([c]);
    expect(r.res.statuses[c.id].ok).toBe(false);
    const b = box(10, 10, 10);
    const i = box(2, 2, 2, [50, 50, 50], "intersect");
    const r2 = run([b, i]);
    expect(r2.res.statuses[i.id].ok).toBe(false);
    expect(r2.res.statuses[i.id].message).toMatch(/recouvrent/);
    expect(r2.res.mesh!.volume).toBeCloseTo(1000, 3); // previous valid shape kept
  });
  it("cutting away everything is refused and the part is kept", () => {
    const b = box(10, 10, 10);
    const c = box(30, 30, 30, [0, 0, -5], "cut");
    const r = run([b, c]);
    expect(r.res.statuses[c.id].ok).toBe(false);
    expect(r.res.mesh!.volume).toBeCloseTo(1000, 3);
  });
});

describe("sketch profiles", () => {
  it("extrudes a rectangle (plane XY)", () => {
    const s = sketch([rect(0, 0, 20, 10)]);
    const { res } = run([s, extrude(s, 5)]);
    expect(near(res.mesh!.volume, 1000)).toBe(true);
    expect(res.mesh!.bbox).toEqual({ min: [0, 0, 0], max: [20, 10, 5] });
  });
  it("plane XZ: sketch y goes to Z, normal -Y (extrusion towards -Y)", () => {
    const s = sketch([rect(0, 0, 20, 10)], XZ);
    const { res } = run([s, extrude(s, 5)]);
    const b = res.mesh!.bbox!;
    expect(b.min.map((v) => +v.toFixed(6))).toEqual([0, -5, 0]);
    expect(b.max.map((v) => +v.toFixed(6))).toEqual([20, 0, 10]);
  });
  it("a circle inside a rectangle is a hole; an island inside the hole is material again", () => {
    const s = sketch([rect(0, 0, 40, 40), circle(20, 20, 10), circle(20, 20, 4)]);
    const { res } = run([s, extrude(s, 2)]);
    const area = 1600 - PI * 100 + PI * 16;
    expect(near(res.mesh!.volume, area * 2, 1e-4)).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("overlapping (non nested) shapes are merged", () => {
    const s = sketch([rect(0, 0, 10, 10), rect(5, 5, 15, 15)]);
    const { res } = run([s, extrude(s, 1)]);
    expect(near(res.mesh!.volume, 175)).toBe(true);
  });
  it("rounded rectangle: area = w*h - (4 - pi) r^2", () => {
    const s = sketch([rect(0, 0, 30, 20, 4)]);
    const { res } = run([s, extrude(s, 1)]);
    expect(near(res.mesh!.volume, 600 - (4 - PI) * 16, 1e-5)).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("rectangle radius is clamped so it always fits", () => {
    const s = sketch([rect(0, 0, 10, 6, 50)]);
    const { res } = run([s, extrude(s, 1)]);
    expect(res.mesh!.watertight).toBe(true);
    expect(near(res.mesh!.volume, 60 - (4 - PI) * 9, 1e-3)).toBe(true);
  });
  it("closed polyline with a rounded corner", () => {
    const e: SketchEntity = { id: "p", type: "poly", closed: true, pts: [[0, 0], [20, 0], [20, 20], [0, 20]], radii: [0, 0, 5, 0] };
    const s = sketch([e]);
    const { res } = run([s, extrude(s, 1)]);
    expect(near(res.mesh!.volume, 400 - (1 - PI / 4) * 25, 1e-5)).toBe(true);
  });
  it("D shape built from a line and an arc (chained into a loop)", () => {
    const s = sketch([
      { id: "l", type: "poly", closed: false, pts: [[0, -10], [0, 10]], radii: [0, 0] },
      { id: "a", type: "arc", p1: [0, 10], pm: [10, 0], p2: [0, -10] },
    ]);
    const { res } = run([s, extrude(s, 2)]);
    expect(near(res.mesh!.volume, (PI * 100) / 2 * 2, 1e-3)).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("ellipse (both orientations), regular hexagon", () => {
    let s = sketch([{ id: "e", type: "ellipse", c: [0, 0], rx: 10, ry: 4 }]);
    expect(near(run([s, extrude(s, 1)]).res.mesh!.volume, PI * 40, 1e-4)).toBe(true);
    s = sketch([{ id: "e", type: "ellipse", c: [3, 3], rx: 4, ry: 10 }]);
    const m = run([s, extrude(s, 1)]).res.mesh!;
    expect(near(m.volume, PI * 40, 1e-4)).toBe(true);
    expect(m.bbox!.min[1]).toBeCloseTo(-7, 3);
    s = sketch([{ id: "g", type: "polygon", c: [0, 0], r: 10, n: 6, rot: 0 }]);
    expect(near(run([s, extrude(s, 1)]).res.mesh!.volume, (3 * Math.sqrt(3) / 2) * 100, 1e-5)).toBe(true);
  });
  it("an open sketch gives a clear error", () => {
    const s = sketch([{ id: "l", type: "poly", closed: false, pts: [[0, 0], [10, 0], [10, 10]], radii: [0, 0, 0] }]);
    const x = extrude(s, 5);
    const { res } = run([s, x]);
    expect(res.statuses[x.id].ok).toBe(false);
    expect(res.statuses[x.id].message).toMatch(/contour fermé/);
  });
});

describe("extrude options", () => {
  it("cut goes into the material by default, flip reverses, symmetric centres", () => {
    const base = box(20, 20, 10);
    const top = sketch([circle(0, 0, 3)], { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] });
    const cutDown = extrude(top, 4, { mode: "cut" });
    expect(near(run([base, top, cutDown]).res.mesh!.volume, 4000 - PI * 9 * 4, 1e-5)).toBe(true);
    const cutUp = extrude(top, 4, { mode: "cut", flip: true });
    expect(near(run([base, top, cutUp]).res.mesh!.volume, 4000, 1e-5)).toBe(true); // nothing above
    const sk0 = sketch([circle(0, 0, 3)]);
    const sym = extrude(sk0, 10, { symmetric: true });
    const b = run([sk0, sym]).res.mesh!.bbox!;
    expect([b.min[2], b.max[2]]).toEqual([-5, 5]);
  });
  it("through-all cut", () => {
    const base = box(20, 20, 10);
    const top = sketch([circle(0, 0, 3)], { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] });
    const thr = extrude(top, 1, { mode: "cut", through: true });
    expect(near(run([base, top, thr]).res.mesh!.volume, 4000 - PI * 9 * 10, 1e-5)).toBe(true);
  });
});

describe("revolve", () => {
  it("Pappus: rectangle x 5..10, y 0..2 around the sketch Y axis (plane XZ)", () => {
    const s = sketch([rect(5, 0, 10, 2)], XZ);
    const { res } = run([s, revolve(s, 360, "y")]);
    expect(near(res.mesh!.volume, 2 * PI * 7.5 * 10, 1e-4)).toBe(true);
    const b = res.mesh!.bbox!;
    expect(b.max[0]).toBeCloseTo(10, 3);
    expect(b.max[2]).toBeCloseTo(2, 3);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("around the X axis and partial angle", () => {
    const s = sketch([rect(0, 5, 4, 8)], XY);
    const full = run([s, revolve(s, 360, "x")]).res.mesh!;
    expect(near(full.volume, 2 * PI * 6.5 * 12, 1e-4)).toBe(true);
    const half = run([s, revolve(s, 180, "x")]).res.mesh!;
    expect(near(half.volume, PI * 6.5 * 12, 1e-4)).toBe(true);
    expect(half.watertight).toBe(true);
  });
});

describe("holes", () => {
  const base = box(40, 40, 10);
  it("blind and through", () => {
    expect(near(vol([base, hole([0, 0, 10], 6, 4)]), 16000 - PI * 9 * 4, 1e-5)).toBe(true);
    expect(near(vol([base, hole([0, 0, 10], 6, null)]), 16000 - PI * 9 * 10, 1e-5)).toBe(true);
  });
  it("counterbore", () => {
    const v = vol([base, hole([0, 0, 10], 6, null, { type: "cbore", cbDia: 12, cbDepth: 3 })]);
    expect(near(v, 16000 - PI * 9 * 7 - PI * 36 * 3, 1e-5)).toBe(true);
  });
  it("countersink (90 degrees)", () => {
    const dia = 6, cd = 12, t = (cd - dia) / 2;
    const cone = (PI * t / 3) * ((cd / 2) ** 2 + (cd / 2) * (dia / 2) + (dia / 2) ** 2);
    const v = vol([base, hole([0, 0, 10], dia, null, { type: "csink", cbDia: cd, cbDepth: 0 })]);
    expect(near(v, 16000 - PI * 9 * (10 - t) - cone, 1e-4)).toBe(true);
  });
  it("on a side face (normal along X)", () => {
    const v = vol([base, hole([20, 0, 5], 4, 10, { normal: [1, 0, 0] })]);
    expect(near(v, 16000 - PI * 4 * 10, 1e-5)).toBe(true);
  });
  it("hole without a solid is a clear error", () => {
    const h = hole([0, 0, 0], 3, 5);
    expect(run([h]).res.statuses[h.id].ok).toBe(false);
  });
});

describe("fillet and chamfer", () => {
  it("fillet one edge: removes (1 - pi/4) r^2 L", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edge = ref(m0, (e) => e.type === "LINE" && Math.abs(e.mid[0] - 10) < 1e-6 && Math.abs(e.mid[1] - 10) < 1e-6);
    expect(edge.length).toBe(1);
    const f = fillet(edge, 3);
    const m = run([b, f]).res.mesh!;
    expect(near(m.volume, 8000 - (1 - PI / 4) * 9 * 20, 1e-5)).toBe(true);
    expect(m.watertight).toBe(true);
  });
  it("chamfer one edge: removes d^2/2 L", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edge = ref(m0, (e) => Math.abs(e.mid[0] - 10) < 1e-6 && Math.abs(e.mid[2] - 20) < 1e-6);
    const m = run([b, chamfer(edge, 2)]).res.mesh!;
    expect(near(m.volume, 8000 - 2 * 20, 1e-5)).toBe(true);
  });
  it("asymmetric chamfer: d on the top face, d2 on the side, volume d*d2/2*L, and swap exchanges them", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edge = ref(m0, (e) => Math.abs(e.mid[0] - 10) < 1e-6 && Math.abs(e.mid[2] - 20) < 1e-6);
    const c = { ...chamfer(edge, 6), d2: 2 };
    const r = run([b, c]).res;
    expect(r.statuses[c.id].ok, r.statuses[c.id].message).toBe(true);
    expect(near(r.mesh!.volume, 8000 - (6 * 2 / 2) * 20, 1e-5)).toBe(true);
    // face A = top (+Z): 6 mm taken along the top, 2 mm down the side
    const top = r.mesh!.vertices;
    let maxXatTop = -Infinity;
    for (let i = 0; i < top.length; i += 3) if (Math.abs(top[i + 2] - 20) < 1e-6) maxXatTop = Math.max(maxXatTop, top[i]);
    expect(near(maxXatTop, 10 - 6, 1e-6)).toBe(true);
    const sw = run([b, { ...c, swap: true }]).res.mesh!;
    let maxXatTop2 = -Infinity;
    for (let i = 0; i < sw.vertices.length; i += 3) if (Math.abs(sw.vertices[i + 2] - 20) < 1e-6) maxXatTop2 = Math.max(maxXatTop2, sw.vertices[i]);
    expect(near(maxXatTop2, 10 - 2, 1e-6)).toBe(true);
    expect(near(sw.volume, 8000 - 6 * 20, 1e-5)).toBe(true);
  });
  it("asymmetric chamfer on several edges at once", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edges = ref(m0, (e) => Math.abs(e.mid[2] - 20) < 1e-6 && e.type === "LINE");
    const c = { ...chamfer(edges, 3), d2: 1.5 };
    const r = run([b, c]).res;
    expect(r.statuses[c.id].ok, r.statuses[c.id].message).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
    expect(r.mesh!.volume).toBeLessThan(8000 - 4 * (3 * 1.5 / 2) * 17);
  });
  it("fillet all top edges of a box", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edges = ref(m0, (e) => Math.abs(e.mid[2] - 20) < 1e-6 && e.type === "LINE");
    expect(edges.length).toBe(4);
    const m = run([b, fillet(edges, 2)]).res.mesh!;
    expect(m.watertight).toBe(true);
    expect(m.volume).toBeLessThan(8000);
  });
  it("a fillet radius that is too large is refused, and the previous part kept watertight", () => {
    const b = box(20, 20, 4);
    const m0 = run([b]).res.mesh!;
    const edges = ref(m0, (e) => Math.abs(e.mid[2] - 4) < 1e-6 && e.type === "LINE");
    const f = fillet(edges, 9);
    const r = run([b, f]);
    expect(r.res.statuses[f.id].ok).toBe(false);
    expect(r.res.mesh!.volume).toBeCloseTo(1600, 3);
    expect(r.res.mesh!.watertight).toBe(true);
  });
  it("the fillet that previously produced a broken solid in the prototype is rejected", () => {
    // boss ring 8 mm wide, both circular top edges filleted with 6 mm: OpenCascade does not raise
    const plate = box(80, 50, 20);
    const boss = cyl(15, 12, [0, 0, 20]);
    const bore = cyl(7, 40, [0, 0, -1], "z", "cut");
    const m0 = run([plate, boss, bore]).res.mesh!;
    const edges = ref(m0, (e) => Math.abs(e.mid[2] - 32) < 1e-6 || (e.type === "CIRCLE" && Math.abs(e.a[2] - 32) < 1e-6));
    const f = fillet(edges, 6);
    const r = run([plate, boss, bore, f]);
    expect(r.res.mesh!.watertight).toBe(true);
    // either refused with a message, or genuinely valid: never a broken solid
    if (!r.res.statuses[f.id].ok) expect(r.res.statuses[f.id].message).toBeTruthy();
  });
  it("a missing edge (changed upstream) gives a clear error", () => {
    const b = box(20, 20, 20);
    const m0 = run([b]).res.mesh!;
    const edge = ref(m0, (e) => Math.abs(e.mid[0] - 10) < 1e-6 && Math.abs(e.mid[1] - 10) < 1e-6);
    const f = fillet(edge, 2);
    const wider = { ...b, p: { w: 30, d: 20, h: 20 } };
    const r = run([wider, f]);
    expect(r.res.statuses[f.id].ok).toBe(false);
    expect(r.res.statuses[f.id].message).toMatch(/arête/);
  });
});

describe("topology descriptors", () => {
  it("every edge of a box belongs to exactly two faces; planar normals point outwards", () => {
    const m = run([box(10, 10, 10)]).res.mesh!;
    const count = new Array(m.edges.length).fill(0);
    for (const f of m.faces) for (const e of f.edges) count[e]++;
    expect(count.every((c) => c === 2)).toBe(true);
    const top = m.faces.find((f) => f.normal && f.normal[2] > 0.99)!;
    expect(top.triCount).toBe(2);
    expect(m.faces.length).toBe(6);
  });
  it("the floor of a pocket faces up (outwards from the material)", () => {
    const b = box(20, 20, 10);
    const pocket = box(6, 6, 20, [0, 0, 6], "cut");
    const m = run([b, pocket]).res.mesh!;
    const floor = m.faces.filter((f) => f.normal && f.normal[2] > 0.99).map((f) => f);
    expect(floor.length).toBe(2); // top face and the pocket floor
    expect(m.faces.some((f) => f.normal && f.normal[2] < -0.99)).toBe(true); // bottom
  });
  it("triangle ranges cover the whole index buffer", () => {
    const m = run([box(10, 10, 10), cyl(3, 20, [0, 0, -5], "z", "cut")]).res.mesh!;
    const total = m.faces.reduce((s, f) => s + f.triCount, 0);
    expect(total).toBe(m.triangles);
    const segs = m.edges.reduce((s, e) => s + e.segCount, 0);
    expect(segs * 2 * 3).toBe(m.edgeLines.length);
  });
});

describe("cache", () => {
  it("only recomputes from the first changed feature", () => {
    const e = new Engine();
    const b = box(10, 10, 10);
    const c = cyl(2, 20, [0, 0, -5], "z", "cut");
    const s1 = run([b, c], e).res;
    expect(s1.recomputed).toBe(2);
    const s2 = run([b, c], e).res;
    expect(s2.recomputed).toBe(0);
    const c2 = { ...c, p: { r: 3, h: 20 } };
    const s3 = run([b, c2], e).res;
    expect(s3.recomputed).toBe(1);
    expect(near(s3.mesh!.volume, 1000 - PI * 9 * 10, 1e-5)).toBe(true);
    const s4 = run([{ ...b, p: { w: 12, d: 10, h: 10 } }, c2], e).res;
    expect(s4.recomputed).toBe(2);
  });
  it("deleting features and going back to empty works", () => {
    const e = new Engine();
    run([box(5, 5, 5)], e);
    const r = run([], e).res;
    expect(r.mesh).toBeNull();
  });
  it("a failed feature in the middle does not block the following ones", () => {
    const b = box(10, 10, 10);
    const bad = cyl(0, 5, [0, 0, 0], "z", "cut");
    const c = cyl(1, 20, [0, 0, -5], "z", "cut");
    const r = run([b, bad, c]).res;
    expect(r.statuses[bad.id].ok).toBe(false);
    expect(r.statuses[c.id].ok).toBe(true);
    expect(near(r.mesh!.volume, 1000 - PI * 10, 1e-5)).toBe(true);
  });
});

describe("STL export", () => {
  it("binary, consistent size, outward triangles, bbox in mm", () => {
    const e = new Engine();
    run([box(20, 10, 5), cyl(2, 20, [0, 0, -5], "z", "cut")], e);
    const out = e.exportStl(0.02);
    const dv = new DataView(out.bytes);
    const n = dv.getUint32(80, true);
    expect(out.bytes.byteLength).toBe(84 + n * 50);
    expect(out.watertight).toBe(true);
    // signed volume of the STL triangles
    const v: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const o = 84 + i * 50 + 12 + k * 12;
      v.push(dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true));
      idx.push(i * 3 + k);
    }
    const sv = meshSignedVolume(Float32Array.from(v), Uint32Array.from(idx));
    expect(sv).toBeGreaterThan(0);
    expect(near(sv, 1000 - PI * 4 * 5, 2e-3)).toBe(true);
    expect(out.bbox).toEqual({ min: [-10, -5, 0], max: [10, 5, 5] });
  });
  it("finer precision gives more triangles", () => {
    const e = new Engine();
    run([sphere(10)], e);
    const coarse = e.exportStl(0.2).triangles;
    const fine = e.exportStl(0.01).triangles;
    expect(fine).toBeGreaterThan(coarse * 2);
  });
  it("empty part: clear error", () => {
    expect(() => new Engine().exportStl(0.05)).toThrow(/vide/);
  });
});

describe("realistic part", () => {
  it("bracket: plate + rounded sketch pocket + holes + fillets stays valid", () => {
    const plate = box(80, 50, 8);
    const sk = sketch([rect(-20, -10, 20, 10, 3)], { origin: [0, 0, 8], xDir: [1, 0, 0], normal: [0, 0, 1] });
    const pocket = extrude(sk, 4, { mode: "cut" });
    const h1 = hole([-32, -18, 8], 5, null, { type: "cbore", cbDia: 9, cbDepth: 3 });
    const h2 = hole([32, 18, 8], 5, null, { type: "csink", cbDia: 10, cbDepth: 0 });
    const m1 = run([plate, sk, pocket, h1, h2]).res.mesh!;
    const corners = ref(m1, (e) => e.type === "LINE" && Math.abs(e.length - 8) < 1e-6 && Math.abs(Math.abs(e.mid[0]) - 40) < 1e-6 && Math.abs(Math.abs(e.mid[1]) - 25) < 1e-6);
    expect(corners.length).toBe(4);
    const r = run([plate, sk, pocket, h1, h2, fillet(corners, 5)]).res;
    expect(r.mesh!.watertight).toBe(true);
    expect(Object.values(r.statuses).every((s) => s.ok)).toBe(true);
  });
});
