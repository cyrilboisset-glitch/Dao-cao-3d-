// Sketch constraints: pick two elements, then the relation. Existing constraints are listed and removable.
import { useMemo, useState } from "preact/hooks";
import type { Constraint, ConstraintRef, SketchEntity } from "../model/types";
import { segmentCount } from "../sketch/solver";
import { newId } from "../sketch/entities";
import { Btn, Sheet } from "./components";
import { ITrash } from "./icons";

interface El { key: string; label: string; kind: "seg" | "pt" | "circ"; ref: ConstraintRef }

const SHAPE_NAME: Record<string, string> = { poly: "Ligne", rect: "Rectangle", circle: "Cercle", ellipse: "Ellipse", arc: "Arc", polygon: "Polygone" };

export function elementsOf(entities: SketchEntity[]): El[] {
  const out: El[] = [];
  const count: Record<string, number> = {};
  for (const e of entities) {
    count[e.type] = (count[e.type] ?? 0) + 1;
    const nm = `${SHAPE_NAME[e.type]} ${count[e.type]}`;
    const nSeg = segmentCount(e);
    for (let i = 0; i < nSeg; i++) out.push({ key: `s:${e.id}:${i}`, label: `${nm} · ${e.type === "arc" ? "corde" : `${e.type === "poly" ? "segment" : "côté"} ${i + 1}`}`, kind: "seg", ref: { e: e.id, i } });
    const nPt = e.type === "poly" ? e.pts.length : e.type === "rect" ? 4 : e.type === "arc" ? 3 : e.type === "polygon" ? e.n : 0;
    for (let i = 0; i < nPt; i++) out.push({ key: `p:${e.id}:${i}`, label: `${nm} · point ${i + 1}`, kind: "pt", ref: { e: e.id, i } });
    if (e.type === "circle" || e.type === "arc") out.push({ key: `c:${e.id}`, label: `${nm}${e.type === "arc" ? " · cercle" : ""}`, kind: "circ", ref: { e: e.id, i: -1 } });
    else if (e.type === "ellipse" || e.type === "polygon") out.push({ key: `c:${e.id}`, label: `${nm} · centre`, kind: "pt", ref: { e: e.id, i: -1 } });
  }
  return out;
}

const NAME: Record<Constraint["type"], string> = {
  horizontal: "Horizontal", vertical: "Vertical", parallel: "Parallèles", perpendicular: "Perpendiculaires", equal: "Même longueur",
  coincident: "Points confondus", equalRadius: "Même rayon", tangent: "Tangent",
};

export function describeConstraint(c: Constraint, els: El[]): string {
  const find = (r: ConstraintRef) => els.find((x) => x.ref.e === r.e && (x.kind === "circ" ? r.i === -1 : x.ref.i === r.i && (c.type === "coincident" ? (x.kind as string) !== "seg" : x.kind === "seg")))?.label ?? "?";
  return "b" in c ? `${NAME[c.type]} : ${find(c.a)} / ${find(c.b)}` : `${NAME[c.type]} : ${find(c.a)}`;
}

export function ConstraintsSheet(p: {
  entities: SketchEntity[];
  constraints: Constraint[];
  selectedId: string | null;
  onAdd: (c: Constraint) => boolean;
  onRemove: (id: string) => void;
  onClose: () => void;
}) {
  const els = useMemo(() => elementsOf(p.entities), [p.entities]);
  const firstOf = (id: string | null) => els.find((x) => x.ref.e === id && x.kind !== "pt")?.key ?? "";
  const [a, setA] = useState(firstOf(p.selectedId));
  const [b, setB] = useState("");
  const ea = els.find((x) => x.key === a), eb = els.find((x) => x.key === b);
  const add = (c: unknown) => { p.onAdd({ ...(c as object), id: newId("k") } as Constraint); };
  const segA = ea?.kind === "seg", segB = eb?.kind === "seg";
  const ptLike = (e?: El) => !!e && (e.kind === "pt" || e.kind === "circ");
  const same = !!ea && !!eb && ea.key === eb.key;
  const can = {
    hv: segA,
    two: segA && segB && !same,
    coin: ptLike(ea) && ptLike(eb) && !same,
    rad: ea?.kind === "circ" && eb?.kind === "circ" && !same,
    tan: ((segA && eb?.kind === "circ") || (ea?.kind === "circ" && segB)),
  };
  const opts = (kinds: El["kind"][]) => els.filter((x) => kinds.includes(x.kind));
  return (
    <Sheet title="Contraintes" onClose={p.onClose} wide testId="constraints-sheet">
      <p class="hint">Choisissez un ou deux éléments, puis la relation à imposer. La forme se corrige en bougeant le moins possible.</p>
      {els.length === 0 && <p class="hint">Dessinez d'abord une forme.</p>}
      <div class="con-pick">
        <label>Élément A
          <select value={a} onChange={(e) => setA((e.target as HTMLSelectElement).value)} data-testid="con-a">
            <option value="">—</option>
            {opts(["seg", "pt", "circ"]).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
        <label>Élément B
          <select value={b} onChange={(e) => setB((e.target as HTMLSelectElement).value)} data-testid="con-b">
            <option value="">—</option>
            {opts(["seg", "pt", "circ"]).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
      </div>
      <div class="con-btns">
        <Btn disabled={!can.hv} onClick={() => add({ type: "horizontal", a: ea!.ref })} testId="con-horizontal">Horizontal (A)</Btn>
        <Btn disabled={!can.hv} onClick={() => add({ type: "vertical", a: ea!.ref })} testId="con-vertical">Vertical (A)</Btn>
        <Btn disabled={!can.two} onClick={() => add({ type: "parallel", a: ea!.ref, b: eb!.ref })} testId="con-parallel">Parallèles</Btn>
        <Btn disabled={!can.two} onClick={() => add({ type: "perpendicular", a: ea!.ref, b: eb!.ref })} testId="con-perpendicular">Perpendiculaires</Btn>
        <Btn disabled={!can.two} onClick={() => add({ type: "equal", a: ea!.ref, b: eb!.ref })} testId="con-equal">Même longueur</Btn>
        <Btn disabled={!can.coin} onClick={() => add({ type: "coincident", a: ea!.ref, b: eb!.ref })} testId="con-coincident">Points confondus</Btn>
        <Btn disabled={!can.rad} onClick={() => add({ type: "equalRadius", a: ea!.ref, b: eb!.ref })} testId="con-equalRadius">Même rayon</Btn>
        <Btn disabled={!can.tan} onClick={() => add(segA ? { type: "tangent", a: ea!.ref, b: eb!.ref } : { type: "tangent", a: eb!.ref, b: ea!.ref })} testId="con-tangent">Tangent</Btn>
      </div>
      <h3>Contraintes en place ({p.constraints.length})</h3>
      {p.constraints.length === 0 && <p class="hint">Aucune.</p>}
      <ul class="con-list" data-testid="con-list">
        {p.constraints.map((c) => (
          <li key={c.id} data-testid="con-item">
            <span>{describeConstraint(c, els)}</span>
            <button class="icon-btn" onClick={() => p.onRemove(c.id)} aria-label="Supprimer la contrainte" data-testid="con-del"><ITrash size={18} /></button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
