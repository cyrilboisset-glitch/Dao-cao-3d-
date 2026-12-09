import { beforeAll, describe, expect, it } from "vitest";
import { initOC, OPT } from "./helpers";
import { Engine } from "../src/engine/engine";
import { defaultPrimitive } from "../src/model/doc";
import { ensureFont, measureText } from "../src/text/font";
import { fitText, wrap } from "../src/text/layout";
import { textTriangles, textZoneOfFace } from "../src/model/textface";
import type { Feature, MeshResult, TextFeature } from "../src/model/types";

let engine: Engine;
beforeAll(async () => { await initOC(); await ensureFont(); engine = new Engine(); });

const FINE = { tolerance: 0.05, angularTolerance: 0.2, detail: true };
function plate(w = 80, d = 30, h = 6): Feature {
  const b = defaultPrimitive("box", true); b.p = { w, d, h }; b.pos = [0, 0, 0]; return b;
}
const mesh = (fs: Feature[]): MeshResult => engine.compute({ features: fs }, FINE).mesh!;
const topFace = (m: MeshResult) => m.faces.findIndex((f) => f.type === "PLANE" && f.normal![2] > 0.99);
function textOn(m: MeshResult, over: Partial<TextFeature> = {}): TextFeature {
  const z = textZoneOfFace(m, topFace(m))!;
  return { id: "t1", kind: "text", text: "Hello", mode: "raised", region: z.region, depth: 1, margin: 2, rot: 0, align: "center", valign: "middle", lineSpacing: 1.15, letterSpacing: 0, auto: true, size: 8, ...over };
}

describe("mise en page automatique", () => {
  const meas = (t: string, s: number) => t.length * s * 0.5;
  it("coupe aux espaces et garde les retours à la ligne manuels", () => {
    expect(wrap("aa bb cc", 10, 12, meas, 0)).toEqual(["aa", "bb", "cc"]);
    expect(wrap("aa bb\ncc", 10, 100, meas, 0)).toEqual(["aa bb", "cc"]);
  });
  it("coupe un mot trop long par lettres", () => {
    const l = wrap("abcdefghij", 10, 22, meas, 0);
    expect(l.length).toBeGreaterThan(1);
    expect(l.join("")).toBe("abcdefghij");
  });
  it("choisit la plus grande taille qui tient, et plus petite quand le texte est plus long", () => {
    const o = { lineSpacing: 1.15, letterSpacing: 0 };
    const a = fitText("Bonjour", 60, 20, meas, o);
    const b = fitText("Bonjour tout le monde, voici une longue phrase", 60, 20, meas, o);
    expect(a.fits && b.fits).toBe(true);
    expect(b.size).toBeLessThan(a.size);
    expect(a.blockW).toBeLessThanOrEqual(60 + 1e-6);
    expect(a.blockH).toBeLessThanOrEqual(20 + 1e-6);
    // slightly larger would not fit
    const bigger = fitText("Bonjour", 60, 20, meas, o, a.size + 0.2);
    expect(bigger.fits).toBe(false);
  });
  it("signale un texte qui ne tient jamais", () => {
    expect(fitText("x".repeat(500), 20, 6, meas, { lineSpacing: 1.15, letterSpacing: 0 }).fits).toBe(false);
  });
});

describe("texte sur une face", () => {
  it("la zone d'un dessus rectangulaire est la face entière", () => {
    const m = mesh([plate()]);
    const z = textZoneOfFace(m, topFace(m))!;
    expect(z.region.w).toBeCloseTo(80, 2);
    expect(z.region.h).toBeCloseTo(30, 2);
    expect(z.region.o[2]).toBeCloseTo(6, 3);
    expect(z.fill).toBeGreaterThan(0.99);
  });
  it("en relief : ajoute du volume, reste dans la zone, étanche", async () => {
    const base = mesh([plate()]);
    const t = textOn(base);
    const r = engine.compute({ features: [plate(), t] }, FINE);
    expect(r.statuses.t1.ok).toBe(true);
    expect(r.statuses.t1.note).toMatch(/Taille/);
    const m = r.mesh!;
    expect(m.watertight).toBe(true);
    expect(m.volume).toBeGreaterThan(base.volume + 20);
    expect(m.volume).toBeLessThan(base.volume + 80 * 30 * 1);
    expect(m.bbox!.max[2]).toBeCloseTo(7, 2); // 6 + 1 mm de relief
    // le texte reste dans la marge de 2 mm : les lettres ne dépassent pas x ∈ [-38, 38]
    const tris = textTriangles(m, t);
    expect(tris.length).toBeGreaterThan(50);
    for (const ti of tris) for (let k = 0; k < 3; k++) {
      const i = m.indices[3 * ti + k] * 3;
      expect(Math.abs(m.vertices[i])).toBeLessThanOrEqual(38 + 0.01);
      expect(Math.abs(m.vertices[i + 1]), String(m.vertices[i + 1])).toBeLessThanOrEqual(13 + 0.01);
    }
  });
  it("gravé : retire du volume", () => {
    const base = mesh([plate()]);
    const t = textOn(base, { mode: "engraved", depth: 1 });
    const r = engine.compute({ features: [plate(), t] }, FINE);
    expect(r.statuses.t1.ok).toBe(true);
    expect(r.mesh!.volume).toBeLessThan(base.volume - 20);
    expect(r.mesh!.watertight).toBe(true);
    expect(r.mesh!.bbox!.max[2]).toBeCloseTo(6, 2);
  });
  it("une taille automatique plus grande remplit mieux une zone plus grande", () => {
    const small = textOn(mesh([plate(40, 15)]));
    const big = textOn(mesh([plate(80, 30)]));
    const a = engine.compute({ features: [plate(40, 15), small] }, FINE).statuses.t1.note!;
    const b = engine.compute({ features: [plate(80, 30), big] }, FINE).statuses.t1.note!;
    const sz = (s: string) => Number(s.match(/Taille ([\d.]+)/)![1]);
    expect(sz(b)).toBeGreaterThan(sz(a));
  });
  it("retour à la ligne automatique : un long texte passe sur plusieurs lignes", () => {
    const base = mesh([plate()]);
    const t = textOn(base, { text: "Atelier de Cyril : bois, métal et impression 3D" });
    const r = engine.compute({ features: [plate(), t] }, FINE);
    expect(r.statuses.t1.ok).toBe(true);
    expect(r.statuses.t1.note).toMatch(/[2-9] lignes/);
  });
  it("face verticale : le texte est lisible (axes) et épouse la face", () => {
    const base = mesh([plate()]);
    const fi = base.faces.findIndex((f) => f.type === "PLANE" && f.normal![1] < -0.99); // face avant (-Y)
    const z = textZoneOfFace(base, fi)!;
    expect(z.region.w).toBeCloseTo(80, 2);
    expect(z.region.h).toBeCloseTo(6, 2);
    // « droite » du texte vue de face = +X, « haut » = +Z
    expect(z.region.u[0]).toBeCloseTo(1, 6);
    expect(z.region.v[2]).toBeCloseTo(1, 6);
    const t = textOn(base, { region: z.region, text: "AB", margin: 0.5, depth: 0.8 });
    const r = engine.compute({ features: [plate(), t] }, FINE);
    expect(r.statuses.t1.ok).toBe(true);
    expect(r.mesh!.bbox!.min[1]).toBeCloseTo(-15.8, 2);
  });
  it("la rotation de 90° échange largeur et hauteur de la zone", () => {
    const base = mesh([plate(80, 30)]);
    const a = engine.compute({ features: [plate(80, 30), textOn(base, { rot: 0, text: "Hello" })] }, FINE).statuses.t1.note!;
    const b = engine.compute({ features: [plate(80, 30), textOn(base, { rot: 90, text: "Hello" })] }, FINE).statuses.t1.note!;
    expect(a).not.toBe(b);
  });
  it("erreurs claires : texte vide, zone trop petite, sans volume", () => {
    const base = mesh([plate()]);
    expect(engine.compute({ features: [plate(), textOn(base, { text: "  " })] }, FINE).statuses.t1.message).toMatch(/Saisissez/);
    expect(engine.compute({ features: [plate(), textOn(base, { margin: 20 })] }, FINE).statuses.t1.message).toMatch(/trop petite/);
    expect(engine.compute({ features: [textOn(base)] }, FINE).statuses.t1.message).toMatch(/volume/);
  });
  it("une taille fixe trop grande est refusée avec un message", () => {
    const base = mesh([plate()]);
    const r = engine.compute({ features: [plate(), textOn(base, { auto: false, size: 40 })] }, FINE);
    expect(r.statuses.t1.ok).toBe(false);
    expect(r.statuses.t1.message).toMatch(/ne tient pas/);
  });
  it("l'espacement des lettres élargit le texte", () => {
    const w0 = measureText("Hello", 10);
    expect(w0).toBeGreaterThan(20);
    const base = mesh([plate()]);
    const a = engine.compute({ features: [plate(), textOn(base, { letterSpacing: 0 })] }, FINE).statuses.t1.note!;
    const b = engine.compute({ features: [plate(), textOn(base, { letterSpacing: 0.2 })] }, FINE).statuses.t1;
    expect(b.ok).toBe(true);
    const sz = (s: string) => Number(s.match(/Taille ([\d.]+)/)![1]);
    expect(sz(b.note!)).toBeLessThanOrEqual(sz(a));
  });
  it("l'export STL contient le texte", () => {
    const base = mesh([plate()]);
    engine.compute({ features: [plate(), textOn(base)] }, FINE);
    const stl = engine.exportStl(0.05);
    expect(stl.watertight).toBe(true);
    expect(stl.triangles).toBeGreaterThan(base.triangles + 100);
  });
});
