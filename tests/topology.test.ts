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
