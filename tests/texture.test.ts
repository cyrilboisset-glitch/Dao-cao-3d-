import { beforeAll, describe, expect, it } from "vitest";
import { initOC } from "./helpers";
import { Engine } from "../src/engine/engine";
import { defaultPrimitive } from "../src/model/doc";
import { TEXTURES, textureById, textureHeight } from "../src/model/texture";
import type { Feature, MeshResult, TexFaceRef, TextureFeature } from "../src/model/types";

let engine: Engine;
beforeAll(async () => { await initOC(); engine = new Engine(); });
const FINE = { tolerance: 0.05, angularTolerance: 0.2, detail: true };

describe("bibliothèque de textures", () => {
  it("23 textures, identifiants uniques", () => {
    expect(TEXTURES.length).toBe(23);
    expect(new Set(TEXTURES.map((t) => t.id)).size).toBe(23);
  });
  it("chaque texture reste dans [0, 1], est déterministe et se referme en s (période 1)", () => {
    for (const d of TEXTURES) {
      let lo = 1, hi = 0;
      for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
        const s = i / 40 + 0.0123, t = j / 20 + 0.0371;
        const v = textureHeight(d, s, t);
        expect(Number.isFinite(v), d.id).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1);
        expect(textureHeight(d, s + 1, t), `${d.id} périodique`).toBeCloseTo(v, 6);
        expect(textureHeight(d, s, t), d.id).toBe(v);
        lo = Math.min(lo, v); hi = Math.max(hi, v);
      }
      if (d.id !== "lisse") expect(hi - lo, `${d.id} a du relief`).toBeGreaterThan(0.3);
    }
  });
});

function box(w = 40, d = 40, h = 10): Feature { const b = defaultPrimitive("box", true); b.p = { w, d, h }; b.pos = [0, 0, 0]; return b; }
const mesh = (fs: Feature[]): MeshResult => engine.compute({ features: fs }, FINE).mesh!;
const refOf = (m: MeshResult, i: number): TexFaceRef => {
  const f = m.faces[i]; let best = f.triStart, ba = -1;
  for (let t = f.triStart; t < f.triStart + f.triCount; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[3 * t + k] * 3);
    const P = m.vertices;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const ar = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (ar > ba) { ba = ar; best = t; }
  }
  const [a, b, c] = [0, 1, 2].map((k) => m.indices[3 * best + k] * 3);
  const P = m.vertices;
  return { point: [(P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3], type: f.type };
};
const tex = (faces: TexFaceRef[], over: Partial<TextureFeature> = {}): TextureFeature => ({ id: "x1", kind: "texture", faces, tex: "brique", pitch: 10, depth: 1, mode: "relief", rot: 0, ...over });
const topFace = (m: MeshResult) => m.faces.findIndex((f) => f.type === "PLANE" && f.normal![2] > 0.99);

describe("texture en relief réel", () => {
  it("face plane en relief : volume en plus, hauteur max, étanche, reste dans l'emprise", () => {
    const m0 = mesh([box()]);
    const r = engine.compute({ features: [box(), tex([refOf(m0, topFace(m0))])] }, FINE);
    expect(r.statuses.x1.ok).toBe(true);
    const m = r.mesh!;
    expect(m.watertight).toBe(true);
    expect(m.volume).toBeGreaterThan(m0.volume + 40 * 40 * 0.2);
    expect(m.volume).toBeLessThan(m0.volume + 40 * 40 * 1);
    expect(m.bbox!.max[2]).toBeGreaterThan(10.5);
    expect(m.bbox!.max[2]).toBeLessThanOrEqual(11.0001);
    expect(m.bbox!.min[0]).toBeCloseTo(-20, 3);
    expect(m.bbox!.max[0]).toBeCloseTo(20, 3);
    expect(m.faces.length).toBe(m0.faces.length);
    // les plages de triangles restent contiguës et couvrent tout
    const tot = m.faces.reduce((s, f) => s + f.triCount, 0);
    expect(tot).toBe(m.triangles);
  });
  it("en creux : retire du volume et ne dépasse pas le dessus", () => {
    const m0 = mesh([box()]);
    const m = engine.compute({ features: [box(), tex([refOf(m0, topFace(m0))], { mode: "hollow" })] }, FINE).mesh!;
    expect(m.watertight).toBe(true);
    expect(m.volume).toBeLessThan(m0.volume - 40 * 40 * 0.2);
    expect(m.bbox!.max[2]).toBeCloseTo(10, 3);
  });
  it("toutes les faces d'un cube : bords nets, pièce étanche", () => {
    const m0 = mesh([box(30, 30, 30)]);
    const faces = m0.faces.map((_, i) => refOf(m0, i));
    const r = engine.compute({ features: [box(30, 30, 30), tex(faces, { tex: "moellons", pitch: 8, depth: 0.8 })] }, FINE);
    expect(r.statuses.x1.ok).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
    expect(r.mesh!.volume).toBeGreaterThan(m0.volume);
  });
  it("cylindre : le motif se referme autour sans fente, étanche", () => {
    const c = defaultPrimitive("cylinder", true); c.p = { r: 12, h: 30 }; c.pos = [0, 0, 0];
    const m0 = mesh([c]);
    const fi = m0.faces.findIndex((f) => f.type.startsWith("CYL"));
    const r = engine.compute({ features: [c, tex([refOf(m0, fi)], { tex: "bambou", pitch: 20, depth: 1.2 })] }, FINE);
    expect(r.statuses.x1.ok, r.statuses.x1.message).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
    expect(r.mesh!.bbox!.max[0]).toBeGreaterThan(12.2);
    expect(r.mesh!.bbox!.max[0]).toBeLessThan(13.3);
  });
  it("sphère : étanche", () => {
    const s = defaultPrimitive("sphere", true); s.p = { r: 15 }; s.pos = [0, 0, 0];
    const m0 = mesh([s]);
    const fi = m0.faces.findIndex((f) => f.type.startsWith("SPHER"));
    const r = engine.compute({ features: [s, tex([refOf(m0, fi)], { tex: "martele", pitch: 12, depth: 0.8 })] }, FINE);
    expect(r.statuses.x1.ok, r.statuses.x1.message).toBe(true);
    expect(r.mesh!.watertight).toBe(true);
  });
  it("l'export STL contient le relief", () => {
    const m0 = mesh([box()]);
    engine.compute({ features: [box(), tex([refOf(m0, topFace(m0))])] }, FINE);
    const stl = engine.exportStl(0.05);
    expect(stl.watertight).toBe(true);
    expect(stl.triangles).toBeGreaterThan(m0.triangles + 1000);
    expect(stl.bbox!.max[2]).toBeGreaterThan(10.5);
  });
  it("une surface trop grande pour la taille du motif est refusée avec un message", () => {
    const m0 = mesh([box(300, 300, 5)]);
    const r = engine.compute({ features: [box(300, 300, 5), tex([refOf(m0, topFace(m0))], { tex: "grain", pitch: 3, depth: 0.3 })] }, FINE);
    expect(r.statuses.x1.ok).toBe(false);
    expect(r.statuses.x1.message).toMatch(/trop grande/);
    expect(r.mesh!.watertight).toBe(true);
  });
  it("erreurs claires : face introuvable, sans volume, lisse = rien", () => {
    const m0 = mesh([box()]);
    const lost = engine.compute({ features: [box(), tex([{ point: [500, 500, 500], type: "PLANE" }])] }, FINE).statuses.x1;
    expect(lost.ok).toBe(false); expect(lost.message).toMatch(/face/);
    expect(engine.compute({ features: [tex([refOf(m0, 0)])] }, FINE).statuses.x1.message).toMatch(/volume/);
    const smooth = engine.compute({ features: [box(), tex([refOf(m0, topFace(m0))], { tex: "lisse" })] }, FINE);
    expect(smooth.mesh!.volume).toBeCloseTo(m0.volume, 3);
  });
  it("chaque texture donne une pièce étanche sur une face plane", () => {
    const m0 = mesh([box(30, 30, 8)]);
    for (const d of TEXTURES) {
      const r = engine.compute({ features: [box(30, 30, 8), tex([refOf(m0, topFace(m0))], { tex: d.id, pitch: Math.max(10, d.pitch / 2), depth: d.depth || 0.5 })] }, FINE);
      expect(r.statuses.x1.ok, `${d.id}: ${r.statuses.x1.message}`).toBe(true);
      expect(r.mesh!.watertight, d.id).toBe(true);
    }
  }, 240000);
  void textureById;
});
