import { beforeAll, describe, expect, it } from "vitest";
import { OPT, box, cyl, initOC } from "./helpers";
import { Engine } from "../src/engine/engine";
import { defaultPrimitive } from "../src/model/doc";
import { rodFace, roundFaceCentre, threadFeature } from "../src/model/rodparts";
import type { Feature, MeshResult } from "../src/model/types";

beforeAll(initOC);
const FINE = { tolerance: 0.05, angularTolerance: 0.2, detail: true };
const meshOf = (fs: Feature[], opt = FINE): MeshResult => new Engine().compute({ features: fs }, opt).mesh!;
const topFace = (m: MeshResult, axis = 2, sign = 1) => m.faces.findIndex((f) => f.type === "PLANE" && f.normal![axis] * sign > 0.9);

describe("centre d'une face ronde pour l'esquisse", () => {
  it("cylindre décentré : centre du cercle, au maillage fin comme au maillage grossier", () => {
    const c = cyl(5, 12); c.pos = [3, 4, 0];
    for (const opt of [FINE, { tolerance: 0.25, angularTolerance: 0.4, detail: true }, OPT]) {
      const m = meshOf([c], opt);
      const p = roundFaceCentre(m, topFace(m))!;
      expect(p[0]).toBeCloseTo(3, 1); expect(p[1]).toBeCloseTo(4, 1); expect(p[2]).toBeCloseTo(12, 3);
    }
  });
  it("cylindre couché sur X : le centre est dans le plan de la face", () => {
    const c = cyl(5, 12); c.axis = "x"; c.pos = [0, 2, 3];
    const m = meshOf([c]);
    const p = roundFaceCentre(m, topFace(m, 0))!;
    expect(p[0]).toBeCloseTo(12, 3); expect(p[1]).toBeCloseTo(2, 1); expect(p[2]).toBeCloseTo(3, 1);
  });
  it("bout d'une tige filetée : le filet mord le bord, le centre reste celui de l'axe", () => {
    const rod = cyl(2.5, 12); rod.pos = [7, -3, 0];
    const m0 = meshOf([rod]);
    const t = threadFeature(rodFace(m0, m0.faces.findIndex((f) => f.type === "CYLINDRE"))!, [7, -3, 11]);
    const m = meshOf([rod, t]);
    const p = roundFaceCentre(m, topFace(m));
    expect(p).not.toBeNull();
    expect(p![0]).toBeCloseTo(7, 1); expect(p![1]).toBeCloseTo(-3, 1);
  }, 120000);
  it("refuse un rectangle, un carré et un hexagone", () => {
    const b = meshOf([box(10, 10, 10)]);
    expect(roundFaceCentre(b, topFace(b))).toBeNull();
    const hex = defaultPrimitive("prism", true); hex.p = { r: 5, n: 6, h: 4 };
    const h = meshOf([hex]);
    expect(roundFaceCentre(h, topFace(h))).toBeNull();
    const plate = meshOf([box(40, 20, 5)]);
    expect(roundFaceCentre(plate, topFace(plate))).toBeNull();
  });
});
