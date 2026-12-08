import { beforeAll, describe, expect, it } from "vitest";
import { angleAt, distance3, tangentChain } from "../src/model/topology";
import { OPT, box, extrude, initOC, rect, run, sketch, ref, fillet } from "./helpers";

beforeAll(initOC);

describe("tangent chain", () => {
  it("on a plain box an edge is alone (90 degree corners are not tangent)", () => {
    const m = run([box(10, 10, 10)]).res.mesh!;
    for (let i = 0; i < m.edges.length; i++) expect(tangentChain(m.edges, i)).toEqual([i]);
  });
  it("the top outline of a rounded plate is one chain of 8 edges", () => {
    const s = sketch([rect(0, 0, 30, 20, 4)]);
    const m = run([s, extrude(s, 5)]).res.mesh!;
    const top = m.edges.map((e, i) => ({ e, i })).filter(({ e }) => Math.abs(e.mid[2] - 5) < 1e-6);
    expect(top).toHaveLength(8);
    const chain = tangentChain(m.edges, top[0].i);
    expect(chain.sort()).toEqual(top.map((t) => t.i).sort());
    // the vertical edges of the plate are not tangent to the outline
    const vertical = m.edges.findIndex((e) => Math.abs(e.ta[2]) > 0.99);
    expect(tangentChain(m.edges, vertical)).toEqual([vertical]);
  });
  it("a fillet on a chain works end to end", () => {
    const s = sketch([rect(0, 0, 30, 20, 4)]);
    const m = run([s, extrude(s, 5)]).res.mesh!;
    const top = m.edges.map((e, i) => ({ e, i })).filter(({ e }) => Math.abs(e.mid[2] - 5) < 1e-6).map((t) => t.i);
    const chain = tangentChain(m.edges, top[0]);
    const r = run([s, extrude(s, 5), fillet(chain.map((i) => ({ mid: m.edges[i].mid, len: m.edges[i].length })), 1)]);
    expect(r.res.mesh!.watertight).toBe(true);
    expect(Object.values(r.res.statuses).every((x) => x.ok)).toBe(true);
    void OPT; void ref;
  });
  it("invalid start index", () => {
    expect(tangentChain([], 3)).toEqual([]);
  });
});

describe("measures", () => {
  it("distance and angle", () => {
    expect(distance3([0, 0, 0], [3, 4, 0])).toBe(5);
    expect(angleAt([1, 0, 0], [0, 0, 0], [0, 1, 0])).toBeCloseTo(90);
    expect(angleAt([1, 0, 0], [0, 0, 0], [-1, 0, 0])).toBeCloseTo(180);
    expect(angleAt([0, 0, 0], [0, 0, 0], [1, 0, 0])).toBeNull();
  });
});


import { sketchPlaneForFace } from "../src/model/topology";

describe("sketchPlaneForFace", () => {
  const line = (a: [number, number, number], b: [number, number, number]) => ({ type: "LINE", length: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), a, b, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as [number, number, number] });
  it("rectangular face: origin on the corner nearest to the tap, axes along the edges, rectangle in the + quadrant", () => {
    const P: [number, number, number][] = [[10, 20, 5], [50, 20, 5], [50, 40, 5], [10, 40, 5]];
    const mesh = { faces: [{ normal: [0, 0, 1] as [number, number, number], edges: [0, 1, 2, 3] }], edges: [line(P[0], P[1]), line(P[1], P[2]), line(P[2], P[3]), line(P[3], P[0])] };
    const pl = sketchPlaneForFace(mesh, 0, [48, 38, 5]);
    expect(pl.origin).toEqual([50, 40, 5]);
    // local y = n × x; both other corners must have non-negative local coordinates
    const y = [pl.normal[1] * pl.xDir[2] - pl.normal[2] * pl.xDir[1], pl.normal[2] * pl.xDir[0] - pl.normal[0] * pl.xDir[2], pl.normal[0] * pl.xDir[1] - pl.normal[1] * pl.xDir[0]];
    for (const p of P) {
      const d = [p[0] - pl.origin[0], p[1] - pl.origin[1], p[2] - pl.origin[2]];
      const lx = d[0] * pl.xDir[0] + d[1] * pl.xDir[1] + d[2] * pl.xDir[2];
      const ly = d[0] * y[0] + d[1] * y[1] + d[2] * y[2];
      expect(lx).toBeGreaterThan(-1e-6);
      expect(ly).toBeGreaterThan(-1e-6);
    }
  });
  it("circular face: origin at the centre of the outer circle", () => {
    const circle = (cx: number, cy: number, r: number) => ({ type: "CIRCLE", length: 2 * Math.PI * r, a: [cx + r, cy, 0] as [number, number, number], b: [cx + r, cy, 0] as [number, number, number], mid: [cx - r, cy, 0] as [number, number, number] });
    const mesh = { faces: [{ normal: [0, 0, 1] as [number, number, number], edges: [0, 1] }], edges: [circle(7, -3, 10), circle(7, -3, 2)] };
    expect(sketchPlaneForFace(mesh, 0, [10, 0, 0]).origin).toEqual([7, -3, 0]);
  });
  it("other faces: the tapped point", () => {
    const mesh = { faces: [{ normal: [0, 0, 1] as [number, number, number], edges: [0] }], edges: [line([0, 0, 0], [1, 0, 0])] };
    expect(sketchPlaneForFace(mesh, 0, [3, 4, 0]).origin).toEqual([3, 4, 0]);
  });
});
