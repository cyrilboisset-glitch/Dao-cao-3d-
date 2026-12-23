import { beforeAll, describe, expect, it } from "vitest";
import { box, cone, cyl, hole, initOC, near, run } from "./helpers";
import { DECO_SHAPES, decoOutline, type DecoShape } from "../src/model/deco";
import { createDoc, defaultPrimitive, parseProject, PROJECT_FORMAT } from "../src/model/doc";
import { faceOfEdges } from "../src/model/textface";
import type { PocketFeature, PrimitiveFeature, Vec3 } from "../src/model/types";

beforeAll(initOC, 120000);

const deco = (shape: DecoShape, p: Partial<PrimitiveFeature["p"]> = {}): PrimitiveFeature => {
  const f = defaultPrimitive(shape, false);
  return { ...f, id: `d-${shape}`, p: { ...f.p, ...p } };
};
const pocket = (point: Vec3, o: Partial<PocketFeature> = {}): PocketFeature =>
  ({ id: "pk", kind: "pocket", face: { point, normal: [0, 0, 1] }, t: 2, bottom: 2, through: false, ...o });

describe("décorations de Noël", () => {
  for (const shape of DECO_SHAPES) {
    for (const size of [20, 40, 120]) {
      it(`${shape} de ${size} mm : volume étanche aux bonnes dimensions`, () => {
        const w = defaultPrimitive(shape, false).p.w;
        const f = deco(shape, { d: size, h: 4, ...(w ? { w: (w * size) / 40 } : {}) });
        const { res } = run([f]);
        expect(res.statuses[f.id]).toEqual({ ok: true });
        const m = res.mesh!;
        expect(m.watertight).toBe(true);
        expect(near(m.bbox!.max[2] - m.bbox!.min[2], 4)).toBe(true);
        const height = m.bbox!.max[1] - m.bbox!.min[1];
        if (shape === "star") expect(height).toBeGreaterThan(size * 0.85);
        else expect(height).toBeCloseTo(size, shape === "snowflake" ? -1 : 1);
        expect(m.volume).toBeGreaterThan(0);
      });
    }
  }

  it("refuse des valeurs impossibles avec un message", () => {
    expect(() => decoOutline("moon", 40, { w: 3 })).toThrow(/croissant/);
    expect(() => decoOutline("cane", 40, { w: 20 })).toThrow(/trop épaisse/);
    expect(() => decoOutline("snowflake", 40, { w: 20 })).toThrow(/trop larges/);
    expect(() => decoOutline("star", 40, { n: 2 })).toThrow(/branches/);
  });

  it("est conservée par l'export d'un projet", () => {
    const doc = { ...createDoc("x"), features: [deco("moon")] };
    const back = parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: 1, doc }));
    expect(back.features[0]).toEqual(doc.features[0]);
  });
});

describe("extrusion intérieure", () => {
  it("laisse des parois et un fond de l'épaisseur choisie", () => {
    const { res } = run([box(30, 20, 10), pocket([0, 0, 10])]);
    expect(res.statuses.pk).toEqual({ ok: true });
    expect(res.mesh!.watertight).toBe(true);
    expect(near(res.mesh!.volume, 30 * 20 * 10 - 26 * 16 * 8)).toBe(true);
  });

  it("traverse la pièce (emporte-pièce)", () => {
    const { res } = run([box(30, 20, 10), pocket([0, 0, 10], { through: true, t: 1.5 })]);
    expect(res.mesh!.watertight).toBe(true);
    expect(near(res.mesh!.volume, (30 * 20 - 27 * 17) * 10)).toBe(true);
    expect(near(res.mesh!.bbox!.max[2] - res.mesh!.bbox!.min[2], 10)).toBe(true);
  });

  it("donne une paroi ronde à un cylindre", () => {
    const { res } = run([cyl(10, 12), pocket([0, 0, 12])]);
    expect(near(res.mesh!.volume, Math.PI * 100 * 12 - Math.PI * 64 * 10, 1e-2)).toBe(true);
  });

  it("garde une paroi autour d'un trou de la face", () => {
    const base = run([box(30, 20, 10), hole([5, 0, 10], 6, null)]).res.mesh!;
    const { res } = run([box(30, 20, 10), hole([5, 0, 10], 6, null), pocket([0, 0, 10])]);
    expect(res.statuses.pk.ok).toBe(true);
    expect(res.mesh!.watertight).toBe(true);
    // removed: the inset rectangle minus a disc of radius 3 + 2, 8 mm deep
    expect(near(base.volume - res.mesh!.volume, (26 * 16 - Math.PI * 25) * 8, 1e-2)).toBe(true);
  });

  for (const shape of DECO_SHAPES) {
    it(`évide la forme « ${shape} » sans volume autour`, () => {
      const f = deco(shape, { d: 60, h: 8, ...(defaultPrimitive(shape, false).p.w ? { w: defaultPrimitive(shape, false).p.w! * 1.5 } : {}) });
      const solid = run([f]).res.mesh!;
      const top = solid.faces.find((x) => x.type === "PLANE" && x.normal![2] > 0.9)!;
      expect(top).toBeDefined();
      for (const through of [false, true]) {
        const { res } = run([f, pocket([0, 0, 8], { t: 1.2, through })]);
        expect(res.statuses.pk.message).toBeUndefined();
        expect(res.mesh!.watertight).toBe(true);
        expect(res.mesh!.volume).toBeLessThan(solid.volume * 0.95);
        // the outline is unchanged: the wall stays all around
        expect(near(res.mesh!.bbox!.max[0] - res.mesh!.bbox!.min[0], solid.bbox!.max[0] - solid.bbox!.min[0])).toBe(true);
      }
    });
  }

  it("refuse des parois plus épaisses que la forme, ou un fond trop épais", () => {
    expect(run([box(30, 20, 10), pocket([0, 0, 10], { t: 11 })]).res.statuses.pk.message).toMatch(/Parois trop épaisses/);
    expect(run([box(30, 20, 10), pocket([0, 0, 10], { bottom: 10 })]).res.statuses.pk.message).toMatch(/fond/i);
    expect(run([pocket([0, 0, 10])]).res.statuses.pk.ok).toBe(false);
  });

  it("prévient quand les côtés ne sont pas droits", () => {
    const { res } = run([cone(10, 14, 10), pocket([0, 0, 10])]);
    expect(res.statuses.pk.note).toMatch(/pas droits/);
  });

  it("retrouve la face du dessus à partir de ses bords", () => {
    const m = run([box(30, 20, 10)]).res.mesh!;
    const top = m.faces.findIndex((f) => f.normal![2] > 0.9);
    expect(faceOfEdges(m, [m.faces[top].edges[0]])).toBe(top);
    expect(faceOfEdges(m, m.faces[top].edges)).toBe(top);
    expect(faceOfEdges(m, [])).toBeNull();
    const bottom = m.faces.find((f) => f.normal![2] < -0.9)!;
    expect(faceOfEdges(m, [...m.faces[top].edges, bottom.edges[0]])).toBeNull();
  });
});
