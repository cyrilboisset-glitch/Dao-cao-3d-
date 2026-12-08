import { describe, expect, it } from "vitest";
import { arcFromThree, circumcircle, filletCorner, pointInPolygon, sampleArc } from "../src/sketch/geometry";
import { analyzeProfile, orderProfile, polySegments } from "../src/sketch/profile";
import {
  arcWithRadius, cornerCandidates, describeArc, entityFields, entityHandles, isDegenerate, makeArc, makeCircle, makePoly,
  makeRect, moveHandle, pickEntity, setCornerRadius, translateEntity, maxCornerRadius,
} from "../src/sketch/entities";
import type { SketchEntity, Vec2 } from "../src/model/types";

const field = (e: SketchEntity, k: string) => entityFields(e).find((f) => f.key === k)!;

describe("geometry", () => {
  it("circumcircle", () => {
    const c = circumcircle([1, 0], [0, 1], [-1, 0])!;
    expect(c.c[0]).toBeCloseTo(0);
    expect(c.r).toBeCloseTo(1);
    expect(circumcircle([0, 0], [1, 1], [2, 2])).toBeNull();
  });
  it("arc direction follows the middle point", () => {
    const up = arcFromThree([1, 0], [0, 1], [-1, 0])!;
    expect(up.sweep).toBeCloseTo(Math.PI); // counter-clockwise through the top
    const down = arcFromThree([1, 0], [0, -1], [-1, 0])!;
    expect(down.sweep).toBeCloseTo(-Math.PI);
    const pts = sampleArc([1, 0], [0, 1], [-1, 0]);
    expect(pts.every((p) => p[1] >= -1e-9)).toBe(true);
    expect(pts[0]).toEqual([1, 0]);
    expect(pts[pts.length - 1]).toEqual([-1, 0]);
  });
  it("filletCorner: right angle, r=2 -> tangent points at distance 2, arc midpoint", () => {
    const f = filletCorner([10, 0], [0, 0], [0, 10], 2)!;
    expect(f.t1[0]).toBeCloseTo(2);
    expect(f.t2[1]).toBeCloseTo(2);
    expect(f.m[0]).toBeCloseTo(2 - Math.SQRT2);
    expect(f.r).toBeCloseTo(2);
  });
  it("filletCorner clamps to half of the shortest side and ignores straight corners", () => {
    const f = filletCorner([4, 0], [0, 0], [0, 100], 50)!;
    expect(f.t1[0]).toBeCloseTo(2);
    expect(f.r).toBeCloseTo(2);
    expect(filletCorner([-1, 0], [0, 0], [1, 0], 1)).toBeNull();
    expect(filletCorner([0, 0], [0, 0], [1, 0], 1)).toBeNull();
    expect(filletCorner([1, 0], [0, 0], [0, 1], 0)).toBeNull();
  });
  it("point in polygon", () => {
    const sq: Vec2[] = [[0, 0], [2, 0], [2, 2], [0, 2]];
    expect(pointInPolygon([1, 1], sq)).toBe(true);
    expect(pointInPolygon([3, 1], sq)).toBe(false);
  });
});

describe("profile", () => {
  it("rect becomes one closed loop; rounded rect has 8 segments", () => {
    expect(analyzeProfile([makeRect([0, 0], [10, 5])]).loops).toHaveLength(1);
    // helper (construction) shapes never become part of the profile
    const helper = { ...makeRect([0, 0], [50, 50]), construction: true };
    expect(analyzeProfile([helper, makeRect([5, 5], [10, 10])]).loops).toHaveLength(1);
    expect(analyzeProfile([helper]).loops).toHaveLength(0);
    const a = analyzeProfile([makeRect([0, 0], [10, 5], 1)]);
    const loop = a.loops[0];
    expect(loop.kind === "path" && loop.segs.length).toBe(8);
  });
  it("lines + arc chain into a loop, in any order and orientation", () => {
    const l = makePoly([[0, 10], [0, -10]], false); // reversed on purpose
    const a = makeArc([0, 10], [10, 0], [0, -10]);
    expect(analyzeProfile([l, a]).loops).toHaveLength(1);
    expect(analyzeProfile([a, l]).loops).toHaveLength(1);
    expect(analyzeProfile([makePoly([[0, 0], [10, 0]], false)]).openChains).toBe(1);
  });
  it("two touching rectangles stay separate loops (not chained)", () => {
    expect(analyzeProfile([makeRect([0, 0], [10, 10]), makeRect([10, 0], [20, 10])]).loops).toHaveLength(2);
  });
  it("nesting: rect > circle (hole) > small circle (island)", () => {
    const loops = analyzeProfile([makeCircle([20, 20], 4), makeRect([0, 0], [40, 40]), makeCircle([20, 20], 10)]).loops;
    const steps = orderProfile(loops);
    expect(steps.map((s) => s.op)).toEqual(["fuse", "cut", "fuse"]);
    expect(steps.map((s) => s.depth)).toEqual([0, 1, 2]);
  });
  it("crossing shapes are not nested", () => {
    const loops = analyzeProfile([makeRect([0, 0], [10, 10]), makeCircle([10, 10], 5)]).loops;
    expect(orderProfile(loops).map((s) => s.op)).toEqual(["fuse", "fuse"]);
  });
  it("polySegments: duplicate points are ignored, open polyline end corners never rounded", () => {
    const segs = polySegments([[0, 0], [0, 0], [10, 0], [10, 10]], false, [0, 0, 0, 0]);
    expect(segs).toHaveLength(2);
    const r = polySegments([[0, 0], [10, 0], [10, 10]], false, [5, 2, 5]);
    expect(r).toHaveLength(3); // line, arc, line
  });
});

describe("editable dimensions (cotes)", () => {
  it("rectangle width/height/radius/position", () => {
    let r: SketchEntity = makeRect([0, 0], [10, 5]);
    r = field(r, "w").set(25);
    r = field(r, "h").set(8);
    expect(r).toMatchObject({ p1: [0, 0], p2: [25, 8] });
    r = field(r, "x").set(3);
    expect(r).toMatchObject({ p1: [3, 0], p2: [28, 8] });
    r = field(r, "r").set(2);
    expect((r as { r: number }).r).toBe(2);
    expect(field(r, "w").value).toBe(25);
  });
  it("circle diameter and centre", () => {
    let c: SketchEntity = makeCircle([1, 2], 3);
    expect(field(c, "d").value).toBe(6);
    c = field(c, "d").set(10);
    expect(c).toMatchObject({ r: 5, c: [1, 2] });
    c = field(c, "x").set(-4);
    expect((c as { c: Vec2 }).c).toEqual([-4, 2]);
  });
  it("polygon sides are integers within 3..64", () => {
    const p: SketchEntity = { id: "p", type: "polygon", c: [0, 0], r: 5, n: 6, rot: 0 };
    expect((field(p, "n").set(2.4) as { n: number }).n).toBe(3);
    expect((field(p, "n").set(200) as { n: number }).n).toBe(64);
    expect((field(p, "n").set(8) as { n: number }).n).toBe(8);
  });
  it("polyline side length moves the following points", () => {
    const l: SketchEntity = makePoly([[0, 0], [10, 0], [10, 10]], false);
    const e = field(l, "l0").set(15) as { pts: Vec2[] };
    expect(e.pts).toEqual([[0, 0], [15, 0], [15, 10]]);
  });
  it("closed polyline: editing the closing side keeps the first point", () => {
    const l = { ...makePoly([[0, 0], [10, 0], [10, 10]], true) };
    const e = field(l, "l2").set(20) as { pts: Vec2[] };
    expect(e.pts[0]).toEqual([0, 0]);
    expect(Math.hypot(e.pts[2][0], e.pts[2][1])).toBeCloseTo(20);
  });
  it("arc radius keeps endpoints and side, minor or major", () => {
    const a = makeArc([-10, 0], [0, 10], [10, 0]); // semicircle r=10
    expect(describeArc(a)!.R).toBeCloseTo(10);
    const a2 = field(a, "R").set(20) as ReturnType<typeof makeArc>;
    expect(describeArc(a2)!.R).toBeCloseTo(20);
    expect(a2.pm[1]).toBeGreaterThan(0); // still bulging upwards
    expect(a2.p1).toEqual([-10, 0]);
    const major = makeArc([-6, 0], [0, 12], [6, 0]); // sagitta 12 > R -> major arc
    const d = describeArc(major)!;
    expect(d.major).toBe(true);
    const pm = arcWithRadius([-6, 0], [6, 0], d.R, d.side, d.major);
    expect(pm[0]).toBeCloseTo(0);
    expect(pm[1]).toBeCloseTo(12, 5);
  });
  it("arc radius smaller than half the chord is clamped (never NaN)", () => {
    const a = field(makeArc([-10, 0], [0, 10], [10, 0]), "R").set(1) as ReturnType<typeof makeArc>;
    expect(a.pm.every(Number.isFinite)).toBe(true);
  });
});

describe("handles, corners, picking", () => {
  it("rectangle corner handle drags the corner, opposite one stays, result is normalised", () => {
    const r = makeRect([0, 0], [10, 10]);
    const m = moveHandle(r, "c11", [20, 15]) as ReturnType<typeof makeRect>;
    expect(m.p1).toEqual([0, 0]);
    expect(m.p2).toEqual([20, 15]);
    const flipped = moveHandle(r, "c11", [-5, -5]) as ReturnType<typeof makeRect>;
    expect(flipped.p1).toEqual([-5, -5]);
    expect(flipped.p2).toEqual([0, 0]);
  });
  it("circle edge handle sets the radius", () => {
    expect((moveHandle(makeCircle([0, 0], 1), "edge", [0, 7]) as { r: number }).r).toBeCloseTo(7);
  });
  it("every handle of every entity round-trips (moving a handle to its own position changes nothing)", () => {
    const ents: SketchEntity[] = [
      makeRect([0, 0], [10, 5]), makeCircle([1, 1], 3), { id: "e", type: "ellipse", c: [0, 0], rx: 4, ry: 2 },
      { id: "p", type: "polygon", c: [0, 0], r: 5, n: 5, rot: 0.3 }, makeArc([0, 0], [5, 5], [10, 0]), makePoly([[0, 0], [5, 0], [5, 5]], false),
    ];
    for (const e of ents) for (const h of entityHandles(e)) {
      const m = moveHandle(e, h.id, h.pos);
      for (const h2 of entityHandles(m)) {
        const orig = entityHandles(e).find((x) => x.id === h2.id)!;
        expect(h2.pos[0]).toBeCloseTo(orig.pos[0], 6);
        expect(h2.pos[1]).toBeCloseTo(orig.pos[1], 6);
      }
    }
  });
  it("2D fillet on polyline vertices and rectangle", () => {
    const poly = makePoly([[0, 0], [10, 0], [10, 10], [0, 10]], true);
    expect(cornerCandidates(poly)).toHaveLength(4);
    expect(cornerCandidates(makePoly([[0, 0], [10, 0], [10, 10]], false))).toHaveLength(1);
    const p = setCornerRadius(poly, 2, 3) as ReturnType<typeof makePoly>;
    expect(p.radii).toEqual([0, 0, 3, 0]);
    expect(entityFields(p).some((f) => f.key === "r2")).toBe(true);
    expect(maxCornerRadius(poly, 2)).toBeCloseTo(5);
    expect(cornerCandidates(makeCircle([0, 0], 1))).toHaveLength(0);
  });
  it("pickEntity chooses the closest outline within tolerance", () => {
    const a = makeRect([0, 0], [10, 10]);
    const b = makeCircle([30, 5], 4);
    expect(pickEntity([a, b], [10.2, 5], 0.5)?.id).toBe(a.id);
    expect(pickEntity([a, b], [30, 9.1], 0.5)?.id).toBe(b.id);
    expect(pickEntity([a, b], [20, 5], 0.5)).toBeNull();
  });
  it("translate and degenerate detection", () => {
    const r = translateEntity(makeRect([0, 0], [10, 5]), [3, 4]) as ReturnType<typeof makeRect>;
    expect(r.p1).toEqual([3, 4]);
    expect(isDegenerate(makeRect([0, 0], [0, 5]))).toBe(true);
    expect(isDegenerate(makeCircle([0, 0], 0))).toBe(true);
    expect(isDegenerate(makeArc([0, 0], [1, 1], [2, 2]))).toBe(true);
    expect(isDegenerate(makeRect([0, 0], [1, 1]))).toBe(false);
  });
});
