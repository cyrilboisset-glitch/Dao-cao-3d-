// Parametric parts library. Each part is made of ordinary features driven by named variables,
// so it stays editable in the tree and in the Variables dialog. No standard dimension is invented:
// the defaults are plain starting values that the user edits.
import { defaultPrimitive } from "./doc";
import { newId } from "../sketch/entities";
import type { Feature, PrimitiveFeature, Variable, Vec3 } from "./types";

export interface PartParam { key: string; label: string; value: number }
export interface LibraryPart {
  id: string;
  label: string;
  note: string;
  params: PartParam[];
}

export const LIBRARY: LibraryPart[] = [
  {
    id: "spacer", label: "Entretoise", note: "Cylindre percé de part en part.",
    params: [{ key: "D", label: "Diamètre extérieur", value: 10 }, { key: "H", label: "Hauteur", value: 8 }, { key: "d", label: "Diamètre du trou", value: 4 }],
  },
  {
    id: "open-box", label: "Boîte ouverte", note: "Boîte creuse sans couvercle, parois et fond d'épaisseur égale.",
    params: [{ key: "W", label: "Largeur (X)", value: 60 }, { key: "L", label: "Longueur (Y)", value: 40 }, { key: "H", label: "Hauteur", value: 25 }, { key: "t", label: "Épaisseur des parois", value: 2 }],
  },
  {
    id: "plate-hole", label: "Plaque percée", note: "Plaque avec un trou central.",
    params: [{ key: "W", label: "Largeur (X)", value: 50 }, { key: "L", label: "Longueur (Y)", value: 30 }, { key: "T", label: "Épaisseur", value: 4 }, { key: "d", label: "Diamètre du trou", value: 6 }],
  },
  {
    id: "tube", label: "Tube", note: "Tube cylindrique, ouvert aux deux bouts.",
    params: [{ key: "D", label: "Diamètre extérieur", value: 20 }, { key: "d", label: "Diamètre intérieur", value: 16 }, { key: "H", label: "Longueur", value: 30 }],
  },
];

/** Returns the problem with the values, or null. */
export function partProblem(id: string, v: Record<string, number>): string | null {
  const part = LIBRARY.find((p) => p.id === id);
  if (!part) return "Pièce inconnue.";
  for (const p of part.params) if (!(v[p.key] > 0)) return `« ${p.label} » doit être positif.`;
  if (id === "spacer" && v.d >= v.D) return "Le trou doit être plus petit que le diamètre extérieur.";
  if (id === "tube" && v.d >= v.D) return "Le diamètre intérieur doit être plus petit que l'extérieur.";
  if (id === "open-box" && (v.t * 2 >= v.W || v.t * 2 >= v.L || v.t >= v.H)) return "L'épaisseur est trop grande pour cette boîte.";
  if (id === "plate-hole" && (v.d >= v.W || v.d >= v.L)) return "Le trou est trop grand pour la plaque.";
  return null;
}

/**
 * Builds the features and variables of a part, placed with its base centred on `at` (X, Y) and standing on `at[2]`.
 * `prefix` makes the variable names unique (e.g. "boite").
 */
export function buildPart(id: string, v: Record<string, number>, at: Vec3, prefix: string): { features: Feature[]; variables: Variable[]; name: string } {
  const part = LIBRARY.find((p) => p.id === id)!;
  const n = (k: string) => `${prefix}_${k}`;
  const variables: Variable[] = part.params.map((p) => ({ name: n(p.key), expr: String(v[p.key]) }));
  const box = (w: number, d: number, h: number, bind: Record<string, string>, z = at[2], cut = false): PrimitiveFeature => ({
    ...defaultPrimitive("box", false), pos: [at[0], at[1], z], p: { w, d, h }, mode: cut ? "cut" : "union", bind,
  });
  const cyl = (dia: number, h: number, bind: Record<string, string>, cut = false): PrimitiveFeature => ({
    ...defaultPrimitive("cylinder", false), pos: [...at] as Vec3, p: { r: dia / 2, h }, mode: cut ? "cut" : "union", bind,
  });
  let features: Feature[] = [];
  switch (id) {
    case "spacer":
      features = [cyl(v.D, v.H, { "p.r": n("D"), "p.h": n("H") }), cyl(v.d, v.H, { "p.r": n("d"), "p.h": n("H") }, true)];
      break;
    case "open-box":
      features = [
        box(v.W, v.L, v.H, { "p.w": n("W"), "p.d": n("L"), "p.h": n("H") }),
        box(v.W - 2 * v.t, v.L - 2 * v.t, v.H, { "p.w": `${n("W")} - 2 * ${n("t")}`, "p.d": `${n("L")} - 2 * ${n("t")}`, "p.h": n("H"), "pos.z": `${n("t")}` }, at[2] + v.t, true),
      ];
      break;
    case "plate-hole":
      features = [box(v.W, v.L, v.T, { "p.w": n("W"), "p.d": n("L"), "p.h": n("T") }), cyl(v.d, v.T, { "p.r": n("d"), "p.h": n("T") }, true)];
      break;
    case "tube":
      features = [cyl(v.D, v.H, { "p.r": n("D"), "p.h": n("H") }), cyl(v.d, v.H, { "p.r": n("d"), "p.h": n("H") }, true)];
      break;
  }
  return { features: features.map((f) => ({ ...f, id: newId("f") })), variables, name: part.label };
}

export function uniquePrefix(base: string, taken: Set<string>): string {
  let i = 1;
  while (taken.has(`${base}${i}_`) || [...taken].some((t) => t.startsWith(`${base}${i}_`))) i++;
  return `${base}${i}`;
}
