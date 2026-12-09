// Automatic text layout: word wrap + the largest font size that fills a rectangle.
// Pure functions: the width of a string is given by a `measure(text, size)` callback, so the same
// code runs in the worker (real font metrics) and in the tests (fake metrics).

export interface LayoutOptions {
  /** Line height as a multiple of the size. */
  lineSpacing: number;
  /** Extra space after each letter, as a multiple of the size. */
  letterSpacing: number;
  /** Largest size to try (mm). */
  maxSize?: number;
}

export interface Layout {
  size: number;
  lines: string[];
  /** Width of each line at `size` (letter spacing included). */
  widths: number[];
  /** Distance between two baselines. */
  lineH: number;
  /** Height of the whole block, from the top of the first line's capitals to the bottom of the last line's descenders. */
  blockH: number;
  blockW: number;
  /** False when even the smallest size does not fit. */
  fits: boolean;
}

/** Capital height and descender depth of the bundled font, in em. */
export const CAP = 0.73;
export const DESC = 0.215;
export const MIN_SIZE = 0.8;

export type Measure = (text: string, size: number) => number;

/** Width of a string with the extra letter spacing. */
export function lineWidth(text: string, size: number, measure: Measure, letterSpacing: number): number {
  const n = [...text].length;
  return measure(text, size) + Math.max(0, n - 1) * letterSpacing * size;
}

/** Greedy word wrap of every paragraph (manual line breaks are kept); an over-long word is split by letters. */
export function wrap(text: string, size: number, maxW: number, measure: Measure, letterSpacing: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { out.push(""); continue; }
    let cur = "";
    const push = () => { if (cur) out.push(cur); cur = ""; };
    for (const w of words) {
      const trial = cur ? `${cur} ${w}` : w;
      if (lineWidth(trial, size, measure, letterSpacing) <= maxW) { cur = trial; continue; }
      push();
      if (lineWidth(w, size, measure, letterSpacing) <= maxW) { cur = w; continue; }
      // a single word wider than the line: cut it letter by letter
      let piece = "";
      for (const ch of w) {
        if (piece && lineWidth(piece + ch, size, measure, letterSpacing) > maxW) { out.push(piece); piece = ""; }
        piece += ch;
      }
      cur = piece;
    }
    push();
  }
  return out;
}

function layoutAt(text: string, size: number, maxW: number, measure: Measure, o: LayoutOptions): Layout {
  const lines = wrap(text, size, maxW, measure, o.letterSpacing);
  const widths = lines.map((l) => lineWidth(l, size, measure, o.letterSpacing));
  const lineH = size * o.lineSpacing;
  const blockH = lines.length ? (lines.length - 1) * lineH + size * (CAP + DESC) : 0;
  const blockW = widths.length ? Math.max(...widths) : 0;
  return { size, lines, widths, lineH, blockH, blockW, fits: blockW <= maxW + 1e-6 && blockH <= Infinity };
}

/**
 * Largest size (binary search) such that the wrapped text fits in W × H. A fixed size is laid out
 * as is and may overflow (`fits` then tells it).
 */
export function fitText(text: string, W: number, H: number, measure: Measure, o: LayoutOptions, fixedSize?: number): Layout {
  const clean = text.replace(/\r/g, "");
  if (!clean.trim()) return { size: fixedSize ?? 0, lines: [], widths: [], lineH: 0, blockH: 0, blockW: 0, fits: true };
  if (fixedSize !== undefined) {
    const l = layoutAt(clean, fixedSize, W, measure, o);
    return { ...l, fits: l.blockW <= W + 1e-6 && l.blockH <= H + 1e-6 };
  }
  const ok = (s: number) => { const l = layoutAt(clean, s, W, measure, o); return l.blockW <= W + 1e-6 && l.blockH <= H + 1e-6; };
  let lo = MIN_SIZE, hi = Math.min(o.maxSize ?? 1000, H / (CAP + DESC), 1000);
  if (hi < lo) hi = lo;
  if (!ok(lo)) return { ...layoutAt(clean, lo, W, measure, o), fits: false };
  if (ok(hi)) return { ...layoutAt(clean, hi, W, measure, o), fits: true };
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  // round down to 0.05 mm so the displayed size is stable and still fits
  const s = Math.max(MIN_SIZE, Math.floor(lo * 20) / 20);
  const l = layoutAt(clean, s, W, measure, o);
  return { ...l, fits: l.blockW <= W + 1e-6 && l.blockH <= H + 1e-6 };
}
