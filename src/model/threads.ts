/** ISO metric coarse pitches (mm), ISO 261. */
export const METRIC_COARSE_PITCH: Record<string, number> = {
  M3: 0.5,
  M4: 0.7,
  M5: 0.8,
  M6: 1.0,
  M8: 1.25,
  M10: 1.5,
  M12: 1.75,
};

/** Thread flank shapes. "iso" is the 60° metric/unified profile (existing code); the others are wide profiles that print well. */
export type ThreadProfile = "iso" | "trap" | "acme" | "square";

export interface ProfileShape {
  label: string;
  /** Thread depth as a multiple of the pitch. */
  depth: number;
  /** Half flank angle (degrees) and crest flat width (× pitch) of the screw tooth. */
  half: number;
  crest: number;
}

/**
 * Basic profiles, without any clearance (clearances are yours to set):
 * - iso: ISO 68 / ISO 262, 60°, depth 0.61343 P (external, as already used).
 * - trap: ISO 2904 trapezoidal Tr, 30° included, depth H1 = 0.5 P, crest flat 0.366 P.
 * - acme: ACME, 29° included, depth 0.5 P, crest flat 0.3707 P.
 * - square: flanks perpendicular to the axis, depth 0.5 P, crest = gap = 0.5 P.
 */
export const THREAD_PROFILES: Record<ThreadProfile, ProfileShape> = {
  iso: { label: "ISO 60°", depth: 0.61343, half: 30, crest: 0.125 },
  trap: { label: "Trapèze 30° (Tr)", depth: 0.5, half: 15, crest: 0.366 },
  acme: { label: "ACME 29°", depth: 0.5, half: 14.5, crest: 0.3707 },
  square: { label: "Carré", depth: 0.5, half: 0, crest: 0.5 },
};

export interface ThreadSpec {
  id: string;
  label: string;
  /** Nominal (major) diameter and pitch, mm. */
  D: number;
  pitch: number;
  profile: ThreadProfile;
  note?: string;
}

const INCH = 25.4; // exact by definition
const round4 = (x: number) => Math.round(x * 10000) / 10000;
const unc = (name: string, frac: number, tpi: number, note?: string): ThreadSpec =>
  ({ id: name, label: name + " UNC", D: round4(frac * INCH), pitch: round4(INCH / tpi), profile: "iso", note });

/**
 * Standard threads. Metric coarse pitches are ISO 261; unified coarse UNC diameters and pitches follow from the inch
 * definition (D = fraction × 25.4 mm, P = 25.4 / threads per inch); trapezoidal Tr sizes are the coarse series of ISO 2904.
 */
export const THREAD_SPECS: ThreadSpec[] = [
  ...Object.entries(METRIC_COARSE_PITCH).map(([size, pitch]): ThreadSpec => ({ id: size, label: size, D: Number(size.slice(1)), pitch, profile: "iso" })),
  unc("1/4-20", 0.25, 20, "Pas photo (« Kodak ») : fixation d'appareil photo sur trépied"),
  unc("3/8-16", 0.375, 16, "Gros trépied et têtes de trépied"),
  unc("1/2-13", 0.5, 13),
  unc("5/8-11", 0.625, 11),
  unc("3/4-10", 0.75, 10),
  { id: "Tr10x2", label: "Tr10×2", D: 10, pitch: 2, profile: "trap" },
  { id: "Tr12x3", label: "Tr12×3", D: 12, pitch: 3, profile: "trap" },
  { id: "Tr16x4", label: "Tr16×4", D: 16, pitch: 4, profile: "trap" },
  { id: "Tr20x4", label: "Tr20×4", D: 20, pitch: 4, profile: "trap" },
  { id: "Tr24x5", label: "Tr24×5", D: 24, pitch: 5, profile: "trap" },
];

export const threadSpec = (id: string | undefined): ThreadSpec | undefined => THREAD_SPECS.find((s) => s.id === id);

/** Standards whose nominal diameter matches `D` (mm), metric coarse first. */
export const specsForDiameter = (D: number): ThreadSpec[] => THREAD_SPECS.filter((s) => Math.abs(s.D - D) < 0.06);

/** Depth of the thread for a profile and pitch. */
export interface PrintAdvice {
  /** "warn": borderline, "bad": supports (or another profile / pitch) are needed. */
  level: "warn" | "bad";
  text: string;
}

const fm = (v: number) => String(Math.round(v * 100) / 100).replace(".", ",");

/**
 * Printability of a thread printed with its axis vertical (FDM, layers of `layer` mm, nozzle `nozzle` mm).
 * Each layer of a flank sticks out by layer / tan(flank angle from horizontal): independent of the pitch.
 * Up to about one line width it prints without support; beyond, the flank sags. The pitch only matters for the
 * depth of the thread, which must span several layers to be formed at all.
 * These are rules of thumb of FDM printing, not measurements on a given printer.
 */
export function threadPrintAdvice(profile: ThreadProfile | undefined, pitch: number, layer = 0.2, nozzle = 0.4): PrintAdvice | null {
  if (!(pitch > 0)) return null;
  const p = THREAD_PROFILES[profile ?? "iso"];
  const depth = p.depth * pitch;
  const offset = p.half < 0.5 ? Infinity : layer / Math.tan((p.half * Math.PI) / 180);
  const tail = " Valable axe vertical (couches de 0,2 mm, buse de 0,4 mm) ; les supports se retirent très mal d'un filet.";
  if (p.half < 0.5) {
    return { level: "bad", text: `Filet carré : le dessous de chaque filet est plat. Debout, il faut des supports. Préférez un profil ISO 60° ou imprimez la pièce couchée.${tail}` };
  }
  if (offset > nozzle) {
    return { level: "bad", text: `Flancs à ${fm(p.half)}° de l'horizontale : chaque couche déborde de ${fm(offset)} mm, plus qu'une largeur de ligne. Debout, le filet s'affaisse sans support. Préférez un profil ISO 60° (${fm(layer / Math.tan(Math.PI / 6))} mm par couche) ou imprimez la pièce couchée.${tail}` };
  }
  if (depth < 3 * layer) {
    return { level: "bad", text: `Pas de ${fm(pitch)} mm : le filet ne fait que ${fm(depth)} mm de profondeur, moins de 3 couches. Il sera mal formé, quelle que soit l'orientation. Utilisez un pas d'au moins 1,5 mm, un insert ou un écrou métallique.` };
  }
  if (depth < 4 * layer) {
    return { level: "warn", text: `Pas de ${fm(pitch)} mm : profondeur de ${fm(depth)} mm, 3 à 4 couches seulement. Le filet est faisable mais approximatif : bon refroidissement, couches de 0,2 mm ou moins, et prévoyez du jeu. À partir de 1,5 mm, c'est plus confortable.` };
  }
  return null;
}

export const threadDepth = (profile: ThreadProfile | undefined, pitch: number) => THREAD_PROFILES[profile ?? "iso"].depth * pitch;

/**
 * ISO 965-1 fundamental deviations (µm on the diameter), from the pitch P in mm.
 * - g (external, es) and G (internal, EI): 15 + 11 P, checked against published tables (P 0.8 → 24, P 1 → 26).
 * - h and H: 0.
 * - f and e (external): 30 + 11 P and 50 + 11 P. These are approximations: the published tables round differently
 *   (P 1 → f 40, e 60, i.e. 1 µm off), which is far below what an FDM printer reproduces.
 * ISO 965 covers ISO 60° metric threads; for the other profiles (UNC, Tr, ACME, square) the same formulas are used by analogy.
 */
export const EXTERNAL_POSITIONS = ["h", "g", "f", "e"] as const;
export const INTERNAL_POSITIONS = ["H", "G"] as const;

export function isoDeviation(pos: string | undefined, pitch: number): number {
  const base = pos === "g" || pos === "G" ? 15 : pos === "f" ? 30 : pos === "e" ? 50 : null;
  return base === null ? 0 : (base + 11 * pitch) / 1000;
}

/** Typed clearance on the diameter (mm): a fixed amount plus a percentage of the nominal diameter. */
export const typedClearance = (fit: { extra: number; pct?: number } | undefined, D: number): number =>
  Math.max(0, fit?.extra ?? 0) + (Math.max(0, fit?.pct ?? 0) / 100) * D;

/** Radial shift (mm) of an external thread's profile towards the axis: half of the ISO deviation plus the typed clearance. */
export const externalShift = (fit: { pos: string; extra: number; pct?: number } | undefined, pitch: number, D: number): number =>
  Math.max(0, isoDeviation(fit?.pos, pitch) + typedClearance(fit, D)) / 2;

/** Radial shift (mm) of an internal thread's profile away from the axis (position G; H gives 0). */
export const internalShift = (pos: string | undefined, pitch: number): number => isoDeviation(pos, pitch) / 2;
