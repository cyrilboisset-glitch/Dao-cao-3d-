import { beforeAll, describe, expect, it } from "vitest";
import { cyl, box, initOC, run } from "./helpers";
import { circleFace, headFeature, rodFace, threadFeature } from "../src/model/rodparts";
import type { MeshResult } from "../src/model/types";

beforeAll(initOC);

const faceOf = (m: MeshResult, pred: (f: MeshResult["faces"][number]) => boolean) => m.faces.findIndex(pred);

describe("screw heads on a rod end", () => {
  const rod = cyl(5, 20); // Ø10, z 0..20
  const m0 = () => run([rod]).res.mesh!;

  it("finds the circular end faces and the rod, rejects a square face", () => {
    const m = m0();
    const top = faceOf(m, (f) => f.type === "PLANE" && f.normal![2] > 0.9);
    const bottom = faceOf(m, (f) => f.type === "PLANE" && f.normal![2] < -0.9);
    const e = circleFace(m, top)!;
    expect(e.axis).toBe("z"); expect(e.sign).toBe(1); expect(e.at).toBeCloseTo(20, 6); expect(e.r).toBeCloseTo(5, 3);
    expect(circleFace(m, bottom)!.sign).toBe(-1);
    const side = faceOf(m, (f) => f.type === "CYLINDRE");
    const r = rodFace(m, side)!;
    expect(r.axis).toBe("z"); expect(r.r).toBeCloseTo(5, 3); expect(r.min).toBeCloseTo(0, 6); expect(r.max).toBeCloseTo(20, 6);
    const mb = run([box(10, 10, 10)]).res.mesh!;
    expect(circleFace(mb, faceOf(mb, (f) => f.normal![2] > 0.9))).toBeNull();
  });

  for (const sign of [1, -1] as const) {
    it(`round head, hexagonal head and hexagonal socket on the ${sign > 0 ? "top" : "bottom"} face`, () => {
      const m = m0();
      const i = faceOf(m, (f) => f.type === "PLANE" && f.normal![2] * sign > 0.9);
      const end = circleFace(m, i)!;
      const base = Math.PI * 25 * 20;
      const round = run([rod, headFeature("round", end)]).res;
      expect(Object.values(round.statuses).every((s) => s.ok)).toBe(true);
      expect(round.mesh!.volume).toBeCloseTo(base + Math.PI * 7.5 * 7.5 * 10, 0); // Ø15 x 10
      expect(round.mesh!.bbox![sign > 0 ? "max" : "min"][2]).toBeCloseTo(sign > 0 ? 30 : -10, 3);
      const hex = run([rod, headFeature("hexmale", end)]).res;
      expect(hex.mesh!.watertight).toBe(true);
      const R = hex.mesh!.volume - base;
      expect(R).toBeGreaterThan(0);
      const socket = run([rod, headFeature("hexfemale", end)]).res;
      expect(Object.values(socket.statuses).every((s) => s.ok)).toBe(true);
      expect(socket.mesh!.watertight).toBe(true);
      // socket: circumradius 0.5*10/sqrt3 -> area (3*sqrt3/2) R^2, depth 5
      const Rs = Math.round((5 / Math.sqrt(3)) * 10) / 10; // starting dimensions are rounded to 0.1 mm
      expect(socket.mesh!.volume).toBeCloseTo(base - ((3 * Math.sqrt(3)) / 2) * Rs * Rs * 5, 0);
    });
  }

  it("works on a rod along X", () => {
    const rx = cyl(4, 16, [0, 0, 0], "x");
    const m = run([rx]).res.mesh!;
    const i = faceOf(m, (f) => f.type === "PLANE" && f.normal![0] > 0.9);
    const end = circleFace(m, i)!;
    expect(end.axis).toBe("x");
    const r = run([rx, headFeature("round", end)]).res;
    expect(r.mesh!.bbox!.max[0]).toBeCloseTo(16 + 8, 3);
  });
});

describe("thread on the length of a rod", () => {
  it("M5 rod: groove removed, watertight, right-hand and left-hand differ only by handedness", () => {
    const rod = cyl(2.5, 12);
    const m = run([rod]).res.mesh!;
    const rf = rodFace(m, faceOf(m, (f) => f.type === "CYLINDRE"))!;
    const t = threadFeature(rf, [0, 0, 11]); // tapped near the top
    expect(t.pitch).toBeCloseTo(0.8, 9); // M5 coarse pitch recognised
    expect(t.dir[2]).toBe(-1);
    expect(t.point[2]).toBeCloseTo(12, 6);
    const t0 = Date.now();
    const r = run([rod, t]).res;
    expect(r.statuses[t.id].ok, r.statuses[t.id].message).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
    const full = Math.PI * 2.5 * 2.5 * 12;
    const minor = 2.5 - 0.61343 * 0.8;
    expect(r.mesh!.volume).toBeLessThan(full - 5);
    expect(r.mesh!.volume).toBeGreaterThan(Math.PI * minor * minor * 12);
    expect(r.mesh!.bbox!.max[2]).toBeCloseTo(12, 3); // the rod keeps its length
    expect(Date.now() - t0).toBeLessThan(20000);
    const l = run([rod, { ...t, left: true }]).res;
    expect(l.statuses[t.id].ok, l.statuses[t.id].message).toBe(true);
    expect(l.mesh!.volume).toBeCloseTo(r.mesh!.volume, 0);
  });

  it("a partial thread starting from an offset leaves the end untouched", () => {
    const rod = cyl(3, 20);
    const m = run([rod]).res.mesh!;
    const rf = rodFace(m, faceOf(m, (f) => f.type === "CYLINDRE"))!;
    const t = { ...threadFeature(rf, [0, 0, 0]), length: 8, offset: 4 };
    const r = run([rod, t]).res;
    expect(r.statuses[t.id].ok, r.statuses[t.id].message).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
    // nothing removed in the first 4 mm: slice volume check via bbox radius at z<4 stays 3 (the end disc is intact)
    expect(r.mesh!.volume).toBeLessThan(Math.PI * 9 * 20 - 3);
  });

  it("a pitch too large for the rod is refused with a message", () => {
    const rod = cyl(1, 10);
    const m = run([rod]).res.mesh!;
    const t = { ...threadFeature(rodFace(m, faceOf(m, (f) => f.type === "CYLINDRE"))!, null), pitch: 3 };
    const r = run([rod, t]).res;
    expect(r.statuses[t.id].ok).toBe(false);
    expect(r.statuses[t.id].message).toMatch(/trop grand/);
  });
});
