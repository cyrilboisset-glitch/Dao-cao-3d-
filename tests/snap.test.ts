import { describe, expect, it } from "vitest";
import { makeArc, makeCircle, makePoly, makeRect } from "../src/sketch/entities";
import { DEFAULT_SNAP_KINDS, nearestOnShapes, relativeSnapPoints, staticSnapPoints } from "../src/sketch/snap";
import type { Vec2 } from "../src/model/types";

const has = (pts: { p: Vec2; kind: string }[], kind: string, p: Vec2, tol = 1e-6) =>
  pts.some((q) => q.kind === kind && Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) < tol);

describe("snap", () => {
  it("rectangle: corners, edge midpoints, centre", () => {
    const pts = staticSnapPoints([makeRect([0, 0], [10, 6])], undefined, DEFAULT_SNAP_KINDS);
    expect(has(pts, "end", [10, 6])).toBe(true);
    expect(has(pts, "mid", [5, 0])).toBe(true);
    expect(has(pts, "center", [5, 3])).toBe(true);
  });
  it("circle: centre and quadrants", () => {
    const pts = staticSnapPoints([makeCircle([2, 3], 4)], undefined, DEFAULT_SNAP_KINDS);
    expect(has(pts, "center", [2, 3])).toBe(true);
    expect(has(pts, "quad", [6, 3])).toBe(true);
    expect(has(pts, "quad", [2, -1])).toBe(true);
  });
  it("intersection of two crossing lines", () => {
    const pts = staticSnapPoints([makePoly([[0, 0], [10, 10]], false), makePoly([[0, 10], [10, 0]], false)], undefined, DEFAULT_SNAP_KINDS);
    expect(has(pts, "inter", [5, 5])).toBe(true);
  });
  it("intersection of a line and a circle (2 points)", () => {
    const pts = staticSnapPoints([makeCircle([0, 0], 5), makePoly([[-10, 0], [10, 0]], false)], undefined, DEFAULT_SNAP_KINDS);
    expect(has(pts, "inter", [5, 0])).toBe(true);
    expect(has(pts, "inter", [-5, 0])).toBe(true);
  });
  it("intersection of two circles", () => {
    const pts = staticSnapPoints([makeCircle([0, 0], 5), makeCircle([6, 0], 5)], undefined, DEFAULT_SNAP_KINDS);
    expect(has(pts, "inter", [3, 4])).toBe(true);
    expect(has(pts, "inter", [3, -4])).toBe(true);
  });
  it("no intersection outside the segment / outside an arc", () => {
    const seg = staticSnapPoints([makePoly([[0, 0], [2, 2]], false), makePoly([[0, 10], [10, 0]], false)], undefined, DEFAULT_SNAP_KINDS);
    expect(seg.some((q) => q.kind === "inter")).toBe(false);
    // upper half arc only: the line y=-3 crosses the full circle but not the arc
    const arc = makeArc([-5, 0], [0, 5], [5, 0]);
    const pts = staticSnapPoints([arc, makePoly([[-10, -3], [10, -3]], false)], undefined, DEFAULT_SNAP_KINDS);
    expect(pts.some((q) => q.kind === "inter")).toBe(false);
  });
  it("a closed outline's own corners are not reported as intersections", () => {
    const pts = staticSnapPoints([makeRect([0, 0], [4, 4])], undefined, DEFAULT_SNAP_KINDS);
    expect(pts.some((q) => q.kind === "inter")).toBe(false);
  });
  it("skips the entity being dragged", () => {
    const r = makeRect([0, 0], [4, 4]);
    expect(staticSnapPoints([r], r.id, DEFAULT_SNAP_KINDS)).toHaveLength(0);
  });
  it("kinds can be switched off", () => {
    const pts = staticSnapPoints([makeCircle([0, 0], 5), makePoly([[-10, 0], [10, 0]], false)], undefined, { ...DEFAULT_SNAP_KINDS, inter: false, quad: false });
    expect(pts.some((q) => q.kind === "inter" || q.kind === "quad")).toBe(false);
  });
  it("perpendicular foot on a line and on a circle", () => {
    const l = relativeSnapPoints([makePoly([[0, 0], [10, 0]], false)], undefined, [4, 7], DEFAULT_SNAP_KINDS);
    expect(has(l, "perp", [4, 0])).toBe(true);
    const c = relativeSnapPoints([makeCircle([0, 0], 5)], undefined, [10, 0], DEFAULT_SNAP_KINDS);
    expect(has(c, "perp", [5, 0])).toBe(true);
    expect(has(c, "perp", [-5, 0])).toBe(true);
  });
  it("tangent points from an outside point: right angle with the radius", () => {
    const from: Vec2 = [10, 0];
    const t = relativeSnapPoints([makeCircle([0, 0], 5)], undefined, from, DEFAULT_SNAP_KINDS).filter((q) => q.kind === "tangent");
    expect(t).toHaveLength(2);
    for (const q of t) {
      const radial = q.p, tan: Vec2 = [from[0] - q.p[0], from[1] - q.p[1]];
      expect(Math.abs(radial[0] * tan[0] + radial[1] * tan[1])).toBeLessThan(1e-9);
      expect(Math.hypot(q.p[0], q.p[1])).toBeCloseTo(5, 9);
    }
  });
  it("no tangent from a point inside the circle", () => {
    const t = relativeSnapPoints([makeCircle([0, 0], 5)], undefined, [1, 0], DEFAULT_SNAP_KINDS);
    expect(t.some((q) => q.kind === "tangent")).toBe(false);
  });
  it("nearest point on a shape", () => {
    const n = nearestOnShapes([makeCircle([0, 0], 5)], undefined, [8, 0])!;
    expect(n.p[0]).toBeCloseTo(5, 9);
    expect(n.d).toBeCloseTo(3, 9);
    const m = nearestOnShapes([makePoly([[0, 0], [10, 0]], false)], undefined, [3, 2])!;
    expect(m.p[0]).toBeCloseTo(3, 9);
    expect(m.p[1]).toBeCloseTo(0, 9);
  });
});
