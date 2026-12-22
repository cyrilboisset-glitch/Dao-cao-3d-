// replicad lists the edges and faces of a shape by comparing every item with all the previous ones.
// That is quadratic: minutes on an imported STL with thousands of facets. This replaces the two
// getters by the same listing (same order) with a hash lookup.
import { Edge, Face, getOC, makeBaseBox } from "replicad";

type Item = { wrapped: unknown; hashCode: number; isSame(o: Item): boolean; edges: Item[]; faces: Item[] };

function list(shape: { wrapped: unknown }, kind: "edge" | "face", Wrap: new (w: never) => unknown): Item[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const oc = getOC() as any;
  const explorer = new oc.TopExp_Explorer(
    shape.wrapped,
    kind === "edge" ? oc.TopAbs_ShapeEnum.TopAbs_EDGE : oc.TopAbs_ShapeEnum.TopAbs_FACE,
    oc.TopAbs_ShapeEnum.TopAbs_SHAPE,
  );
  const seen = new Map<number, Item[]>();
  const out: Item[] = [];
  try {
    for (; explorer.More(); explorer.Next()) {
      const raw = kind === "edge" ? oc.TopoDS.Edge(explorer.Current()) : oc.TopoDS.Face(explorer.Current());
      const item = new Wrap(raw as never) as Item;
      const bucket = seen.get(item.hashCode);
      if (bucket?.some((o) => o.isSame(item))) continue;
      if (bucket) bucket.push(item);
      else seen.set(item.hashCode, [item]);
      out.push(item);
    }
  } finally {
    explorer.delete();
  }
  return out;
}

let done = false;

/** Installs the faster getters (once, after the kernel is loaded). */
export function fastTopology() {
  if (done) return;
  done = true;
  const box = makeBaseBox(1, 1, 1);
  let proto = Object.getPrototypeOf(box);
  while (proto && !Object.getOwnPropertyDescriptor(proto, "edges")) proto = Object.getPrototypeOf(proto);
  box.delete();
  if (!proto) return;
  Object.defineProperty(proto, "edges", { configurable: true, get(this: { wrapped: unknown }) { return list(this, "edge", Edge as never); } });
  Object.defineProperty(proto, "faces", { configurable: true, get(this: { wrapped: unknown }) { return list(this, "face", Face as never); } });
}
