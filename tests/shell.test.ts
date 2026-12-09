import { beforeAll, describe, expect, it } from "vitest";
import { box, cyl, initOC, run, shell } from "./helpers";

beforeAll(initOC);

describe("shell", () => {
  it("opens the top of a box: walls t thick, volume exact", () => {
    // box 40 x 30 x 20 centred on XY, z 0..20
    const { res } = run([box(40, 30, 20), shell([{ point: [0, 0, 20], normal: [0, 0, 1] }], 2)]);
    expect(Object.values(res.statuses).every((s) => s.ok)).toBe(true);
    expect(res.mesh!.volume).toBeCloseTo(40 * 30 * 20 - 36 * 26 * 18, 2);
    expect(res.mesh!.watertight).toBe(true);
    expect(res.mesh!.bbox!.max[2]).toBeCloseTo(20, 3); // grows inwards, outer size unchanged
    expect(res.mesh!.bbox!.max[0]).toBeCloseTo(20, 3);
  });
  it("two opposite faces open: a tube-like frame", () => {
    const { res } = run([box(40, 30, 20), shell([{ point: [0, 0, 20], normal: [0, 0, 1] }, { point: [0, 0, 0], normal: [0, 0, -1] }], 2)]);
    expect(res.mesh!.volume).toBeCloseTo(40 * 30 * 20 - 36 * 26 * 20, 2);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("cylinder cup", () => {
    const { res } = run([cyl(10, 20), shell([{ point: [0, 0, 20], normal: [0, 0, 1] }], 2)]);
    expect(res.mesh!.volume).toBeCloseTo(Math.PI * 100 * 20 - Math.PI * 64 * 18, 1);
  });
  it("too thick is refused and the part is kept", () => {
    const { res } = run([box(10, 10, 10), shell([{ point: [0, 0, 10], normal: [0, 0, 1] }], 8)]);
    expect(Object.values(res.statuses)[1].ok).toBe(false);
    expect(res.mesh!.volume).toBeCloseTo(1000, 3);
  });
  it("no face / a face that does not exist is reported", () => {
    const a = run([box(10, 10, 10), shell([], 1)]);
    expect(Object.values(a.res.statuses)[1].message).toMatch(/au moins une face/);
    const b = run([box(10, 10, 10), shell([{ point: [0, 0, 50], normal: [0, 0, 1] }], 1)]);
    expect(Object.values(b.res.statuses)[1].message).toMatch(/n'existe plus/);
  });
});
