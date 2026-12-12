// Links between two projects: from the anchors ("aides fixation") drawn in each project, the fixings that fit the
// geometry are offered; choosing one adds its male half to one project and its female half to the other.
// Nothing is invented: every dimension comes from the anchors or is a plain starting value typed in the dialog,
// and every clearance ("jeu") starts at 0.
import { LIBRARY, buildPart, partProblem } from "./library";
import { defaultExtrude, defaultSketch } from "./doc";
import { newId } from "../sketch/entities";
import type { Anchor, AnchorKind } from "./anchors";
import { entityCentre } from "./anchors";
import type { Feature, SketchEntity, Variable } from "./types";

export interface LinkParam { key: string; label: string; value: number; zero?: boolean }
export interface LinkType {
  id: string;
  label: string;
  note: string;
  /** Kinds of anchor this link can use (all anchors of the layout must be of these kinds). */
  kinds: AnchorKind[];
  maleLabel: string;
  femaleLabel: string;
  params: LinkParam[];
}

const P = (key: string, label: string, value: number, zero = false): LinkParam => ({ key, label, value, ...(zero ? { zero } : {}) });
const JEU = P("jeu", "Jeu (mm) : à régler avec votre pièce d'essai", 0, true);
const ALL: AnchorKind[] = ["circle", "rect", "polygon", "triangle", "shape"];

export const LINKS: LinkType[] = [
  { id: "shape", label: "Tenon et logement de même forme", kinds: ALL, maleLabel: "Tenon", femaleLabel: "Logement",
    note: "Chaque aide fixation est extrudée en relief d'un côté et creusée de l'autre. Marche avec toutes les formes, triangle compris : la forme empêche aussi la rotation.",
    params: [P("H", "Hauteur du tenon", 5), JEU] },
  { id: "pin", label: "Pion de centrage et logement", kinds: ["circle"], maleLabel: "Pion", femaleLabel: "Logement",
    note: "Un cylindre d'un côté, un trou borgne de l'autre.", params: [P("H", "Hauteur du pion", 5), JEU] },
  { id: "magnets", label: "Aimants (une poche de chaque côté)", kinds: ["circle"], maleLabel: "Aimant", femaleLabel: "Aimant",
    note: "Une poche de la taille de l'aimant dans chaque pièce. Collez les aimants avec les pôles inversés.", params: [P("H", "Profondeur des poches", 3), JEU] },
  { id: "screw-insert", label: "Vis et insert à chaud", kinds: ["circle"], maleLabel: "Passage de vis", femaleLabel: "Insert",
    note: "Un trou de passage dans une pièce, un trou pour insert fileté dans l'autre. Le diamètre de chaque rond est celui du trou.",
    params: [P("T", "Épaisseur à traverser (côté vis)", 10), P("Hi", "Profondeur du trou d'insert", 6), JEU] },
  { id: "screw-nut", label: "Vis et écrou captif", kinds: ["circle"], maleLabel: "Passage de vis", femaleLabel: "Écrou captif",
    note: "Un trou de passage dans une pièce, une poche hexagonale pour l'écrou dans l'autre.",
    params: [P("T", "Épaisseur à traverser (côté vis)", 10), P("AF", "Écrou : cote sur plats", 8), P("N", "Écrou : épaisseur", 4), P("e", "Matière sous l'écrou", 2), P("S", "Glissière latérale (0 = aucune)", 0, true), JEU] },
  { id: "quarter", label: "Quart de tour", kinds: ["circle"], maleLabel: "Tenon", femaleLabel: "Fente",
    note: "Axe et tête d'un côté, fente d'entrée puis chemin sur 90° de l'autre. Le diamètre du rond est celui de l'axe.",
    params: [P("Hs", "Longueur de l'axe", 4), P("dh", "Diamètre de la tête", 8), P("Hh", "Épaisseur de la tête", 2), P("Rb", "Rayon du chemin", 12), JEU] },
  { id: "tenon", label: "Tenon et mortaise", kinds: ["rect"], maleLabel: "Tenon", femaleLabel: "Mortaise",
    note: "Un bloc rectangulaire d'un côté, une poche rectangulaire de l'autre.", params: [P("H", "Hauteur du tenon", 6), JEU] },
  { id: "dovetail", label: "Queue d'aronde (rail et rainure)", kinds: ["rect"], maleLabel: "Rail", femaleLabel: "Rainure",
    note: "Rail trapèze d'un côté, rainure de l'autre, longueur selon Y. Le rectangle donne la largeur à la base et la longueur.",
    params: [P("ext", "Élargissement au sommet (largeur en plus)", 4), P("H", "Hauteur du rail", 5), JEU] },
  { id: "tslot", label: "Coulisse en T et rainure en T", kinds: ["rect"], maleLabel: "Coulisse", femaleLabel: "Rainure",
    note: "Pièce en T qui glisse dans une rainure en T, longueur selon Y. Le rectangle donne la largeur de la tête.",
    params: [P("wn", "Largeur du col", 6), P("hn", "Hauteur du col", 3), P("hh", "Hauteur de la tête", 4), JEU] },
];

export const linkById = (id: string) => LINKS.find((l) => l.id === id);

/** The links that fit a layout: every anchor must be of a kind the link accepts. */
export function linksFor(anchors: Anchor[]): LinkType[] {
  if (!anchors.length) return [];
  return LINKS.filter((l) => anchors.every((a) => l.kinds.includes(a.kind)));
}

type Vals = Record<string, number>;
type PartSpec = [part: string, values: (a: Anchor, v: Vals) => Vals];

const PARTS: Record<string, { male: PartSpec; female: PartSpec } | undefined> = {
  pin: { male: ["pin", (a, v) => ({ D: a.d!, H: v.H })], female: ["pin-socket", (a, v) => ({ D: a.d!, H: v.H + 1, jeu: v.jeu })] },
  magnets: { male: ["magnet", (a, v) => ({ D: a.d!, H: v.H, jeu: v.jeu })], female: ["magnet", (a, v) => ({ D: a.d!, H: v.H, jeu: v.jeu })] },
  "screw-insert": { male: ["insert", (a, v) => ({ D: a.d!, H: v.T, jeu: v.jeu })], female: ["insert", (a, v) => ({ D: a.d!, H: v.Hi, jeu: v.jeu })] },
  "screw-nut": { male: ["insert", (a, v) => ({ D: a.d!, H: v.T, jeu: v.jeu })], female: ["nut", (a, v) => ({ AF: v.AF, N: v.N, d: a.d!, e: v.e, S: v.S, jeu: v.jeu })] },
  quarter: {
    male: ["quarter-pin", (a, v) => ({ ds: a.d!, Hs: v.Hs, dh: v.dh, Hh: v.Hh })],
    female: ["quarter-slot", (a, v) => ({ Rb: v.Rb, ds: a.d!, Hs: v.Hs, dh: v.dh, Hh: v.Hh, jeu: v.jeu })],
  },
  tenon: { male: ["tenon", (a, v) => ({ w: a.w!, d: a.l!, h: v.H })], female: ["mortise", (a, v) => ({ w: a.w!, d: a.l!, h: v.H + 1, jeu: v.jeu })] },
  dovetail: {
    male: ["dovetail-rail", (a, v) => ({ wb: a.w!, wt: a.w! + v.ext, L: a.l!, H: v.H })],
    female: ["dovetail-groove", (a, v) => ({ wb: a.w!, wt: a.w! + v.ext, L: a.l!, H: v.H, jeu: v.jeu })],
  },
  tslot: {
    male: ["t-slider", (a, v) => ({ wn: v.wn, hn: v.hn, wh: a.w!, hh: v.hh, L: a.l!, jeu: v.jeu })],
    female: ["t-slot", (a, v) => ({ wn: v.wn, hn: v.hn, wh: a.w!, hh: v.hh, L: a.l!, jeu: 0 })],
  },
};

/** A problem with the values or with the geometry of an anchor for this link, in French; null when fine. */
export function linkProblem(link: LinkType, anchors: Anchor[], v: Vals): string | null {
  for (const p of link.params) {
    const x = v[p.key];
    if (!Number.isFinite(x) || x < 0 || (!p.zero && x <= 0)) return `« ${p.label} » doit être ${p.zero ? "un nombre positif ou nul" : "un nombre positif"}.`;
  }
  const spec = PARTS[link.id];
  for (const a of anchors) {
    if (a.problem) return a.problem;
    if (!spec) continue;
    for (const side of [spec.male, spec.female]) {
      const full: Vals = { ...side[1](a, v), X: 0, Y: 0, Z: 0 };
      const miss = LIBRARY.find((p) => p.id === side[0])!.params.filter((p) => full[p.key] === undefined);
      if (miss.length) return `Valeur manquante : ${miss.map((m) => m.label).join(", ")}.`;
      const pr = partProblem(side[0], full);
      if (pr) return pr;
    }
  }
  return null;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** Expands a closed shape by `delta` on every side (the clearance of a socket). */
export function expandEntity(e: SketchEntity, delta: number): SketchEntity {
  if (!delta) return e;
  switch (e.type) {
    case "circle": return { ...e, r: e.r + delta };
    case "ellipse": return { ...e, rx: e.rx + delta, ry: e.ry + delta };
    case "rect": {
      const x0 = Math.min(e.p1[0], e.p2[0]) - delta, x1 = Math.max(e.p1[0], e.p2[0]) + delta;
      const y0 = Math.min(e.p1[1], e.p2[1]) - delta, y1 = Math.max(e.p1[1], e.p2[1]) + delta;
      return { ...e, p1: [x0, y0], p2: [x1, y1], r: e.r > 0 ? e.r + delta : 0 };
    }
    case "polygon": return { ...e, r: e.r + delta / Math.cos(Math.PI / e.n) };
    case "poly": {
      const c = entityCentre(e);
      if (!c || !e.closed) return e;
      // scale about the centroid so that the nearest edge moves out by `delta` (exact for regular shapes)
      let inr = Infinity;
      e.pts.forEach((p, i) => {
        const q = e.pts[(i + 1) % e.pts.length];
        const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
        inr = Math.min(inr, Math.abs((c[0] - p[0]) * dy - (c[1] - p[1]) * dx) / L);
      });
      const k = 1 + delta / (inr || 1);
      return { ...e, pts: e.pts.map((p) => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k] as [number, number]) };
    }
    default: return e;
  }
}

const renameIn = (expr: string, map: Record<string, string>) =>
  expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (w) => map[w] ?? w);

/** Builds one half of a link (`role`) at the position of every anchor of this project. `prefix` makes the variable names unique. */
export function buildLinkSide(link: LinkType, role: "male" | "female", anchors: Anchor[], v: Vals, prefix: string): { features: Feature[]; variables: Variable[]; name: string } {
  const name = role === "male" ? link.maleLabel : link.femaleLabel;
  const spec = PARTS[link.id];
  if (!spec) return buildShapeSide(link, role, anchors, v, prefix);
  const [partId, valuesOf] = spec[role];
  const features: Feature[] = [];
  const variables: Variable[] = [];
  const vals: Vals[] = anchors.map((a) => ({ ...valuesOf(a, v), X: round3(a.center[0]), Y: round3(a.center[1]), Z: round3(a.center[2]) }));
  // a value shared by every anchor stays one variable; a value that differs (position, size) gets one variable per anchor
  const part = LIBRARY.find((p) => p.id === partId)!;
  const per = new Set(part.params.map((p) => p.key).filter((k) => vals.some((x) => x[k] !== vals[0][k])));
  anchors.forEach((_, i) => {
    const built = buildPart(partId, vals[i], [0, 0, 0], prefix);
    const map: Record<string, string> = {};
    for (const k of per) map[`${prefix}_${k}`] = `${prefix}_${k}${i + 1}`;
    for (const f of built.features) features.push(f.bind ? { ...f, bind: Object.fromEntries(Object.entries(f.bind).map(([k, e]) => [k, renameIn(e, map)])) } : f);
    for (const x of built.variables) {
      const key = x.name.slice(prefix.length + 1);
      if (per.has(key)) variables.push({ name: `${x.name}${i + 1}`, expr: x.expr });
      else if (i === 0) variables.push(x);
    }
  });
  return { features, variables, name };
}

function buildShapeSide(link: LinkType, role: "male" | "female", anchors: Anchor[], v: Vals, prefix: string): { features: Feature[]; variables: Variable[]; name: string } {
  const female = role === "female";
  const variables: Variable[] = [{ name: `${prefix}_H`, expr: String(v.H) }];
  const features: Feature[] = [];
  // one sketch per plane
  const groups = new Map<string, Anchor[]>();
  for (const a of anchors) {
    const k = JSON.stringify([a.plane.origin.map(round3), a.plane.xDir.map(round3), a.plane.normal.map(round3)]);
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  for (const group of groups.values()) {
    const sk = defaultSketch(group[0].plane, female ? "Logements de fixation" : "Tenons de fixation");
    sk.entities = group.map((a) => {
      const { anchor: _anchor, construction: _c, ...rest } = a.entity;
      const e = { ...rest, id: newId("e") } as SketchEntity;
      return female ? expandEntity(e, v.jeu / 2) : e;
    });
    const ex = defaultExtrude(sk.id, female ? "cut" : "union", v.H);
    features.push(sk, { ...ex, bind: { dist: `${prefix}_H` } });
  }
  return { features, variables, name: female ? link.femaleLabel : link.maleLabel };
}
