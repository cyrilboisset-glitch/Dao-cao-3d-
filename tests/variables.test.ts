import { describe, expect, it } from "vitest";
import { evaluate, usedNames } from "../src/model/expr";
import { moveProblem, applyBindings, createDoc, defaultExtrude, defaultPrimitive, parseProject, serializeProject, variableProblem, variableValues, withFeatures } from "../src/model/doc";

describe("expressions", () => {
  it("arithmetic and precedence", () => {
    expect(evaluate("2+3*4", {})).toBe(14);
    expect(evaluate("(2+3)*4", {})).toBe(20);
    expect(evaluate("2^3^2", {})).toBe(512);
    expect(evaluate("-3+5", {})).toBe(2);
    expect(evaluate("10/4", {})).toBe(2.5);
  });
  it("decimal comma, variables, functions", () => {
    expect(evaluate("1,5*2", {})).toBe(3);
    expect(evaluate("largeur/4+1", { largeur: 40 })).toBe(11);
    expect(evaluate("max(3;7;5)", {})).toBe(7);
    expect(evaluate("sqrt(16)+abs(-2)", {})).toBe(6);
    expect(evaluate("cos(60)", {})).toBeCloseTo(0.5, 12);
    expect(evaluate("2*pi", {})).toBeCloseTo(6.283185307, 8);
  });
  it("clear errors", () => {
    expect(() => evaluate("1/0", {})).toThrow(/zéro/);
    expect(() => evaluate("x+1", {})).toThrow(/Variable inconnue : x/);
    expect(() => evaluate("(1+2", {})).toThrow(/Parenthèse/);
    expect(() => evaluate("2 $ 3", {})).toThrow(/inattendu/);
    expect(() => evaluate("", {})).toThrow();
    expect(() => evaluate("foo(1)", {})).toThrow(/inconnue/);
  });
  it("lists the names an expression uses", () => {
    expect(usedNames("a*2+max(b;pi)").sort()).toEqual(["a", "b"]);
  });
});

describe("variables in a document", () => {
  const box = defaultPrimitive("box", false);
  const base = withFeatures({ ...createDoc(), variables: [{ name: "largeur", expr: "40" }, { name: "moitie", expr: "largeur/2" }] }, [{ ...box, bind: { "p.w": "moitie+5" } }]);
  it("evaluates in order", () => {
    expect(variableValues(base).values).toEqual({ largeur: 40, moitie: 20 });
  });
  it("applies bindings to the stored numbers", () => {
    const d = applyBindings(base);
    const f = d.features[0];
    expect(f.kind === "primitive" && f.p.w).toBe(25);
    const d2 = applyBindings({ ...d, variables: [{ name: "largeur", expr: "100" }, { name: "moitie", expr: "largeur/2" }] });
    const f2 = d2.features[0];
    expect(f2.kind === "primitive" && f2.p.w).toBe(55);
  });
  it("cylinder diameter binds to twice the radius", () => {
    const cyl = defaultPrimitive("cylinder", false);
    const d = applyBindings(withFeatures({ ...createDoc(), variables: [{ name: "dia", expr: "12" }] }, [{ ...cyl, bind: { "p.r": "dia" } }]));
    const f = d.features[0];
    expect(f.kind === "primitive" && f.p.r).toBe(6);
  });
  it("a broken binding keeps the last value", () => {
    const d = applyBindings(withFeatures({ ...createDoc(), variables: [] }, [{ ...box, bind: { "p.w": "inconnue*2" } }]));
    const f = d.features[0];
    expect(f.kind === "primitive" && f.p.w).toBe(30);
  });
  it("binds an extrusion length", () => {
    const e = { ...defaultExtrude("s1"), bind: { dist: "largeur/8" } };
    const d = applyBindings(withFeatures({ ...createDoc(), variables: [{ name: "largeur", expr: "40" }] }, [e]));
    const f = d.features[0];
    expect(f.kind === "extrude" && f.dist).toBe(5);
  });
  it("refuses bad names", () => {
    expect(variableProblem([{ name: "1a", expr: "1" }])).toMatch(/invalide/);
    expect(variableProblem([{ name: "a b", expr: "1" }])).toMatch(/invalide/);
    expect(variableProblem([{ name: "max", expr: "1" }])).toMatch(/réservé/);
    expect(variableProblem([{ name: "a", expr: "1" }, { name: "a", expr: "2" }])).toMatch(/deux fois/);
    expect(variableProblem([{ name: "épaisseur", expr: "1" }])).toBeNull();
  });
  it("survives export and import; rejects damaged variables", () => {
    const back = parseProject(serializeProject(base));
    expect(back.variables).toEqual(base.variables);
    expect(back.features[0].bind).toEqual({ "p.w": "moitie+5" });
    const bad = JSON.parse(serializeProject(base));
    bad.doc.variables = [{ name: "x y", expr: "1" }];
    expect(() => parseProject(JSON.stringify(bad))).toThrow(/Variables/);
  });
});

describe("operation order", () => {
  const sk = { id: "s1", kind: "sketch" as const, plane: { origin: [0, 0, 0] as [number, number, number], xDir: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] }, entities: [] };
  const ex = { ...defaultExtrude("s1"), id: "e1" };
  const box = { ...defaultPrimitive("box", false), id: "b1" };
  const doc = withFeatures(createDoc(), [box, sk, ex]);
  it("lets free operations move", () => {
    expect(moveProblem(doc, "b1", 1)).toBeNull();
    expect(moveProblem(doc, "b1", 2)).toBeNull();
  });
  it("keeps an extrusion after its sketch", () => {
    expect(moveProblem(doc, "e1", 1)).toMatch(/après son esquisse/);
    expect(moveProblem(doc, "s1", 2)).toMatch(/après son esquisse/);
  });
  it("refuses out-of-range or no-op moves", () => {
    expect(moveProblem(doc, "b1", 0)).not.toBeNull();
    expect(moveProblem(doc, "b1", 3)).not.toBeNull();
    expect(moveProblem(doc, "zz", 0)).not.toBeNull();
  });
});

import { screwHoleDiameter } from "../src/model/profiles";
describe("screw presets", () => {
  it("tapped = nominal − coarse pitch, passage = nominal, clearance added", () => {
    expect(screwHoleDiameter("M3", "tap")).toBe(2.5);
    expect(screwHoleDiameter("M4", "tap")).toBe(3.3);
    expect(screwHoleDiameter("M5", "tap")).toBe(4.2);
    expect(screwHoleDiameter("M6", "tap")).toBe(5);
    expect(screwHoleDiameter("M8", "tap")).toBe(6.75);
    expect(screwHoleDiameter("M5", "pass")).toBe(5);
    expect(screwHoleDiameter("M5", "pass", 0.2)).toBe(5.2);
    expect(screwHoleDiameter("M7", "pass")).toBeNull();
  });
});
