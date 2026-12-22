import { beforeAll, describe, expect, it } from "vitest";
import { makeBaseBox, makeCylinder, measureVolume, type Shape3D } from "replicad";
import { hole, initOC, near, run, OPT } from "./helpers";
import { meshShape, toBinaryStl } from "../src/engine/mesh";
import { solidFromMesh } from "../src/engine/meshsolid";
import { fastTopology } from "../src/engine/topology";
import { closeAndOrient, decodeMesh, encodeMesh, placeMesh, solidMeshFromStl, weld, MAX_SOLID_TRIANGLES } from "../src/model/meshdata";
import { parseStl } from "../src/model/stl";
import { createDoc, parseProject, PROJECT_FORMAT } from "../src/model/doc";
import type { MeshFeature } from "../src/model/types";

beforeAll(async () => { await initOC(); fastTopology(); }, 120000);

const stlOf = (shape: Shape3D) => parseStl(toBinaryStl(meshShape(shape, { ...OPT, detail: false })));
const feature = (shape: Shape3D, o: Partial<MeshFeature> = {}): MeshFeature =>
  ({ id: "m1", kind: "mesh", file: "piece.stl", data: solidMeshFromStl(stlOf(shape)).data, pos: [0, 0, 0], rot: [0, 0, 0], scale: 1, mode: "union", ...o });
const holed = () => makeBaseBox(20, 20, 10).cut(makeCylinder(4, 20, [3, 3, -5], [0, 0, 1])) as Shape3D;

describe("données d'un STL", () => {
  it("soude les sommets et retrouve le maillage après encodage", () => {
    const m = weld(stlOf(makeBaseBox(20, 20, 10)).positions);
    expect(m.vertices.length / 3).toBe(8);
    expect(m.triangles.length / 3).toBe(12);
    const back = decodeMesh(encodeMesh(m));
    expect(Array.from(back.vertices)).toEqual(Array.from(m.vertices));
    expect(Array.from(back.triangles)).toEqual(Array.from(m.triangles));
  });

  it("refuse un maillage ouvert", () => {
    const m = weld(stlOf(makeBaseBox(20, 20, 10)).positions);
    expect(() => closeAndOrient({ vertices: m.vertices, triangles: m.triangles.slice(3) })).toThrow(/pas fermé/);
  });

  it("remet à l'endroit des triangles retournés", () => {
    const stl = stlOf(makeBaseBox(20, 20, 10));
    const p = stl.positions;
    for (const t of [0, 5]) for (let k = 0; k < 3; k++) [p[t * 9 + 3 + k], p[t * 9 + 6 + k]] = [p[t * 9 + 6 + k], p[t * 9 + 3 + k]];
    const s = solidFromMesh(closeAndOrient(weld(p)))!;
    expect(near(measureVolume(s), 4000)).toBe(true);
  });

  it("refuse un fichier trop détaillé", () => {
    const stl = stlOf(makeBaseBox(2, 2, 2));
    expect(() => solidMeshFromStl({ ...stl, triangles: MAX_SOLID_TRIANGLES + 1 })).toThrow(/trop lourd/);
  });

  it("tourne, met à l'échelle et pose la pièce", () => {
    const m = placeMesh(weld(stlOf(makeBaseBox(20, 10, 4)).positions), { scale: 2, rot: [90, 0, 0], pos: [5, 6, 7] });
    const range = [0, 1, 2].map((a) => { const v = m.vertices.filter((_, i) => i % 3 === a); return [Math.min(...v), Math.max(...v)]; });
    expect(range).toEqual([[-15, 25], [2, 10], [7, 27]]);
  });
});

describe("volume à partir d'un STL", () => {
  it("réunit les triangles d'une même face plane", () => {
    const { res } = run([feature(makeBaseBox(20, 20, 10))]);
    expect(res.statuses.m1.ok).toBe(true);
    expect(res.mesh!.faces.length).toBe(6);
    expect(res.mesh!.edges.length).toBe(12);
    expect(res.mesh!.watertight).toBe(true);
    expect(near(res.mesh!.volume, 4000)).toBe(true);
  });

  it("garde les trous et accepte un perçage en plus", () => {
    const base = run([feature(holed())]).res.mesh!;
    const drilled = run([feature(holed()), hole([-5, -5, 10], 4, null)]).res;
    expect(Object.values(drilled.statuses).every((s) => s.ok)).toBe(true);
    expect(drilled.mesh!.watertight).toBe(true);
    expect(near(base.volume - drilled.mesh!.volume, Math.PI * 4 * 10, 1e-2)).toBe(true);
  });

  it("fonctionne tourné de travers", () => {
    const tilted = holed().rotate(27, [0, 0, 0], [1, 0.5, 0.3]) as Shape3D;
    const { res } = run([feature(tilted)]);
    expect(res.mesh!.watertight).toBe(true);
    // as many faces as when it is straight: the merging does not depend on the orientation
    expect(res.mesh!.faces.length).toBe(run([feature(holed())]).res.mesh!.faces.length);
  });

  it("ouvre deux corps séparés", () => {
    const two = makeBaseBox(10, 10, 10).fuse(makeBaseBox(10, 10, 10).translate(30, 0, 0)) as Shape3D;
    const { res } = run([feature(two)]);
    expect(res.mesh!.faces.length).toBe(12);
    expect(near(res.mesh!.volume, 2000)).toBe(true);
  });

  it("est conservé par l'export et le réimport d'un projet", () => {
    const doc = { ...createDoc("x"), features: [feature(makeBaseBox(5, 5, 5))] };
    const back = parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: 1, doc }));
    expect(back.features[0]).toEqual(doc.features[0]);
    const bad = { ...doc, features: [{ ...doc.features[0], scale: 0 }] };
    expect(() => parseProject(JSON.stringify({ format: PROJECT_FORMAT, version: 1, doc: bad }))).toThrow(/STL/);
  });
});
