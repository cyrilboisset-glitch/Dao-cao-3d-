import { beforeAll, describe, expect, it } from "vitest";
import { box, cyl, initOC, run } from "./helpers";
import { THREAD_SPECS, specsForDiameter, threadSpec } from "../src/model/threads";
import { screwHoleDiameter } from "../src/model/profiles";
import { threadFeature } from "../src/model/rodparts";
import type { ThreadFeature } from "../src/model/types";

beforeAll(initOC);

describe("thread standards table", () => {
  it("unified sizes follow from the inch definition", () => {
    const k = threadSpec("1/4-20")!;
    expect(k.D).toBeCloseTo(6.35, 6); expect(k.pitch).toBeCloseTo(1.27, 6);
    const t = threadSpec("3/8-16")!;
    expect(t.D).toBeCloseTo(9.525, 6); expect(t.pitch).toBeCloseTo(1.5875, 6);
    expect(threadSpec("1/2-13")!.pitch).toBeCloseTo(1.9538, 4);
    expect(threadSpec("5/8-11")!.pitch).toBeCloseTo(2.3091, 4);
    expect(threadSpec("3/4-10")!.pitch).toBeCloseTo(2.54, 6);
  });
  it("metric first when two standards share a diameter; Tr sizes exist", () => {
    expect(specsForDiameter(10)[0].id).toBe("M10");
    expect(specsForDiameter(10).map((s) => s.id)).toContain("Tr10x2");
    expect(specsForDiameter(6.35)[0].id).toBe("1/4-20");
    expect(THREAD_SPECS.every((s) => s.pitch > 0 && s.D > s.pitch)).toBe(true);
  });
  it("tap drill = nominal − pitch for every family", () => {
    expect(screwHoleDiameter("1/4-20", "tap")).toBeCloseTo(5.08, 3);
    expect(screwHoleDiameter("Tr12x3", "tap")).toBeCloseTo(9, 3);
    expect(screwHoleDiameter("Tr12x3", "pass", 0.2)).toBeCloseTo(12.2, 3);
    expect(screwHoleDiameter("M5", "tap")).toBeCloseTo(4.2, 3);
  });
  it("the default thread on a 1/4\" rod is the tripod thread", () => {
    const f = threadFeature({ axis: "z", centre: [0, 0, 0], r: 3.175, min: 0, max: 15 }, null);
    expect(f.pitch).toBeCloseTo(1.27, 4);
  });
});

describe("wide thread profiles on a rod", () => {
  const rod = cyl(10, 24); // Ø20, z 0..24
  const base = (profile: ThreadFeature["profile"], pitch: number): ThreadFeature => ({ id: "t1", kind: "thread", point: [0, 0, 0], dir: [0, 0, 1], r: 10, pitch, length: 24, offset: 0, rodLen: 24, profile });
  const plain = Math.PI * 100 * 24;
  for (const [profile, pitch, area] of [["trap", 4, 0.25 * 16], ["acme", 4, 0], ["square", 4, 0.5 * 16 * 0.5]] as const) {
    it(`${profile} profile P${pitch}: valid, watertight, removes about the groove volume`, () => {
      const { res } = run([rod, base(profile, pitch)]);
      expect(res.statuses.t1.ok, res.statuses.t1.message).toBe(true);
      expect(res.mesh!.watertight).toBe(true);
      const removed = plain - res.mesh!.volume;
      expect(removed).toBeGreaterThan(0.3 * 0.5 * pitch * pitch * 24 / pitch * 2 * Math.PI * 7);
      expect(removed).toBeLessThan(Math.PI * (100 - (10 - 0.5 * pitch) ** 2) * 24);
      if (profile === "square") { // gap 0.5 P wide, depth 0.5 P, centroid radius R − 0.25 P
        const expected = area * 2 * Math.PI * (10 - 0.25 * pitch) * (24 / pitch);
        expect(removed / expected).toBeGreaterThan(0.85);
        expect(removed / expected).toBeLessThan(1.15);
      }
    }, 120000);
  }
});

describe("very coarse thread", () => {
  it("Ø30 rod with a 8 mm square pitch is valid and watertight", () => {
    const f: ThreadFeature = { id: "t1", kind: "thread", point: [0, 0, 0], dir: [0, 0, 1], r: 15, pitch: 8, length: 32, offset: 0, rodLen: 32, profile: "square" };
    const { res } = run([cyl(15, 32), f]);
    expect(res.statuses.t1.ok, res.statuses.t1.message).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
    expect(res.mesh!.volume).toBeLessThan(Math.PI * 225 * 32 - 100);
  }, 120000);
});

describe("wide thread in a tapped hole", () => {
  const hole = (size: string, depth: number) => ({ id: "h1", kind: "hole" as const, point: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], dia: screwHoleDiameter(size, "tap")!, depth, type: "simple" as const, cbDia: 10, cbDepth: 3, thread: { size, kind: "tap" as const, helical: true } });
  const plainOf = (h: ReturnType<typeof hole>) => ({ ...h, id: "h0", thread: undefined });
  for (const [size, depth] of [["1/4-20", 10], ["3/8-16", 12], ["Tr12x3", 12]] as const) {
    it(`${size} helical tapped hole is valid and cut deeper than the plain bore`, () => {
      const h = hole(size, depth);
      const a = run([box(40, 40, 20), plainOf(h)]).res;
      const b = run([box(40, 40, 20), h]).res;
      expect(b.statuses.h1.ok, b.statuses.h1.message).toBe(true);
      expect(b.mesh!.watertight).toBe(true);
      expect(b.mesh!.volume).toBeLessThan(a.mesh!.volume - 5);
    }, 120000);
  }
});

import { adaptThreadToHole, holeThreadInfo, tappedHoles } from "../src/model/pairing";
import type { Feature, HoleFeature } from "../src/model/types";

describe("thread that adapts to the hole", () => {
  const custom = (dia: number, pitch: number, profile: "iso" | "trap" | "acme" | "square" = "iso"): HoleFeature =>
    ({ id: "h1", kind: "hole", point: [0, 0, 20], normal: [0, 0, 1], dia, depth: 12, type: "simple", cbDia: 10, cbDepth: 3, thread: { size: "custom", kind: "tap", helical: true, pitch, profile } });

  it("a custom hole keeps its typed diameter as inner diameter; the nominal is hole + pitch", () => {
    const info = holeThreadInfo(custom(9, 2, "trap"))!;
    expect(info.D).toBeCloseTo(11, 6); expect(info.pitch).toBe(2); expect(info.profile).toBe("trap");
    expect(holeThreadInfo({ ...custom(9, 2), thread: undefined })).toBeNull();
    expect(holeThreadInfo(custom(9, 0))).toBeNull();
  });

  it("any hole diameter can be threaded: the groove goes outwards and removes more than the bore", () => {
    const h = custom(11, 2.5, "trap");
    const a = run([box(40, 40, 20), { ...h, id: "h0", thread: undefined }]).res;
    const b = run([box(40, 40, 20), h]).res;
    expect(b.statuses.h1.ok, b.statuses.h1.message).toBe(true);
    expect(b.mesh!.watertight).toBe(true);
    expect(b.mesh!.volume).toBeLessThan(a.mesh!.volume - 5);
    // nothing is cut beyond the nominal radius (11 + 2.5) / 2
    const R = (11 + 2.5) / 2;
    expect(b.mesh!.volume).toBeGreaterThan(40 * 40 * 20 - Math.PI * R * R * 12);
  }, 120000);

  it("a through custom hole is threaded over the whole thickness", () => {
    const a = run([box(40, 40, 20), { ...custom(11, 2.5), depth: null }]).res;
    const b = run([box(40, 40, 20), { ...custom(11, 2.5), depth: 20 }]).res;
    expect(a.statuses.h1.ok, a.statuses.h1.message).toBe(true);
    expect(a.mesh!.watertight).toBe(true);
    expect(a.mesh!.volume).toBeCloseTo(b.mesh!.volume, 0);
  }, 120000);

  it("the rod takes the hole's nominal diameter, pitch and profile; its cylinder is resized", () => {
    const rod = cyl(4, 20);
    const thread: Feature = { id: "t1", kind: "thread", point: [0, 0, 0], dir: [0, 0, 1], r: 4, pitch: 1, length: 20, offset: 0, rodLen: 20 };
    const hole = custom(9, 2, "trap");
    const r = adaptThreadToHole([rod, hole, thread], "t1", "h1");
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    const th = r.changed.find((f) => f.kind === "thread") as import("../src/model/types").ThreadFeature;
    const cy = r.changed.find((f) => f.kind === "primitive") as import("../src/model/types").PrimitiveFeature;
    expect(th.r).toBeCloseTo(5.5, 6); expect(th.pitch).toBe(2); expect(th.profile).toBe("trap"); expect(th.pair).toBe("h1");
    expect(cy.p.r).toBeCloseTo(5.5, 6);
    expect(r.warning).toBeUndefined();
  });

  it("a rod that is not a simple cylinder keeps its diameter and gets a warning", () => {
    const thread: Feature = { id: "t1", kind: "thread", point: [0, 0, 0], dir: [0, 0, 1], r: 4, pitch: 1, length: 20, offset: 0, rodLen: 20 };
    const r = adaptThreadToHole([box(10, 10, 10), custom(9, 2), thread], "t1", "h1");
    expect("error" in r).toBe(false);
    if ("error" in r) return;
    expect(r.changed).toHaveLength(1);
    expect(r.warning).toMatch(/cylindre simple/);
    expect(adaptThreadToHole([thread], "t1", "nope")).toEqual({ error: "Le filet ou le trou est introuvable." });
  });

  it("the paired screw and hole mate: rod nominal radius equals the hole's groove radius", () => {
    const hole = custom(9, 2, "trap");
    const rod = cyl(4, 20);
    const thread: Feature = { id: "t1", kind: "thread", point: [0, 0, 0], dir: [0, 0, 1], r: 4, pitch: 1, length: 20, offset: 0, rodLen: 20 };
    const r = adaptThreadToHole([rod, hole, thread], "t1", "h1");
    if ("error" in r) throw new Error(r.error);
    const feats = [r.changed[0], r.changed[1]];
    const { res } = run(feats);
    expect(res.statuses.t1.ok, res.statuses.t1.message).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
    const bb = res.mesh!.bbox!;
    expect(bb.max[0] - bb.min[0]).toBeCloseTo(11, 2); // rod nominal Ø = 9 + 2
    expect(tappedHoles([rod, hole, thread])).toHaveLength(1);
  }, 120000);
});

describe("rod measured on the mesh", () => {
  it("a thread radius off by a few thousandths still finds its cylinder", () => {
    const thread: Feature = { id: "t1", kind: "thread", point: [0, 0, 0.001], dir: [0, 0, 1], r: 3.9975, pitch: 1, length: 20, offset: 0, rodLen: 19.998 };
    const hole: HoleFeature = { id: "h1", kind: "hole", point: [0, 0, 20], normal: [0, 0, 1], dia: 9, depth: 12, type: "simple", cbDia: 10, cbDepth: 3, thread: { size: "custom", kind: "tap", helical: true, pitch: 2 } };
    const r = adaptThreadToHole([cyl(4, 20), hole, thread], "t1", "h1");
    if ("error" in r) throw new Error(r.error);
    expect(r.changed).toHaveLength(2);
  });
});
