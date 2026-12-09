import { beforeAll, describe, expect, it } from "vitest";
import { OPT, box, cyl, hole, initOC, pattern, run } from "./helpers";
import { moveProblem, withFeatures, createDoc } from "../src/model/doc";

beforeAll(initOC);
const PI = Math.PI;

describe("linear pattern", () => {
  it("repeats a through hole", () => {
    const plate = box(100, 20, 10, [0, 0, 0]); // x -50..50
    const h = hole([-40, 0, 10], 4, null);
    const { res } = run([plate, h, pattern(h, { count: 4, step: [20, 0, 0] })]);
    expect(res.statuses[Object.keys(res.statuses)[2]].ok).toBe(true);
    expect(res.mesh!.volume).toBeCloseTo(100 * 20 * 10 - 4 * PI * 4 * 10, 2);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("repeats an added shape", () => {
    const base = box(10, 10, 10, [0, 0, 0]);
    const peg = cyl(2, 5, [0, 0, 10]);
    const { res } = run([base, peg, pattern(peg, { count: 1 + 1, step: [0, 0, 0.0001] })]);
    // tiny step: still valid but nearly coincident copy: only checks it does not crash or break watertightness
    expect(res.mesh!.watertight).toBe(true);
  });
  it("refuses a zero step and a count below 2", () => {
    const a = box(10, 10, 10);
    const h = hole([0, 0, 10], 2, null);
    const r1 = run([a, h, pattern(h, { count: 3, step: [0, 0, 0] })]);
    expect(Object.values(r1.res.statuses)[2].ok).toBe(false);
    const r2 = run([a, h, pattern(h, { count: 1 })]);
    expect(Object.values(r2.res.statuses)[2].message).toMatch(/au moins 2/);
  });
});

describe("circular pattern", () => {
  it("6 holes evenly spaced around Z", () => {
    const disc = cyl(30, 10);
    const h = hole([20, 0, 10], 4, null);
    const { res } = run([disc, h, pattern(h, { type: "circular", count: 6 })]);
    expect(res.mesh!.volume).toBeCloseTo(PI * 900 * 10 - 6 * PI * 4 * 10, 1);
    expect(res.mesh!.watertight).toBe(true);
  });
  it("partial sweep: count copies from the original over `angle` degrees", () => {
    const disc = cyl(30, 10);
    const h = hole([20, 0, 10], 4, null);
    const { res } = run([disc, h, pattern(h, { type: "circular", count: 3, angle: 90 })]);
    expect(res.mesh!.volume).toBeCloseTo(PI * 900 * 10 - 3 * PI * 4 * 10, 1);
  });
});

describe("mirror", () => {
  it("mirrors an added shape across the YZ plane", () => {
    const base = box(10, 10, 10, [0, 0, 0]);
    const side = box(10, 10, 10, [20, 0, 0]);
    const m = pattern(side, { type: "mirror", mirrorAxis: "x", offset: 0 });
    const { res } = run([base, side, m]);
    expect(res.mesh!.volume).toBeCloseTo(3000, 2);
    expect(res.mesh!.bbox!.min[0]).toBeCloseTo(-25, 3);
    expect(res.mesh!.bbox!.max[0]).toBeCloseTo(25, 3);
  });
  it("mirror plane offset", () => {
    const base = box(10, 10, 10, [0, 0, 0]);
    const side = box(10, 10, 10, [0, 0, 20]);
    void side;
    const peg = box(4, 4, 4, [0, 0, 10]);
    const m = pattern(peg, { type: "mirror", mirrorAxis: "z", offset: 5 });
    const { res } = run([base, peg, m]);
    // mirrored across z=5 the peg (z 10..14) lands at z -4..0: touches the base only along a face
    expect(res.mesh!.bbox!.min[2]).toBeCloseTo(-4, 3);
  });
});

describe("dependencies", () => {
  it("a pattern whose source is gone is reported, not fatal", () => {
    const a = box(10, 10, 10);
    const h = hole([0, 0, 10], 2, null);
    const p = pattern(h);
    const { res } = run([a, p]);
    expect(Object.values(res.statuses)[1].ok).toBe(false);
    expect(res.mesh!.volume).toBeCloseTo(1000, 3);
  });
  it("cannot be moved before its source", () => {
    const a = box(10, 10, 10);
    const h = hole([0, 0, 10], 2, null);
    const p = pattern(h);
    const doc = withFeatures(createDoc(), [a, h, p]);
    expect(moveProblem(doc, p.id, 1)).toMatch(/après/);
    expect(moveProblem(doc, h.id, 2)).toMatch(/après/);
    expect(moveProblem(doc, a.id, 1)).toBeNull();
  });
});
void OPT;
