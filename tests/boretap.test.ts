import { beforeAll, describe, expect, it } from "vitest";
import { initOC, OPT } from "./helpers";
import { Engine } from "../src/engine/engine";
import { defaultPrimitive } from "../src/model/doc";
import { boreFace, boreTapFeature } from "../src/model/rodparts";
import type { Feature, MeshResult } from "../src/model/types";

let engine: Engine;
beforeAll(async () => { await initOC(); engine = new Engine(); });

// a 40x40x20 block with a Ø9 hole cut by a cylinder primitive ("circle then remove material")
function part(through: boolean): Feature[] {
  const box = defaultPrimitive("box", true); box.p = { w: 40, d: 40, h: 20 }; box.pos = [0, 0, 0]; // the box is centred on pos in x and y
  const cyl = defaultPrimitive("cylinder", false); cyl.mode = "cut"; cyl.p = { r: 4.5, h: through ? 30 : 12 }; cyl.pos = [0, 0, through ? -5 : 8];
  return [box, cyl];
}
const mesh = async (fs: Feature[], opt = OPT): Promise<MeshResult> => engine.compute({ features: fs }, opt).mesh!;
const FINE = { tolerance: 0.05, angularTolerance: 0.2, detail: true }; // what the app uses
const faceOf = (m: MeshResult) => m.faces.findIndex((_, i) => boreFace(m, i));

describe("tarauder un trou existant", () => {
  it("détecte la paroi d'un trou borgne et ne prend pas un cylindre plein", async () => {
    const m = await mesh(part(false));
    const i = faceOf(m);
    expect(i).toBeGreaterThanOrEqual(0);
    const b = boreFace(m, i)!;
    expect(b.r).toBeCloseTo(4.5, 2);
    const f = boreTapFeature(m, b, null)!;
    expect(f.existing).toBe(true);
    expect(f.dia).toBe(9);
    expect(f.depth).toBe(12);
    expect(f.point[2]).toBeCloseTo(20, 2); // the mouth is on the top face
    expect(f.normal).toEqual([0, 0, 1]);
    const rod = defaultPrimitive("cylinder", true); rod.p = { r: 5, h: 10 };
    const m2 = await mesh([rod]);
    expect(m2.faces.some((_, k) => boreFace(m2, k))).toBe(false);
  }, 60000);
  it("la détection tient avec le maillage réel de l'application", async () => {
    const m = await mesh(part(false), FINE);
    const i = faceOf(m);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(boreFace(m, i)!.r).toBeCloseTo(4.5, 1);
  }, 60000);
  it("trou borgne : le filet est taillé sans percer, volume retiré entre le trou et le diamètre nominal", async () => {
    const base = part(false);
    const m = await mesh(base);
    const f = boreTapFeature(m, boreFace(m, faceOf(m))!, null)!;
    f.thread = { size: "custom", kind: "tap", helical: true, pitch: 2, profile: "iso", fitPos: "H" };
    const v0 = engine.compute({ features: base }, OPT).mesh!.volume, r1 = engine.compute({ features: [...base, f] }, OPT);
    expect(Object.values(r1.statuses).every((st) => st.ok)).toBe(true);
    const removed = v0 - r1.mesh!.volume;
    const band = Math.PI * (5.5 * 5.5 - 4.5 * 4.5) * 12;
    expect(removed).toBeGreaterThan(0.1 * band);
    expect(removed).toBeLessThan(band);
  }, 120000);
  it("trou traversant : détecté ouvert aux deux bouts, profondeur illimitée", async () => {
    const m = await mesh(part(true));
    const f = boreTapFeature(m, boreFace(m, faceOf(m))!, [0, 4.5, 18])!;
    expect(f.depth).toBeNull();
    expect(f.point[2]).toBeCloseTo(20, 2);
  }, 60000);
});
