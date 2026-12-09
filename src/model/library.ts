// Parametric parts library. Each part is made of ordinary features driven by named variables,
// so it stays editable in the tree and in the Variables dialog. No standard dimension and no clearance is
// invented: the defaults are plain starting values, and every clearance ("jeu") starts at 0 for the user to set
// from a printed test piece.
import { PARAMS, defaultPrimitive } from "./doc";
import { evaluate } from "./expr";
import { newId } from "../sketch/entities";
import type { Feature, PrimitiveFeature, PrimitiveShape, Variable, Vec3 } from "./types";

export type PartCategory = "pieces" | "fixations" | "charnieres";
export interface PartParam {
  key: string; label: string; value: number;
  /** May be 0 (a clearance, an optional length). Other parameters must be positive. */
  zero?: boolean;
  /** Whole number fixed at creation: it changes the number of features, so it is not a variable. */
  fixed?: boolean;
}
export interface LibraryPart {
  id: string;
  category: PartCategory;
  label: string;
  note: string;
  params: PartParam[];
}

const P = (key: string, label: string, value: number, extra: Partial<PartParam> = {}): PartParam => ({ key, label, value, ...extra });
const JEU = P("jeu", "Jeu (mm) : à régler avec votre pièce d'essai", 0, { zero: true });
const XYZ = [P("X", "Position X", 0, { zero: true }), P("Y", "Position Y", 0, { zero: true }), P("Z", "Niveau de la face (Z)", 0, { zero: true })];
const fix = (id: string, label: string, note: string, params: PartParam[]): LibraryPart => ({ id, category: "fixations", label, note, params: [...params, ...XYZ] });

export const LIBRARY: LibraryPart[] = [
  { id: "spacer", category: "pieces", label: "Entretoise", note: "Cylindre percé de part en part.",
    params: [P("D", "Diamètre extérieur", 10), P("H", "Hauteur", 8), P("d", "Diamètre du trou", 4)] },
  { id: "open-box", category: "pieces", label: "Boîte ouverte", note: "Boîte creuse sans couvercle, parois et fond d'épaisseur égale.",
    params: [P("W", "Largeur (X)", 60), P("L", "Longueur (Y)", 40), P("H", "Hauteur", 25), P("t", "Épaisseur des parois", 2)] },
  { id: "plate-hole", category: "pieces", label: "Plaque percée", note: "Plaque avec un trou central.",
    params: [P("W", "Largeur (X)", 50), P("L", "Longueur (Y)", 30), P("T", "Épaisseur", 4), P("d", "Diamètre du trou", 6)] },
  { id: "tube", category: "pieces", label: "Tube", note: "Tube cylindrique, ouvert aux deux bouts.",
    params: [P("D", "Diamètre extérieur", 20), P("d", "Diamètre intérieur", 16), P("H", "Longueur", 30)] },

  fix("magnet", "Logement d'aimant", "Poche cylindrique creusée dans une face du dessus. Prenez le diamètre de votre aimant.",
    [P("D", "Diamètre de l'aimant", 6), P("H", "Profondeur", 3), JEU]),
  fix("insert", "Logement d'insert à chaud", "Trou borgne pour un insert fileté. Les valeurs de départ sont génériques : suivez la fiche de votre insert.",
    [P("D", "Diamètre du trou", 4), P("H", "Profondeur", 6), JEU]),
  fix("bearing", "Logement de roulement", "Siège cylindrique du roulement et passage d'axe dessous.",
    [P("D", "Diamètre extérieur du roulement", 22), P("B", "Largeur du roulement", 7), P("d", "Diamètre de l'axe (passage)", 8), P("e", "Épaisseur de matière sous le roulement", 3), JEU]),
  fix("nut", "Écrou captif", "Poche hexagonale (plus un passage de vis). Saisissez la cote sur plats de VOTRE écrou. Une glissière latérale permet de l'insérer après impression (0 = aucune).",
    [P("AF", "Écrou : cote sur plats", 8), P("N", "Écrou : épaisseur", 4), P("d", "Diamètre de la vis (passage)", 5), P("e", "Matière sous l'écrou", 2), P("S", "Longueur de la glissière latérale (+X)", 0, { zero: true }), JEU]),
  fix("keyhole", "Trou de serrure", "Grand trou, petit trou et rainure entre les deux, pour accrocher une tête de vis.",
    [P("D1", "Diamètre de la tête (grand trou)", 10), P("D2", "Diamètre du corps (petit trou)", 5), P("L", "Distance entre les deux (+X)", 8), P("H", "Profondeur", 3), JEU]),
  fix("pin", "Pion de centrage", "Cylindre qui dépasse de la face.",
    [P("D", "Diamètre", 4), P("H", "Hauteur", 5)]),
  fix("pin-socket", "Logement de pion de centrage", "Trou borgne qui reçoit le pion, avec votre jeu.",
    [P("D", "Diamètre du pion", 4), P("H", "Profondeur", 6), JEU]),
  fix("tenon", "Tenon", "Bloc rectangulaire qui dépasse de la face.",
    [P("w", "Largeur (X)", 8), P("d", "Épaisseur (Y)", 4), P("h", "Hauteur", 6)]),
  fix("mortise", "Mortaise", "Poche rectangulaire qui reçoit un tenon, avec votre jeu.",
    [P("w", "Largeur du tenon (X)", 8), P("d", "Épaisseur du tenon (Y)", 4), P("h", "Profondeur", 7), JEU]),
  fix("dovetail-rail", "Rail en queue d'aronde", "Rail trapèze, étroit à la base et large au sommet, qui dépasse de la face (longueur selon Y).",
    [P("wb", "Largeur à la base", 10), P("wt", "Largeur au sommet", 14), P("L", "Longueur (Y)", 30), P("H", "Hauteur", 5)]),
  fix("dovetail-groove", "Rainure en queue d'aronde", "Rainure qui reçoit le rail : étroite à la face, large au fond. Longueur selon Y.",
    [P("wb", "Largeur du rail à la base", 10), P("wt", "Largeur du rail au sommet", 14), P("L", "Longueur (Y)", 30), P("H", "Hauteur du rail", 5), JEU]),
  fix("t-slot", "Rainure en T", "Fente étroite en surface qui s'élargit en dessous. Longueur selon Y.",
    [P("wn", "Largeur du col", 6), P("hn", "Hauteur du col", 3), P("wh", "Largeur de la tête", 12), P("hh", "Hauteur de la tête", 4), P("L", "Longueur (Y)", 30), JEU]),
  fix("t-slider", "Coulisse en T", "Pièce en T qui dépasse de la face et coulisse dans la rainure en T (longueur selon Y).",
    [P("wn", "Largeur du col", 6), P("hn", "Hauteur du col", 3), P("wh", "Largeur de la tête", 12), P("hh", "Hauteur de la tête", 4), P("L", "Longueur (Y)", 30), JEU]),
  fix("nub", "Ergot de fin de course", "Demi-sphère qui dépasse de la face et arrête un mouvement.",
    [P("D", "Diamètre", 3)]),
  fix("clip", "Clip à encliquetage", "Poutre verticale avec un crochet rectangulaire vers +Y (sans pente d'entrée).",
    [P("w", "Largeur (X)", 6), P("t", "Épaisseur de la poutre (Y)", 1.5), P("Lb", "Longueur de la poutre", 12), P("hd", "Saillie du crochet", 1), P("hh", "Hauteur du crochet", 1.5)]),
  fix("quarter-pin", "Tenon de quart de tour", "Axe et tête qui s'engagent dans la fente de quart de tour.",
    [P("ds", "Diamètre de l'axe", 4), P("Hs", "Longueur de l'axe", 4), P("dh", "Diamètre de la tête", 8), P("Hh", "Épaisseur de la tête", 2)]),
  fix("quarter-slot", "Fente de quart de tour", "Entrée ronde puis chemin sur 90° autour du point (X, Y), approché par 7 cylindres sécants.",
    [P("Rb", "Rayon du chemin autour de (X, Y)", 12), P("ds", "Diamètre de l'axe", 4), P("Hs", "Profondeur de la fente", 4), P("dh", "Diamètre de la tête", 8), P("Hh", "Épaisseur de la tête", 2), JEU]),

  { id: "hinge-pin", category: "charnieres", label: "Charnière à axe", note: "Articulations imbriquées avec un trou pour l'axe (tige, filament ou clou : à insérer après impression). Le jeu entre articulations est obligatoire.",
    params: [P("n", "Nombre d'articulations", 5, { fixed: true }), P("D", "Diamètre des articulations", 8), P("Lk", "Longueur d'une articulation", 6), P("d", "Diamètre de l'axe", 3), P("W", "Largeur de chaque aile", 20), P("T", "Épaisseur des ailes", 3), JEU, ...XYZ] },
  { id: "hinge-flex", category: "charnieres", label: "Charnière souple", note: "Deux plaques reliées par un film mince plié : imprimez-la à plat, film dans le sens des couches.",
    params: [P("W", "Largeur (X)", 30), P("L", "Longueur de chaque plaque (Y)", 20), P("T", "Épaisseur des plaques", 3), P("t", "Épaisseur du film", 0.6), P("G", "Longueur du film (entre les plaques)", 2), ...XYZ] },
];

export const categoryOf = (c: PartCategory) => LIBRARY.filter((p) => p.category === c);

/** Returns the problem with the values, or null. */
export function partProblem(id: string, v: Record<string, number>): string | null {
  const part = LIBRARY.find((p) => p.id === id);
  if (!part) return "Pièce inconnue.";
  for (const p of part.params) {
    const x = v[p.key];
    if (!Number.isFinite(x)) return `« ${p.label} » n'est pas un nombre.`;
    if (p.zero ? x < 0 && !["X", "Y", "Z"].includes(p.key) : !(x > 0)) return `« ${p.label} » doit être ${p.zero ? "positif ou nul" : "positif"}.`;
  }
  if (id === "spacer" && v.d >= v.D) return "Le trou doit être plus petit que le diamètre extérieur.";
  if (id === "tube" && v.d >= v.D) return "Le diamètre intérieur doit être plus petit que l'extérieur.";
  if (id === "open-box" && (v.t * 2 >= v.W || v.t * 2 >= v.L || v.t >= v.H)) return "L'épaisseur est trop grande pour cette boîte.";
  if (id === "plate-hole" && (v.d >= v.W || v.d >= v.L)) return "Le trou est trop grand pour la plaque.";
  if (id === "nut" && v.d >= v.AF) return "La vis doit être plus petite que la cote sur plats de l'écrou.";
  if (id === "keyhole" && v.D2 >= v.D1) return "Le petit trou doit être plus petit que le grand.";
  if ((id === "dovetail-rail" || id === "dovetail-groove") && v.wt <= v.wb) return "Une queue d'aronde est plus large au sommet qu'à la base.";
  if (id === "dovetail-groove" && v.wb + v.jeu - (v.wt - v.wb) / v.H <= 0.2) return "La base du rail est trop étroite pour cette pente.";
  if ((id === "t-slot" || id === "t-slider") && v.wh <= v.wn) return "La tête du T doit être plus large que le col.";
  if (id === "t-slider" && (v.wn <= v.jeu || v.wh <= v.jeu)) return "Le jeu est trop grand pour cette coulisse.";
  if (id === "bearing" && v.d >= v.D) return "L'axe doit être plus petit que le roulement.";
  if ((id === "quarter-pin" || id === "quarter-slot") && v.dh <= v.ds) return "La tête doit être plus large que l'axe.";
  if (id === "quarter-slot" && v.Rb <= v.dh / 2) return "Le rayon du chemin est trop petit pour la tête.";
  if (id === "hinge-pin") {
    if (!Number.isInteger(v.n) || v.n < 3 || v.n > 15) return "Le nombre d'articulations doit être un entier entre 3 et 15.";
    if (!(v.jeu > 0)) return "Une charnière à axe demande un jeu positif entre les articulations (sinon elles fusionnent) : mesurez-le avec une pièce d'essai.";
    if (v.d >= v.D) return "L'axe doit être plus petit que les articulations.";
    if (v.T > v.D) return "Les ailes ne peuvent pas être plus épaisses que les articulations.";
  }
  if (id === "hinge-flex" && v.t >= v.T) return "Le film doit être plus mince que les plaques.";
  return null;
}

type Bind = Record<string, string>;

/**
 * Builds the features and variables of a part. `at` places the basic parts (base centred on (x, y), standing on z);
 * fixings and hinges take their position from the variables X, Y and Z. `prefix` makes the variable names unique.
 */
export function buildPart(id: string, v: Record<string, number>, at: Vec3, prefix: string): { features: Feature[]; variables: Variable[]; name: string } {
  const part = LIBRARY.find((p) => p.id === id)!;
  const n = (k: string) => `${prefix}_${k}`;
  const variables: Variable[] = part.params.filter((p) => !p.fixed).map((p) => ({ name: n(p.key), expr: String(v[p.key]) }));
  const scope: Record<string, number> = Object.fromEntries(part.params.map((p) => [n(p.key), v[p.key]]));
  // `e("D + jeu")` -> an expression over this part's variables: `p1_D + p1_jeu`
  const names = part.params.map((p) => p.key).sort((a, b) => b.length - a.length);
  const e = (s: string) => s.replace(new RegExp(`\\b(${names.join("|")})\\b`, "g"), (m) => n(m));
  const mk = (shape: PrimitiveShape, mode: "union" | "cut", bind: Bind, axis: "x" | "y" | "z" = "z"): PrimitiveFeature => {
    let f: Feature = { ...defaultPrimitive(shape, false), mode, axis };
    const bound: Bind = {};
    for (const [key, ex] of Object.entries(bind)) {
      const expr = e(ex);
      if (!/^-?\d+(\.\d+)?$/.test(expr)) bound[key] = expr; // a plain number is a fixed value, free to edit afterwards
      f = PARAMS[key].set(f, evaluate(expr, scope));
    }
    return { ...(f as PrimitiveFeature), ...(Object.keys(bound).length ? { bind: bound } : {}) };
  };
  const pos = (x: string, y: string, z: string): Bind => ({ "pos.x": x, "pos.y": y, "pos.z": z });
  // cylinders of diameter `d`, height `h`
  const cyl = (p: Bind, d: string, h: string, mode: "union" | "cut" = "cut", axis: "x" | "y" | "z" = "z") => mk("cylinder", mode, { ...p, "p.r": d, "p.h": h }, axis);
  const box = (p: Bind, w: string, d: string, h: string, mode: "union" | "cut" = "cut") => mk("box", mode, { ...p, "p.w": w, "p.d": d, "p.h": h });
  const trap = (p: Bind, w: string, w2: string, d: string, h: string, mode: "union" | "cut") => mk("trapezoid", mode, { ...p, "p.w": w, "p.w2": w2, "p.d": d, "p.h": h });
  const X = "X", Y = "Y", Z = "Z";
  let features: Feature[] = [];

  switch (id) {
    // ---- basic parts: placed beside the existing part
    case "spacer": {
      const p = { "pos.x": String(at[0]), "pos.y": String(at[1]), "pos.z": String(at[2]) };
      features = [cyl(p, "D", "H", "union"), cyl(p, "d", "H")];
      break;
    }
    case "open-box": {
      const p = { "pos.x": String(at[0]), "pos.y": String(at[1]), "pos.z": String(at[2]) };
      features = [box(p, "W", "L", "H", "union"), box({ ...p, "pos.z": `${at[2]} + t` }, "W - 2 * t", "L - 2 * t", "H", "cut")];
      break;
    }
    case "plate-hole": {
      const p = { "pos.x": String(at[0]), "pos.y": String(at[1]), "pos.z": String(at[2]) };
      features = [box(p, "W", "L", "T", "union"), cyl(p, "d", "T")];
      break;
    }
    case "tube": {
      const p = { "pos.x": String(at[0]), "pos.y": String(at[1]), "pos.z": String(at[2]) };
      features = [cyl(p, "D", "H", "union"), cyl(p, "d", "H")];
      break;
    }
    // ---- fixings: pockets are cut from the face level Z downwards (1 mm overshoot above), bosses stand on Z
    case "magnet": features = [cyl(pos(X, Y, "Z - H"), "D + jeu", "H + 1")]; break;
    case "insert": features = [cyl(pos(X, Y, "Z - H"), "D + jeu", "H + 1")]; break;
    case "bearing":
      features = [cyl(pos(X, Y, "Z - B"), "D + jeu", "B + 1"), cyl(pos(X, Y, "Z - B - e"), "d + jeu", "e + 1")];
      break;
    case "nut": {
      // hexagonal pocket: circumscribed diameter = 2 · (across flats) / √3
      features = [
        mk("prism", "cut", { ...pos(X, Y, "Z - N"), "p.r": "2 * (AF + jeu) / sqrt(3)", "p.h": "N + 1" }),
        cyl(pos(X, Y, "Z - N - e"), "d + jeu", "e + 1"),
      ];
      if (v.S > 0) features.push(box(pos("X + S / 2", Y, "Z - N"), "S", "AF + jeu", "N + 1"));
      break;
    }
    case "keyhole":
      features = [
        cyl(pos(X, Y, "Z - H"), "D1 + jeu", "H + 1"),
        cyl(pos("X + L", Y, "Z - H"), "D2 + jeu", "H + 1"),
        box(pos("X + L / 2", Y, "Z - H"), "L", "D2 + jeu", "H + 1"),
      ];
      break;
    case "pin": features = [cyl(pos(X, Y, Z), "D", "H", "union")]; break;
    case "pin-socket": features = [cyl(pos(X, Y, "Z - H"), "D + jeu", "H + 1")]; break;
    case "tenon": features = [box(pos(X, Y, Z), "w", "d", "h", "union")]; break;
    case "mortise": features = [box(pos(X, Y, "Z - h"), "w + jeu", "d + jeu", "h + 1")]; break;
    case "dovetail-rail": features = [trap(pos(X, Y, Z), "wb", "wt", "L", "H", "union")]; break;
    case "dovetail-groove":
      // narrow at the face, wide at the bottom; the tool goes 1 mm above the face along the same flanks
      features = [trap(pos(X, Y, "Z - H"), "wt + jeu", "wb + jeu - (wt - wb) / H", "L", "H + 1", "cut")];
      break;
    case "t-slot":
      features = [box(pos(X, Y, "Z - hn"), "wn + jeu", "L", "hn + 1"), box(pos(X, Y, "Z - hn - hh"), "wh + jeu", "L", "hh")];
      break;
    case "t-slider":
      features = [box(pos(X, Y, Z), "wn - jeu", "L", "hn + 0.5", "union"), box(pos(X, Y, "Z + hn"), "wh - jeu", "L", "hh", "union")];
      break;
    case "nub": features = [mk("sphere", "union", { ...pos(X, Y, Z), "p.r": "D" })]; break;
    case "clip":
      features = [
        box(pos(X, Y, Z), "w", "t", "Lb", "union"),
        box(pos(X, "Y + (t + hd) / 2 - t / 2", "Z + Lb - hh"), "w", "t + hd", "hh", "union"),
      ];
      break;
    case "quarter-pin":
      features = [cyl(pos(X, Y, Z), "ds", "Hs", "union"), cyl(pos(X, Y, "Z + Hs"), "dh", "Hh", "union")];
      break;
    case "quarter-slot": {
      const stations = Array.from({ length: 7 }, (_, i) => i * 15); // 0 … 90 degrees
      features = [];
      for (const a of stations) {
        const px = `X + Rb * cos(${a})`, py = `Y + Rb * sin(${a})`;
        features.push(cyl(pos(px, py, "Z - Hs"), "ds + jeu", "Hs + 1"));
        features.push(cyl(pos(px, py, "Z - Hs - Hh"), "dh + jeu", "Hh")); // head undercut under the channel
      }
      features.push(cyl(pos("X + Rb", Y, "Z - Hs"), "dh + jeu", "Hs + 1")); // round entry for the head
      break;
    }
    // ---- hinges
    case "hinge-pin": {
      const count = Math.round(v.n);
      const total = `${count} * Lk + ${count - 1} * jeu`;
      const reach = "D / 2 + jeu + 0.5";
      features = [];
      for (let i = 0; i < count; i++) {
        const x = `X + ${i} * (Lk + jeu)`;
        const side = i % 2 === 0 ? "-" : "+";
        features.push(cyl(pos(x, Y, "Z + D / 2"), "D", "Lk", "union", "x"));
        // bridge between the knuckle and the leaf of its side
        features.push(box(pos(`X + ${i} * (Lk + jeu) + Lk / 2`, `Y ${side} (${reach}) / 2`, Z), "Lk", reach, "T", "union"));
      }
      features.push(box(pos(`X + (${total}) / 2`, `Y - (D / 2 + jeu + W / 2)`, Z), total, "W", "T", "union"));
      features.push(box(pos(`X + (${total}) / 2`, `Y + (D / 2 + jeu + W / 2)`, Z), total, "W", "T", "union"));
      features.push(cyl(pos("X - 1", Y, "Z + D / 2"), "d + jeu", `${total} + 2`, "cut", "x"));
      break;
    }
    case "hinge-flex":
      features = [
        box(pos(X, `Y - (G / 2 + L / 2)`, Z), "W", "L", "T", "union"),
        box(pos(X, `Y + (G / 2 + L / 2)`, Z), "W", "L", "T", "union"),
        box(pos(X, Y, Z), "W", "G + 1", "t", "union"),
      ];
      break;
  }
  return { features: features.map((f) => ({ ...f, id: newId("f") })), variables, name: part.label };
}
