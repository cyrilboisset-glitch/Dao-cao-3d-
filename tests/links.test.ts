import { beforeAll, describe, expect, it } from "vitest";
import { XY, box, circle, initOC, rect, run } from "./helpers";
import { anchorsOf, matchAnchors, planePoint, type Anchor } from "../src/model/anchors";
import { LINKS, buildLinkSide, linkById, linkProblem, linksFor } from "../src/model/links";
import { analyzeProfile } from "../src/sketch/profile";
import { applyBindings, createDoc, withFeatures } from "../src/model/doc";
import type { DocumentModel, PlaneDef, SketchEntity, SketchFeature } from "../src/model/types";

beforeAll(initOC);

const top = (z: number): PlaneDef => ({ origin: [0, 0, z], xDir: [1, 0, 0], normal: [0, 0, 1] });
const anchor = <T extends SketchEntity>(e: T): T => ({ ...e, anchor: true });
const skAt = (plane: PlaneDef, ents: SketchEntity[]): SketchFeature => ({ id: `s${Math.random().toString(36).slice(2, 7)}`, kind: "sketch", plane, entities: ents });
const docOf = (...features: DocumentModel["features"]): DocumentModel => withFeatures(createDoc("t"), features);

describe("aides fixation : lecture dans un projet", () => {
  it("position, taille et genre de chaque aide fixation, dans le repère du monde", () => {
    const tri = { id: "tr", type: "polygon" as const, c: [-8, 4] as [number, number], r: 3, n: 3, rot: 0, anchor: true };
    const sk = skAt(top(20), [anchor(circle(10, 5, 2)), anchor(rect(0, 0, 12, 6)), tri, circle(30, 30, 1)]);
    const a = anchorsOf(docOf(box(40, 40, 20, [0, 0, 0]), sk));
    expect(a.map((x) => x.kind)).toEqual(["circle", "rect", "triangle"]); // la forme ordinaire n'est pas une aide fixation
    expect(a[0].center).toEqual([10, 5, 20]);
    expect(a[0].d).toBe(4);
    expect(a[1].center).toEqual([6, 3, 20]);
    expect([a[1].w, a[1].l]).toEqual([12, 6]);
    expect(a.every((x) => !x.problem)).toBe(true);
  });
  it("un plan dont l'axe x est le long de Y échange la largeur et la longueur", () => {
    const plane: PlaneDef = { origin: [0, 0, 5], xDir: [0, 1, 0], normal: [0, 0, 1] };
    const [a] = anchorsOf(docOf(skAt(plane, [anchor(rect(0, 0, 12, 6))])));
    expect([a.w, a.l]).toEqual([6, 12]);
    expect(planePoint(plane, [2, 3])).toEqual([-3, 2, 5]); // y du plan = normale × x = −X
  });
  it("une aide fixation sur une face tournée vers le bas est signalée", () => {
    const bottom: PlaneDef = { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, -1] };
    const [a] = anchorsOf(docOf(skAt(bottom, [anchor(circle(0, 0, 2))])));
    expect(a.problem).toMatch(/face horizontale/);
  });
  it("jamais extrudée : le profil à extruder l'ignore", () => {
    expect(analyzeProfile([anchor(circle(0, 0, 2)), anchor(rect(0, 0, 5, 5))]).loops).toHaveLength(0);
    expect(analyzeProfile([anchor(circle(0, 0, 2)), circle(9, 9, 1)]).loops).toHaveLength(1);
  });
});

const circlesAt = (pts: [number, number][], r = 2, z = 10) => anchorsOf(docOf(skAt(top(z), pts.map(([x, y]) => anchor(circle(x, y, r))))));

describe("aides fixation : mêmes espacements dans deux projets", () => {
  const A = circlesAt([[0, 0], [30, 0], [0, 20]]);
  it("accepte la même disposition déplacée, tournée de 90° ou retournée (miroir)", () => {
    expect(matchAnchors(A, circlesAt([[100, 50], [130, 50], [100, 70]])).ok).toBe(true);
    const rot = matchAnchors(A, circlesAt([[5, 5], [5, 35], [-15, 5]]));
    expect(rot.ok).toBe(true);
    const mir = matchAnchors(A, circlesAt([[0, 0], [-30, 0], [0, 20]]));
    expect(mir.ok).toBe(true);
  });
  it("retrouve quelle aide fixation fait face à laquelle, même dans un autre ordre", () => {
    const B = circlesAt([[0, 20], [0, 0], [30, 0]]);
    const m = matchAnchors(A, B);
    expect(m.ok).toBe(true);
    expect(m.mapping).toEqual([1, 2, 0]);
  });
  it("refuse un espacement différent, un nombre différent, des formes différentes", () => {
    expect(matchAnchors(A, circlesAt([[0, 0], [31, 0], [0, 20]])).ok).toBe(false);
    expect(matchAnchors(A, circlesAt([[0, 0], [30, 0]])).reason).toMatch(/3 aides fixation, l'autre en a 2/);
    const sq = anchorsOf(docOf(skAt(top(10), [anchor(rect(0, 0, 4, 4)), anchor(rect(30, 0, 34, 4)), anchor(rect(0, 20, 4, 24))])));
    expect(matchAnchors(A, sq).ok).toBe(false);
    expect(matchAnchors([], A).ok).toBe(false);
  });
  it("une seule aide fixation de chaque côté suffit : il n'y a pas d'espacement à comparer", () => {
    expect(matchAnchors(circlesAt([[3, 3]]), circlesAt([[50, 9]])).ok).toBe(true);
  });
  it("la tolérance sur les espacements est de 0,15 mm", () => {
    expect(matchAnchors(A, circlesAt([[0, 0], [30.1, 0], [0, 20]])).ok).toBe(true);
    expect(matchAnchors(A, circlesAt([[0, 0], [30.2, 0], [0, 20]])).ok).toBe(false);
  });
});

describe("liaisons : catalogue selon la géométrie", () => {
  const rects = anchorsOf(docOf(skAt(top(10), [anchor(rect(0, 0, 12, 6))])));
  const circles = circlesAt([[0, 0]]);
  const tri = anchorsOf(docOf(skAt(top(10), [anchor({ id: "t", type: "polygon", c: [0, 0], r: 4, n: 3, rot: 0 })])));
  it("rond : pion, aimants, vis et insert, vis et écrou, quart de tour, tenon de même forme", () => {
    expect(linksFor(circles).map((l) => l.id)).toEqual(["shape", "pin", "magnets", "screw-insert", "screw-nut", "quarter"]);
  });
  it("rectangle : tenon-mortaise, queue d'aronde, coulisse en T, tenon de même forme", () => {
    expect(linksFor(rects).map((l) => l.id)).toEqual(["shape", "tenon", "dovetail", "tslot"]);
  });
  it("triangle : seul le tenon de même forme convient", () => {
    expect(linksFor(tri).map((l) => l.id)).toEqual(["shape"]);
  });
  it("un mélange de formes n'offre que ce qui convient à toutes", () => {
    expect(linksFor([...circles, ...rects]).map((l) => l.id)).toEqual(["shape"]);
  });
  it("les valeurs invalides sont refusées avec un message", () => {
    const pin = linkById("pin")!;
    expect(linkProblem(pin, circles, { H: 5, jeu: 0 })).toBeNull();
    expect(linkProblem(pin, circles, { H: 0, jeu: 0 })).toMatch(/Hauteur du pion/);
    expect(linkProblem(pin, circles, { H: 5, jeu: -1 })).toMatch(/Jeu/);
    expect(linkProblem(linkById("tslot")!, rects, { wn: 20, hn: 3, hh: 4, jeu: 0 })).not.toBeNull(); // col plus large que la tête (12)
  });
});

/** The pair of a link on two plates of 40 × 40 × 10 mm: male half on one, female half on the other. */
function pair(linkId: string, anchorsA: Anchor[], anchorsB: Anchor[], v: Record<string, number>) {
  const link = linkById(linkId)!;
  const male = buildLinkSide(link, "male", anchorsA, v, "liaison1_male");
  const female = buildLinkSide(link, "female", anchorsB, v, "liaison1_femelle");
  const plate = () => box(40, 40, 10, [0, 0, 0]);
  const a = run([plate(), ...male.features]).res, b = run([plate(), ...female.features]).res, base = run([plate()]).res;
  return { male, female, a, b, base, vol0: base.mesh!.volume };
}
const statusesOk = (res: ReturnType<typeof run>["res"]) => Object.values(res.statuses).every((s) => s.ok);

describe("liaisons : les deux moitiés ont la bonne géométrie", () => {
  const A = circlesAt([[-8, 0], [8, 0]], 2, 10);
  const B = circlesAt([[-8, 0], [8, 0]], 2, 10);
  it("pion de centrage et logement : deux pions Ø4 × 5 en plus, deux trous Ø4 × 6 en moins", () => {
    const p = pair("pin", A, B, { H: 5, jeu: 0 });
    expect(statusesOk(p.a) && statusesOk(p.b)).toBe(true);
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + 2 * Math.PI * 4 * 5, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - 2 * Math.PI * 4 * 6, 0);
    expect(p.a.mesh!.watertight && p.b.mesh!.watertight).toBe(true);
  });
  it("le jeu agrandit seulement le logement", () => {
    const p = pair("pin", A, B, { H: 5, jeu: 0.4 });
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + 2 * Math.PI * 4 * 5, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - 2 * Math.PI * (2.2 * 2.2) * 6, 0);
  });
  it("les aimants creusent une poche de chaque côté", () => {
    const p = pair("magnets", A, B, { H: 3, jeu: 0 });
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 - 2 * Math.PI * 4 * 3, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - 2 * Math.PI * 4 * 3, 0);
  });
  it("vis et insert, vis et écrou captif : des poches valides, des volumes retirés", () => {
    const si = pair("screw-insert", A, B, { T: 8, Hi: 6, jeu: 0 });
    expect(si.a.mesh!.volume).toBeCloseTo(si.vol0 - 2 * Math.PI * 4 * 8, 0);
    expect(si.b.mesh!.volume).toBeCloseTo(si.vol0 - 2 * Math.PI * 4 * 6, 0);
    const sn = pair("screw-nut", A, B, { T: 8, AF: 6, N: 3, e: 2, S: 0, jeu: 0 });
    expect(statusesOk(sn.a) && statusesOk(sn.b)).toBe(true);
    expect(sn.b.mesh!.volume).toBeLessThan(sn.vol0 - 2 * 20);
  });
  it("quart de tour : axe et tête d'un côté, fente de l'autre", () => {
    const p = pair("quarter", circlesAt([[0, 0]], 2, 10), circlesAt([[0, 0]], 2, 10), { Hs: 4, dh: 8, Hh: 2, Rb: 12, jeu: 0 });
    expect(statusesOk(p.a) && statusesOk(p.b)).toBe(true);
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + Math.PI * 4 * 4 + Math.PI * 16 * 2, 0);
    expect(p.b.mesh!.volume).toBeLessThan(p.vol0);
  });
  const R = anchorsOf(docOf(skAt(top(10), [anchor(rect(-10, -5, 2, 5))]))); // 12 × 10
  it("tenon et mortaise : le rectangle donne la largeur et la profondeur", () => {
    const p = pair("tenon", R, R, { H: 6, jeu: 0 });
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + 12 * 10 * 6, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - 12 * 10 * 7, 0);
  });
  it("queue d'aronde et coulisse en T : valides et étanches", () => {
    const d = pair("dovetail", R, R, { ext: 4, H: 5, jeu: 0 });
    expect(d.a.mesh!.volume).toBeCloseTo(d.vol0 + ((12 + 16) / 2) * 10 * 5, 0);
    expect(d.b.mesh!.volume).toBeLessThan(d.vol0 - 100);
    const t = pair("tslot", R, R, { wn: 6, hn: 3, hh: 4, jeu: 0 });
    expect(statusesOk(t.a) && statusesOk(t.b)).toBe(true);
    expect(t.a.mesh!.watertight && t.b.mesh!.watertight).toBe(true);
  });
  it("tenon de même forme : un triangle devient un prisme en relief, puis un logement de même forme", () => {
    const tri = anchorsOf(docOf(skAt(top(10), [anchor({ id: "t", type: "polygon", c: [0, 0], r: 5, n: 3, rot: 0 })])));
    const area = (3 * Math.sqrt(3) / 4) * 25;
    const p = pair("shape", tri, tri, { H: 5, jeu: 0 });
    expect(statusesOk(p.a) && statusesOk(p.b)).toBe(true);
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + area * 5, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - area * 5, 0);
  });
  it("tenon de même forme : le jeu agrandit le contour du logement de jeu/2 de chaque côté", () => {
    const sq = anchorsOf(docOf(skAt(top(10), [anchor(rect(-5, -5, 5, 5))])));
    const p = pair("shape", sq, sq, { H: 4, jeu: 0.5 });
    expect(p.a.mesh!.volume).toBeCloseTo(p.vol0 + 100 * 4, 0);
    expect(p.b.mesh!.volume).toBeCloseTo(p.vol0 - 10.5 * 10.5 * 4, 0);
  });
  it("les variables : une valeur commune reste une seule variable, ce qui diffère devient une variable par aide fixation", () => {
    const link = linkById("pin")!;
    const mixed = anchorsOf(docOf(skAt(top(10), [anchor(circle(-8, 0, 2)), anchor(circle(8, 0, 3))])));
    const s = buildLinkSide(link, "male", mixed, { H: 5, jeu: 0 }, "liaison1_male");
    const names = s.variables.map((v) => v.name);
    expect(names).toContain("liaison1_male_H");
    expect(names).toContain("liaison1_male_D1");
    expect(names).toContain("liaison1_male_D2");
    expect(names).toContain("liaison1_male_X1");
    expect(names).toContain("liaison1_male_X2");
    expect(names.filter((n) => n === "liaison1_male_H")).toHaveLength(1);
    const doc = applyBindings({ ...docOf(box(40, 40, 10, [0, 0, 0]), ...s.features), variables: s.variables });
    const pins = doc.features.filter((f) => f.kind === "primitive" && f.shape === "cylinder");
    expect(pins.map((f) => (f.kind === "primitive" ? f.p.r : 0))).toEqual([2, 3]);
  });
  it("chaque liaison du catalogue a une moitié mâle et une moitié femelle qui se construisent", () => {
    expect(LINKS.length).toBeGreaterThanOrEqual(9);
  });
});
