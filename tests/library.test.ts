import { beforeAll, describe, expect, it } from "vitest";
import { initOC, run } from "./helpers";
import { applyBindings } from "../src/model/doc";
import { LIBRARY, buildPart, partProblem } from "../src/model/library";
import { parseStl } from "../src/model/stl";
import { toBinaryStl } from "../src/engine/mesh";
import type { DocumentModel } from "../src/model/types";

beforeAll(initOC);

const vals = (id: string) => Object.fromEntries(LIBRARY.find((p) => p.id === id)!.params.map((p) => [p.key, p.value]));
const docOf = (id: string, v = vals(id)) => {
  const b = buildPart(id, v, [0, 0, 0], "p1");
  return { variables: b.variables, features: b.features } as unknown as DocumentModel;
};

describe("parts library", () => {
  it("spacer: exact volume, then follows its variables", () => {
    let doc = docOf("spacer");
    let res = run(doc.features).res;
    expect(res.mesh!.volume).toBeCloseTo(Math.PI * (25 - 4) * 8, 1);
    doc = applyBindings({ ...doc, variables: doc.variables!.map((v) => (v.name === "p1_H" ? { ...v, expr: "20" } : v)) });
    res = run(doc.features).res;
    expect(res.mesh!.volume).toBeCloseTo(Math.PI * (25 - 4) * 20, 1);
  });

  it("open box: walls and floor of thickness t, and it follows t", () => {
    let doc = docOf("open-box");
    let res = run(doc.features).res;
    expect(res.mesh!.volume).toBeCloseTo(60 * 40 * 25 - 56 * 36 * 23, 1);
    expect(res.mesh!.watertight).toBe(true);
    doc = applyBindings({ ...doc, variables: doc.variables!.map((v) => (v.name === "p1_t" ? { ...v, expr: "3" } : v)) });
    res = run(doc.features).res;
    expect(res.mesh!.volume).toBeCloseTo(60 * 40 * 25 - 54 * 34 * 22, 1);
  });

  it("plate and tube build valid solids", () => {
    expect(run(docOf("plate-hole").features).res.mesh!.volume).toBeCloseTo(50 * 30 * 4 - Math.PI * 9 * 4, 1);
    expect(run(docOf("tube").features).res.mesh!.volume).toBeCloseTo(Math.PI * (100 - 64) * 30, 1);
  });

  it("refuses impossible values", () => {
    expect(partProblem("spacer", { D: 5, H: 5, d: 6 })).toMatch(/plus petit/);
    expect(partProblem("open-box", { W: 10, L: 10, H: 10, t: 6 })).toMatch(/trop grande/);
    expect(partProblem("tube", { D: 10, H: 5, d: 0 })).toMatch(/positif/);
  });
});

describe("STL reference import", () => {
  it("reads a binary STL written by the exporter: bbox and volume", () => {
    const { res } = run(docOf("plate-hole").features);
    const stl = parseStl(toBinaryStl(res.mesh!));
    expect(stl.triangles).toBeGreaterThan(10);
    expect(stl.bbox.max[0] - stl.bbox.min[0]).toBeCloseTo(50, 3);
    expect(stl.volume).toBeCloseTo(res.mesh!.volume, 0);
  });

  it("reads an ASCII STL", () => {
    const ascii = `solid t
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 0 1 0
 endloop
endfacet
endsolid t`;
    const stl = parseStl(new TextEncoder().encode(ascii).buffer);
    expect(stl.triangles).toBe(1);
    expect(stl.bbox.max).toEqual([1, 1, 0]);
  });

  it("rejects garbage", () => {
    expect(() => parseStl(new TextEncoder().encode("hello").buffer)).toThrow();
  });
});
