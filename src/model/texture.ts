// Library of surface textures: procedural height maps H(s, t) ∈ [0, 1].
// s runs around the part (period 1, so a pattern closes seamlessly on a cylinder or a sphere);
// t is free. One unit of s or t is one "pitch" in mm. No image is involved: nothing to download.

export type TexFamily = "Bâti et pierre" | "Bois et fibres" | "Techniques" | "Organiques";

export interface TextureDef {
  id: string;
  label: string;
  family: TexFamily;
  /** Starting pattern size (mm) and relief height (mm): sensible for FDM, to be adjusted. */
  pitch: number;
  depth: number;
  info: string;
  /** How well the pattern follows a sphere (regular patterns pinch at the poles). */
  sphere: "bon" | "moyen" | "déformé";
  h: (s: number, t: number) => number;
}

// ---------------------------------------------------------------- helpers ----

const fr = (x: number) => x - Math.floor(x);
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const ss = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Deterministic hash of integer coordinates → [0, 1). */
function hash(i: number, j: number, seed = 0): number {
  let h = Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise, periodic in s with `ns` lattice cells (t is free, `nt` cells per unit). */
function vnoise(s: number, t: number, ns: number, nt: number, seed = 0): number {
  const x = s * ns, y = t * nt;
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(mod(i, ns), j, seed), b = hash(mod(i + 1, ns), j, seed);
  const c = hash(mod(i, ns), j + 1, seed), d = hash(mod(i + 1, ns), j + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(s: number, t: number, ns: number, nt: number, oct = 4, seed = 0): number {
  let sum = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise(s, t, ns << o, nt * (1 << o), seed + o * 17);
    tot += amp; amp *= 0.5;
  }
  return sum / tot;
}

/** Cellular (Worley) noise, periodic in s with n cells; distances in cell units. */
function voro(s: number, t: number, n: number, seed = 0): { f1: number; f2: number; id: number } {
  const x = s * n, y = t * n;
  const ci = Math.floor(x), cj = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const i = ci + di, j = cj + dj;
    const wi = mod(i, n);
    const px = i + 0.15 + 0.7 * hash(wi, j, seed), py = j + 0.15 + 0.7 * hash(wi, j, seed + 101);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash(wi, j, seed + 7); } else if (d < f2) f2 = d;
  }
  return { f1, f2, id };
}

const tri = (x: number) => 1 - Math.abs(2 * fr(x) - 1); // triangle wave 0..1..0

// --------------------------------------------------------------- textures ----

const brique = (s: number, t: number) => {
  const rows = 4, r = Math.floor(t * rows), off = (r % 2) * 0.5;
  const x = fr(s + off), y = fr(t * rows);
  const g = Math.min(ss(0, 0.05, x), ss(0, 0.05, 1 - x)) * Math.min(ss(0, 0.12, y), ss(0, 0.12, 1 - y));
  return g * (0.82 + 0.18 * hash(Math.floor(s + off), r, 3));
};

const paves = (s: number, t: number) => {
  const n = 4, r = Math.floor(t * n), off = (r % 2) * 0.5 / n;
  const x = fr((s + off) * n), y = fr(t * n);
  const dx = Math.abs(x - 0.5) * 2, dy = Math.abs(y - 0.5) * 2;
  const d = Math.max(dx, dy) * 0.55 + Math.hypot(dx, dy) * 0.45;
  return ss(1.0, 0.7, d) * (0.75 + 0.25 * hash(Math.floor((s + off) * n), r, 5));
};

const moellons = (s: number, t: number) => {
  const v = voro(s, t, 5, 11);
  return ss(0.02, 0.28, v.f2 - v.f1) * (0.7 + 0.3 * v.id);
};

const roche = (s: number, t: number) => {
  const n = fbm(s, t, 3, 3, 5, 21);
  const ridge = 1 - Math.abs(2 * fbm(s, t, 4, 4, 4, 5) - 1);
  return clamp(0.6 * n + 0.4 * ridge * ridge);
};

const beton = (s: number, t: number) => {
  const base = 0.75 + 0.25 * fbm(s, t, 10, 10, 3, 31);
  const v = voro(s, t, 9, 33);
  const pit = v.id > 0.78 ? ss(0.0, 0.22, v.f1) : 1;
  return clamp(base * pit);
};

const bois = (s: number, t: number) => {
  const warp = 0.35 * fbm(s, t, 2, 3, 3, 41);
  const rings = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t * 9 + warp * 6));
  const fibre = vnoise(s, t, 3, 70, 43);
  return clamp(0.55 * rings + 0.45 * fibre);
};

const planches = (s: number, t: number) => {
  const n = 4, r = Math.floor(t * n);
  const y = fr(t * n);
  const sh = hash(r, 0, 51); // each plank is cut at its own place
  const joint = ss(0, 0.012, fr(s + sh)) * ss(0, 0.012, 1 - fr(s + sh));
  const seam = ss(0, 0.06, y) * ss(0, 0.06, 1 - y);
  const grain = 0.35 + 0.65 * vnoise(s + sh, t, 3, 60, 53 + r);
  return clamp(seam * joint * grain);
};

const bambou = (s: number, t: number) => {
  const n = 4, r = Math.floor(t * n), y = fr(t * n);
  const round = Math.sqrt(Math.max(0, 1 - Math.pow(2 * y - 1, 2))); // round cane
  const node = hash(r, 0, 61); // the nodes of each cane are at their own place
  const d = Math.abs(fr(s * 3 + node) - 0.5); // 0.5 at the node
  const collar = ss(0.43, 0.47, d) * (1 - ss(0.49, 0.5, d)); // raised collar, then the groove of the node
  const fibre = 0.04 * vnoise(s, t, 4, 80, 63);
  return clamp(round * (0.8 + 0.2 * collar) * (1 - 0.35 * ss(0.495, 0.5, d)) + fibre);
};

const ecorce = (s: number, t: number) => {
  const warp = 0.06 * fbm(s, t, 3, 5, 3, 71);
  const x = s * 7 + warp * 40;
  const crack = Math.abs(fr(x) - 0.5) * 2; // 0 in the middle of a ridge valley
  const ridges = ss(0.0, 0.5, crack);
  const n = fbm(s, t, 6, 8, 4, 73);
  return clamp(0.55 * ridges + 0.45 * n);
};

const vannerie = (s: number, t: number) => {
  const n = 4, i = Math.floor(s * n), j = Math.floor(t * n);
  const x = fr(s * n), y = fr(t * n);
  const over = (i + j) % 2 === 0;
  const prof = (u: number) => Math.sqrt(Math.max(0, 1 - Math.pow(2 * u - 1, 2)));
  return clamp(over ? 0.45 + 0.55 * prof(y) * (0.6 + 0.4 * Math.sin(Math.PI * x)) : 0.2 + 0.55 * prof(x) * (0.6 + 0.4 * Math.sin(Math.PI * y)));
};

const cuir = (s: number, t: number) => {
  const v = voro(s, t, 9, 81);
  return clamp(ss(0.0, 0.35, v.f2 - v.f1) * 0.85 + 0.15 * fbm(s, t, 12, 12, 2, 83));
};

const stries = (s: number, t: number) => {
  const g = tri(t * 10);
  return ss(0.05, 0.6, g);
};

const cannelures = (s: number, t: number) => {
  const d = Math.abs(2 * fr(t * 4) - 1); // 1 at the arris between two flutes, 0 in the middle of a flute
  return d >= 0.92 ? 1 : 1 - 0.95 * (1 - (d / 0.92) * (d / 0.92));
};

const moletage = (s: number, t: number) => {
  const n = 8;
  const a = tri((s + t) * n), b = tri((s - t) * n);
  return clamp(Math.min(a, b) * 1.6);
};

const antiderapant = (s: number, t: number) => {
  const n = 4, i = Math.floor(s * n), j = Math.floor(t * n);
  const x = fr(s * n) - 0.5, y = fr(t * n) - 0.5;
  const ang = ((i + j) % 2 === 0 ? 1 : -1) * (Math.PI / 4);
  const c = Math.cos(ang), sn = Math.sin(ang);
  const u = x * c - y * sn, v = x * sn + y * c; // along the rib / across it
  const L = 0.42, W = 0.13;
  const d = Math.hypot(Math.max(Math.abs(u) - (L - W), 0), v);
  return ss(W, W * 0.6, d);
};

const picots = (s: number, t: number) => {
  const n = 8;
  const x = fr(s * n) - 0.5, y = fr(t * n) - 0.5;
  return clamp(1 - 2 * Math.max(Math.abs(x), Math.abs(y)));
};

const nid = (s: number, t: number) => {
  // hexagonal lattice with `n` cells around (period 1 in s), cube-coordinate rounding
  const n = 6, size = 1 / n / Math.sqrt(3);
  const px = s / size, py = t / size;
  const qf = (2 / 3) * px, rf = (-1 / 3) * px + (Math.sqrt(3) / 3) * py;
  let qi = Math.round(qf), ri = Math.round(rf);
  const si = Math.round(-qf - rf);
  const dq = Math.abs(qi - qf), dr = Math.abs(ri - rf), ds = Math.abs(si + qf + rf);
  if (dq > dr && dq > ds) qi = -ri - si; else if (dr > ds) ri = -qi - si;
  const cx = 1.5 * qi * size, cy = size * Math.sqrt(3) * (ri + qi / 2);
  const d = Math.hypot(s - cx, t - cy) / (size * Math.sqrt(3) / 2); // 1 at the middle of a side
  return ss(0.82, 0.96, d); // raised walls, hollow cells
};

const quadrillage = (s: number, t: number) => {
  const n = 6, x = fr(s * n), y = fr(t * n);
  const e = Math.min(x, 1 - x, y, 1 - y);
  return ss(0.06, 0.16, e);
};

const ecailles = (s: number, t: number) => {
  // rows of overlapping discs; the row above hides the one below, so the lower arc of each scale shows
  const n = 6, cw = 1 / n, ch = cw * 0.5, R = cw * 0.62;
  const rr = Math.floor(t / ch);
  let top = -Infinity, h = 0.1;
  for (let r = rr - 1; r <= rr + 2; r++) {
    const off = mod(r, 2) * 0.5 * cw;
    const c = Math.round((s - off) / cw);
    for (let dc = -1; dc <= 1; dc++) {
      const cx = (c + dc) * cw + off, cy = r * ch;
      if (Math.hypot(s - cx, t - cy) < R && r > top) { top = r; h = 0.2 + 0.8 * ss(R, -R, t - cy); }
    }
  }
  return clamp(h);
};

const vagues = (s: number, t: number) => 0.5 + 0.5 * Math.sin(2 * Math.PI * (t * 3 + 0.18 * Math.sin(2 * Math.PI * s * 2)));

const martele = (s: number, t: number) => {
  const v = voro(s, t, 7, 91);
  const r = 0.55;
  return clamp(1 - (1 - ss(0, r, v.f1)) * (0.55 + 0.45 * v.id));
};

const grain = (s: number, t: number) => clamp(0.5 * fbm(s, t, 24, 24, 3, 95) + 0.5 * vnoise(s, t, 60, 60, 97));

const lisse = () => 0;

export const TEXTURES: TextureDef[] = [
  { id: "brique", label: "Briques", family: "Bâti et pierre", pitch: 24, depth: 0.8, info: "Rangées décalées, joints creux.", sphere: "déformé", h: brique },
  { id: "paves", label: "Pavés", family: "Bâti et pierre", pitch: 24, depth: 1, info: "Pavés carrés bombés, décalés.", sphere: "déformé", h: paves },
  { id: "moellons", label: "Pierre (moellons)", family: "Bâti et pierre", pitch: 30, depth: 1.2, info: "Pierres irrégulières séparées par des joints.", sphere: "bon", h: moellons },
  { id: "roche", label: "Roche", family: "Bâti et pierre", pitch: 40, depth: 1.5, info: "Relief rocheux aléatoire.", sphere: "bon", h: roche },
  { id: "beton", label: "Béton brut", family: "Bâti et pierre", pitch: 20, depth: 0.5, info: "Surface rugueuse avec petites cavités.", sphere: "bon", h: beton },
  { id: "bois", label: "Bois (fibres)", family: "Bois et fibres", pitch: 40, depth: 0.5, info: "Veines et fibres le long de la pièce.", sphere: "moyen", h: bois },
  { id: "planches", label: "Planches", family: "Bois et fibres", pitch: 60, depth: 0.7, info: "Planches avec joints et fibres.", sphere: "déformé", h: planches },
  { id: "bambou", label: "Bambou", family: "Bois et fibres", pitch: 60, depth: 1.2, info: "Cannes accolées avec nœuds.", sphere: "déformé", h: bambou },
  { id: "ecorce", label: "Écorce", family: "Bois et fibres", pitch: 40, depth: 1.2, info: "Fissures verticales irrégulières.", sphere: "moyen", h: ecorce },
  { id: "vannerie", label: "Vannerie / rotin", family: "Bois et fibres", pitch: 24, depth: 0.8, info: "Brins tressés dessus-dessous.", sphere: "déformé", h: vannerie },
  { id: "cuir", label: "Cuir grainé", family: "Bois et fibres", pitch: 16, depth: 0.4, info: "Petits galets séparés par des plis.", sphere: "bon", h: cuir },
  { id: "stries", label: "Stries fines", family: "Techniques", pitch: 20, depth: 0.4, info: "Rainures parallèles.", sphere: "moyen", h: stries },
  { id: "cannelures", label: "Cannelures", family: "Techniques", pitch: 24, depth: 1.2, info: "Grosses gorges concaves, comme une colonne.", sphere: "moyen", h: cannelures },
  { id: "moletage", label: "Moletage", family: "Techniques", pitch: 12, depth: 0.5, info: "Losanges croisés pour la prise en main.", sphere: "déformé", h: moletage },
  { id: "antiderapant", label: "Antidérapant", family: "Techniques", pitch: 24, depth: 0.8, info: "Losanges en relief, comme une tôle de sol.", sphere: "déformé", h: antiderapant },
  { id: "picots", label: "Picots", family: "Techniques", pitch: 20, depth: 0.8, info: "Petites pyramides.", sphere: "déformé", h: picots },
  { id: "nid", label: "Nid d'abeille", family: "Techniques", pitch: 30, depth: 0.8, info: "Alvéoles hexagonales.", sphere: "déformé", h: nid },
  { id: "quadrillage", label: "Quadrillage", family: "Techniques", pitch: 24, depth: 0.6, info: "Carrés séparés par des rainures.", sphere: "déformé", h: quadrillage },
  { id: "ecailles", label: "Écailles", family: "Organiques", pitch: 30, depth: 0.8, info: "Écailles qui se recouvrent.", sphere: "déformé", h: ecailles },
  { id: "vagues", label: "Vagues", family: "Organiques", pitch: 30, depth: 0.8, info: "Ondulations douces.", sphere: "moyen", h: vagues },
  { id: "martele", label: "Martelé", family: "Organiques", pitch: 24, depth: 0.5, info: "Cuvettes irrégulières comme du métal martelé.", sphere: "bon", h: martele },
  { id: "grain", label: "Sable / grain fin", family: "Organiques", pitch: 8, depth: 0.2, info: "Bruit très fin.", sphere: "bon", h: grain },
  { id: "lisse", label: "Lisse (aucune)", family: "Organiques", pitch: 20, depth: 0, info: "Aucun relief.", sphere: "bon", h: lisse },
];

export const textureById = (id: string): TextureDef | undefined => TEXTURES.find((t) => t.id === id);
export const TEXTURE_FAMILIES: TexFamily[] = ["Bâti et pierre", "Bois et fibres", "Techniques", "Organiques"];

/** Pattern height, clamped to [0, 1]. */
export function textureHeight(def: TextureDef, s: number, t: number): number {
  const v = def.h(fr(s), t);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
