import { beforeAll, describe, expect, it } from "vitest";
import { box, initOC, run } from "./helpers";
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

describe("helical threads", () => {
  const screw = (r: number, pitch: number, h: number) => ({ id: "s1", kind: "primitive" as const, shape: "screw" as const, p: { r, h, pitch }, pos: [0, 0, 0] as [number, number, number], axis: "z" as const, mode: "union" as const });

  it("M5 threaded rod: valid, watertight, volume between the minor and major cylinders", () => {
    const t0 = Date.now();
    const { res } = run([screw(2.5, 0.8, 12)]);
    const ms = Date.now() - t0;
    expect(res.statuses.s1.ok, res.statuses.s1.message).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
    const minor = 2.5 - 0.61343 * 0.8;
    const v = res.mesh!.volume;
    expect(v).toBeGreaterThan(Math.PI * minor * minor * 12);
    expect(v).toBeLessThan(Math.PI * 2.5 * 2.5 * 12);
    // ridge area: trapezoid P/8 crest, root width P/6.. ~ (crest + root)/2 * height per turn
    const hgt = 0.61343 * 0.8;
    const rootW = 2 * (0.8 / 16 + hgt * Math.tan(Math.PI / 6));
    const ridgeVol = ((0.8 / 8 + rootW) / 2) * hgt * 2 * Math.PI * ((minor + 2.5) / 2) * (12 / 0.8);
    expect(Math.abs(v - Math.PI * minor * minor * 12 - ridgeVol) / ridgeVol).toBeLessThan(0.12);
    expect(ms).toBeLessThan(15000);
  });

  it("helical tapped hole in a block removes more than the plain bore and stays valid", () => {
    const base = box(30, 30, 20);
    const plain = { id: "h0", kind: "hole" as const, point: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], dia: 4.2, depth: 10, type: "simple" as const, cbDia: 10, cbDepth: 3 };
    const threaded = { ...plain, id: "h1", thread: { size: "M5", kind: "tap" as const, helical: true } };
    const a = run([base, plain]).res;
    const b = run([base, threaded]).res;
    expect(b.statuses.h1.ok, b.statuses.h1.message).toBe(true);
    expect(b.mesh!.watertight).toBe(true);
    expect(b.mesh!.volume).toBeLessThan(a.mesh!.volume - 10); // the groove removes about 25 mm³ more than the bore
    expect(b.mesh!.volume).toBeGreaterThan(a.mesh!.volume - 60);
  });

  it("a helical thread in a through hole is cut over the whole thickness", { retry: 2, timeout: 240000 }, () => {
    const hole = (depth: number | null) => ({ id: "h2", kind: "hole" as const, point: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], dia: 4.2, depth, type: "simple" as const, cbDia: 10, cbDepth: 3, thread: { size: "M5", kind: "tap" as const, helical: true } });
    const thr = run([box(30, 30, 20), hole(null)]).res;
    const blind = run([box(30, 30, 20), hole(20)]).res;
    expect(thr.statuses.h2.ok, thr.statuses.h2.message).toBe(true);
    expect(thr.mesh!.watertight).toBe(true);
    // the two helices start at different phases: the volume of the groove differs by at most about one turn of it (≈ 4 mm³ here)
    expect(Math.abs(thr.mesh!.volume - blind.mesh!.volume)).toBeLessThan(8);
    // OpenCascade's boolean on a fine helix (M5, pitch 0.8) is not fully repeatable from one process to the next: retry before calling it a failure
  });
});

describe("new primitives", () => {
  it("hexagonal prism and dovetail trapezoid have the exact volume", () => {
    const hex = { id: "p1", kind: "primitive" as const, shape: "prism" as const, p: { r: 5, n: 6, h: 4 }, pos: [0, 0, 0] as [number, number, number], axis: "z" as const, mode: "union" as const };
    expect(run([hex]).res.mesh!.volume).toBeCloseTo((3 * Math.sqrt(3) / 2) * 25 * 4, 2);
    const trap = { id: "p2", kind: "primitive" as const, shape: "trapezoid" as const, p: { w: 10, w2: 16, d: 30, h: 6 }, pos: [0, 0, 0] as [number, number, number], axis: "z" as const, mode: "union" as const };
    const r = run([trap]).res;
    expect(r.mesh!.volume).toBeCloseTo(((10 + 16) / 2) * 6 * 30, 2);
    expect(r.mesh!.bbox!.min[1]).toBeCloseTo(-15, 3);
    expect(r.mesh!.bbox!.max[2]).toBeCloseTo(6, 3);
  });
});

describe("sketch dimensions bound to variables", () => {
  it("a rectangle's width and a circle's diameter follow their variables", () => {
    const sk = {
      id: "sk", kind: "sketch" as const, plane: { origin: [0, 0, 0] as [number, number, number], xDir: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] },
      entities: [
        { id: "r1", type: "rect" as const, p1: [0, 0] as [number, number], p2: [10, 5] as [number, number], r: 0 },
        { id: "c1", type: "circle" as const, c: [30, 0] as [number, number], r: 2 },
      ],
      bind: { "e:r1:w": "L * 2", "e:c1:d": "L / 2", "e:ghost:w": "3" },
    };
    const doc = applyBindings({ variables: [{ name: "L", expr: "20" }], features: [sk] } as unknown as DocumentModel);
    const f = doc.features[0] as typeof sk;
    expect((f.entities[0] as { p2: number[] }).p2[0]).toBeCloseTo(40, 9);
    expect((f.entities[1] as { r: number }).r).toBeCloseTo(5, 9);
    const doc2 = applyBindings({ ...doc, variables: [{ name: "L", expr: "30" }] });
    expect(((doc2.features[0] as typeof sk).entities[0] as { p2: number[] }).p2[0]).toBeCloseTo(60, 9);
  });
});

describe("fixings and hinges: every part builds a valid solid", () => {
  const fixings = LIBRARY.filter((p) => p.category !== "pieces");
  const BASE = 100 * 100 * 30;
  for (const part of fixings) {
    it(`${part.label}`, () => {
      const v = vals(part.id);
      if (part.id === "hinge-pin") v.jeu = 0.4;
      else if ("jeu" in v) v.jeu = 0.2;
      if (part.id === "nut") v.S = 15;
      v.Z = 30;
      expect(partProblem(part.id, v)).toBeNull();
      const b = buildPart(part.id, v, [0, 0, 0], "f1");
      const isHinge = part.category === "charnieres";
      const base = isHinge ? [] : [box(100, 100, 30)];
      const doc = applyBindings({ variables: b.variables, features: [...base, ...b.features] } as unknown as DocumentModel);
      const res = run(doc.features).res;
      const bad = Object.entries(res.statuses).filter(([, s]) => !s.ok);
      expect(bad.map(([k, s]) => `${k}: ${s.message}`)).toEqual([]);
      expect(res.mesh!.watertight).toBe(true);
      const vol = res.mesh!.volume;
      const cuts = b.features.some((f) => f.kind === "primitive" && f.mode === "cut");
      const adds = b.features.some((f) => f.kind === "primitive" && f.mode === "union");
      if (!isHinge) {
        if (cuts && !adds) expect(vol).toBeLessThan(BASE - 0.5);
        if (adds && !cuts) expect(vol).toBeGreaterThan(BASE + 0.5);
      } else expect(vol).toBeGreaterThan(50);
    });
  }

  it("magnet pocket: exact volume with the clearance, and it follows the variable", () => {
    const v = { ...vals("magnet"), jeu: 0.2, Z: 30 };
    const b = buildPart("magnet", v, [0, 0, 0], "m1");
    let doc = applyBindings({ variables: b.variables, features: [box(100, 100, 30), ...b.features] } as unknown as DocumentModel);
    expect(run(doc.features).res.mesh!.volume).toBeCloseTo(BASE_VOL - Math.PI * 3.1 * 3.1 * 3, 1);
    doc = applyBindings({ ...doc, variables: doc.variables!.map((x) => (x.name === "m1_jeu" ? { ...x, expr: "0.4" } : x)) });
    expect(run(doc.features).res.mesh!.volume).toBeCloseTo(BASE_VOL - Math.PI * 3.2 * 3.2 * 3, 1);
  });

  it("hinge: knuckles of the two leaves never touch, and a zero clearance is refused", () => {
    const v = { ...vals("hinge-pin"), jeu: 0.4, Z: 0 };
    const b = buildPart("hinge-pin", v, [0, 0, 0], "h1");
    const doc = applyBindings({ variables: b.variables, features: b.features } as unknown as DocumentModel);
    const res = run(doc.features).res;
    expect(res.mesh!.watertight).toBe(true);
    expect(res.mesh!.bbox!.max[0] - res.mesh!.bbox!.min[0]).toBeCloseTo(5 * 6 + 4 * 0.4, 3);
    expect(partProblem("hinge-pin", { ...v, jeu: 0 })).toMatch(/jeu positif/);
  });
});
const BASE_VOL = 100 * 100 * 30;
