import { describe, expect, it } from "vitest";
import { solveConstraints, pruneConstraints } from "../src/sketch/solver";
import type { Constraint, SketchEntity } from "../src/model/types";

const poly = (id: string, pts: [number, number][], closed = false): SketchEntity => ({ id, type: "poly", pts, closed, radii: pts.map(() => 0) });
const circ = (id: string, c: [number, number], r: number): SketchEntity => ({ id, type: "circle", c, r });
const P = (e: SketchEntity) => (e as Extract<SketchEntity, { type: "poly" }>).pts;
const near = (a: number, b: number, t = 1e-6) => Math.abs(a - b) < t;

describe("solver", () => {
  it("horizontal and vertical move the points as little as possible", () => {
    const e = poly("a", [[0, 0], [10, 2]]);
    const r = solveConstraints([e], [{ id: "c1", type: "horizontal", a: { e: "a", i: 0 } }]);
    expect(r.ok).toBe(true);
    const [p, q] = P(r.entities[0]);
    expect(near(p[1], q[1])).toBe(true);
    // symmetric minimum movement: each end moves by 1
    expect(near(p[1], 1) && near(q[1], 1)).toBe(true);
    expect(near(p[0], 0) && near(q[0], 10)).toBe(true);
    const v = solveConstraints([poly("a", [[0, 0], [2, 10]])], [{ id: "c", type: "vertical", a: { e: "a", i: 0 } }]);
    expect(near(P(v.entities[0])[0][0], P(v.entities[0])[1][0])).toBe(true);
  });

  it("makes a slightly crooked rectangle exact", () => {
    const e = poly("r", [[0, 0], [40.3, 0.4], [39.8, 20.2], [-0.2, 19.9]], true);
    const cons: Constraint[] = [
      { id: "1", type: "horizontal", a: { e: "r", i: 0 } },
      { id: "2", type: "vertical", a: { e: "r", i: 1 } },
      { id: "3", type: "horizontal", a: { e: "r", i: 2 } },
      { id: "4", type: "vertical", a: { e: "r", i: 3 } },
    ];
    const r = solveConstraints([e], cons);
    expect(r.ok).toBe(true);
    const p = P(r.entities[0]);
    expect(near(p[0][1], p[1][1]) && near(p[1][0], p[2][0]) && near(p[2][1], p[3][1]) && near(p[3][0], p[0][0])).toBe(true);
  });

  it("parallel, perpendicular, equal length", () => {
    const a = poly("a", [[0, 0], [10, 0]]);
    const b = poly("b", [[0, 5], [10, 6.5]]);
    const par = solveConstraints([a, b], [{ id: "c", type: "parallel", a: { e: "a", i: 0 }, b: { e: "b", i: 0 } }]);
    expect(par.ok).toBe(true);
    const [bp, bq] = P(par.entities[1]), [ap, aq] = P(par.entities[0]);
    expect(near((aq[0] - ap[0]) * (bq[1] - bp[1]) - (aq[1] - ap[1]) * (bq[0] - bp[0]), 0)).toBe(true);
    const perp = solveConstraints([a, poly("c", [[3, 3], [5, 9]])], [{ id: "c", type: "perpendicular", a: { e: "a", i: 0 }, b: { e: "c", i: 0 } }]);
    const [cp, cq] = P(perp.entities[1]), [pp, pq] = P(perp.entities[0]);
    expect(near((pq[0] - pp[0]) * (cq[0] - cp[0]) + (pq[1] - pp[1]) * (cq[1] - cp[1]), 0)).toBe(true);
    const eq = solveConstraints([a, poly("d", [[0, 0], [0, 4]])], [{ id: "c", type: "equal", a: { e: "a", i: 0 }, b: { e: "d", i: 0 } }]);
    const l = (e: SketchEntity) => Math.hypot(P(e)[1][0] - P(e)[0][0], P(e)[1][1] - P(e)[0][1]);
    expect(near(l(eq.entities[0]), l(eq.entities[1]))).toBe(true);
  });

  it("coincident joins two vertices, also a circle centre", () => {
    const a = poly("a", [[0, 0], [10, 0]]);
    const b = poly("b", [[10.5, 0.4], [20, 5]]);
    const r = solveConstraints([a, b], [{ id: "c", type: "coincident", a: { e: "a", i: 1 }, b: { e: "b", i: 0 } }]);
    expect(near(P(r.entities[0])[1][0], P(r.entities[1])[0][0]) && near(P(r.entities[0])[1][1], P(r.entities[1])[0][1])).toBe(true);
    const k = solveConstraints([a, circ("k", [10.2, 1], 3)], [{ id: "c", type: "coincident", a: { e: "a", i: 1 }, b: { e: "k", i: -1 } }]);
    const kc = (k.entities[1] as Extract<SketchEntity, { type: "circle" }>).c;
    expect(near(kc[0], P(k.entities[0])[1][0]) && near(kc[1], P(k.entities[0])[1][1])).toBe(true);
  });

  it("equal radius and tangent", () => {
    const r = solveConstraints([circ("a", [0, 0], 5), circ("b", [20, 0], 8)], [{ id: "c", type: "equalRadius", a: { e: "a", i: -1 }, b: { e: "b", i: -1 } }]);
    const [ca, cb] = r.entities as Extract<SketchEntity, { type: "circle" }>[];
    expect(near(ca.r, cb.r)).toBe(true);
    const t = solveConstraints([poly("l", [[-10, 6], [10, 6.4]]), circ("k", [0, 0], 5)], [{ id: "c", type: "tangent", a: { e: "l", i: 0 }, b: { e: "k", i: -1 } }]);
    const [l, k] = t.entities;
    const [p, q] = P(l);
    const kc = (k as Extract<SketchEntity, { type: "circle" }>).c; // the circle may move too
    const d = Math.abs((q[0] - p[0]) * (kc[1] - p[1]) - (q[1] - p[1]) * (kc[0] - p[0])) / Math.hypot(q[0] - p[0], q[1] - p[1]);
    expect(t.ok).toBe(true);
    expect(near(d, (k as Extract<SketchEntity, { type: "circle" }>).r, 1e-6)).toBe(true);
  });

  it("incompatible constraints are refused and nothing moves", () => {
    const e = poly("a", [[0, 0], [10, 3]]);
    const r = solveConstraints([e], [
      { id: "1", type: "horizontal", a: { e: "a", i: 0 } },
      { id: "2", type: "vertical", a: { e: "a", i: 0 } },
    ]);
    // horizontal + vertical would collapse the segment to a point
    expect(r.ok).toBe(false);
    expect(P(r.entities[0])).toEqual([[0, 0], [10, 3]]);
  });

  it("redundant but consistent constraints are fine", () => {
    const e = poly("a", [[0, 0], [10, 0.2]]);
    const c: Constraint[] = [{ id: "1", type: "horizontal", a: { e: "a", i: 0 } }, { id: "2", type: "horizontal", a: { e: "a", i: 0 } }];
    expect(solveConstraints([e], c).ok).toBe(true);
  });

  it("prunes constraints whose targets are gone", () => {
    const e = poly("a", [[0, 0], [10, 0]]);
    const c: Constraint[] = [
      { id: "1", type: "horizontal", a: { e: "a", i: 0 } },
      { id: "2", type: "horizontal", a: { e: "a", i: 5 } },
      { id: "3", type: "vertical", a: { e: "gone", i: 0 } },
    ];
    expect(pruneConstraints([e], c).map((x) => x.id)).toEqual(["1"]);
  });
});
