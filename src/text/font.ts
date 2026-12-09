// The bundled font (Liberation Sans Bold, SIL OFL 1.1) loaded once, with its metrics.
import { loadFont } from "replicad";
import { FONT_BASE64 } from "./fontData";

export const FONT_FAMILY = "dao-sans-bold";
type OFont = Awaited<ReturnType<typeof loadFont>>;
let font: OFont | null = null;
let loading: Promise<OFont> | null = null;

function bytes(): ArrayBuffer {
  const bin = atob(FONT_BASE64);
  const a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return a.buffer;
}

export async function ensureFont(): Promise<OFont> {
  if (font) return font;
  loading ??= loadFont(bytes(), FONT_FAMILY, true).then((f) => (font = f));
  return loading;
}

export function getFont(): OFont | null {
  return font;
}

/** Width in mm of a string at the given size (kerning included). */
export function measureText(text: string, size: number): number {
  return font ? font.getAdvanceWidth(text, size) : text.length * size * 0.6;
}
