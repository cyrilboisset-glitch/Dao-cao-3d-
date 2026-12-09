import type { Feature, HoleFeature, PrimitiveFeature, ThreadFeature, Vec3 } from "./types";
import { THREAD_PROFILES, threadSpec, type ThreadProfile } from "./threads";

/** What a tapped hole asks of the screw that goes into it. */
export interface HoleThread {
  /** Nominal (outer) diameter of the thread, pitch and flank shape. */
  D: number;
  pitch: number;
  profile: ThreadProfile;
  label: string;
}

const fmt = (x: number) => String(Math.round(x * 100) / 100).replace(".", ",");

/**
 * Thread of a tapped hole. A standard size gives its nominal diameter. A custom hole ("custom") keeps the diameter you typed
 * as its inner (core) diameter and the groove goes outwards by half a pitch, so the nominal diameter is hole + pitch.
 */
export function holeThreadInfo(h: HoleFeature): HoleThread | null {
  const t = h.thread;
  if (!t || t.kind !== "tap") return null;
  if (t.size === "custom") {
    if (!(typeof t.pitch === "number" && t.pitch > 0) || !(h.dia > 0)) return null;
    const profile = t.profile ?? "iso";
    return { D: h.dia + t.pitch, pitch: t.pitch, profile, label: `Ø${fmt(h.dia + t.pitch)} pas ${fmt(t.pitch)} (${THREAD_PROFILES[profile].label})` };
  }
  const s = threadSpec(t.size);
  return s ? { D: s.D, pitch: s.pitch, profile: s.profile, label: s.label } : null;
}

export const tappedHoles = (features: Feature[]): HoleFeature[] =>
  features.filter((f): f is HoleFeature => f.kind === "hole" && !f.suppressed && holeThreadInfo(f) !== null);

const AXIS: Record<string, number> = { x: 0, y: 1, z: 2 };
// The rod's size is measured on the mesh (tessellation), so it matches its cylinder only to about a hundredth of a millimetre.
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** The cylinder primitive a thread's rod was made from, if the rod is exactly that cylinder. */
export function rodSource(features: Feature[], t: ThreadFeature): PrimitiveFeature | null {
  const a = t.dir.findIndex((c) => Math.abs(c) > 0.5);
  if (a < 0) return null;
  const min = t.dir[a] > 0 ? t.point[a] : t.point[a] - t.rodLen;
  return features.find((f): f is PrimitiveFeature =>
    f.kind === "primitive" && f.shape === "cylinder" && AXIS[f.axis] === a && near(f.p.r ?? -1, t.r) && near(f.p.h ?? -1, t.rodLen) &&
    near(f.pos[a], min) && [0, 1, 2].every((i) => i === a || near(f.pos[i], t.point[i]))) ?? null;
}

export type Adapted = { changed: Feature[]; warning?: string } | { error: string };

/**
 * Makes a thread fit a tapped hole: pitch and profile come from the hole, and the rod takes the hole's nominal diameter
 * (the rod's own cylinder is resized when it is a simple cylinder; otherwise only the thread is adapted).
 */
export function adaptThreadToHole(features: Feature[], threadId: string, holeId: string): Adapted {
  const h = features.find((f): f is HoleFeature => f.id === holeId && f.kind === "hole");
  const info = h ? holeThreadInfo(h) : null;
  if (!h) return { error: "Le filet ou le trou est introuvable." };
  if (!info) return { error: "Ce trou n'est pas taraudé." };
  return adaptThreadToInfo(features, threadId, info, holeId);
}

/** Same adaptation from a thread description (e.g. read from a tapped hole of another project, then `from` says where it came from). */
export function adaptThreadToInfo(features: Feature[], threadId: string, info: HoleThread, pair: string, from?: ThreadFeature["pairFrom"]): Adapted {
  const t = features.find((f): f is ThreadFeature => f.id === threadId && f.kind === "thread");
  if (!t) return { error: "Le filet ou le trou est introuvable." };
  const R = info.D / 2;
  const src = rodSource(features, t);
  if (src) {
    const bind = { ...(src.bind ?? {}) };
    delete bind["p.r"]; // a variable bound to the rod's diameter would undo the adaptation
    const rod: PrimitiveFeature = { ...src, p: { ...src.p, r: R }, ...(Object.keys(bind).length ? { bind } : { bind: undefined }) };
    const th: ThreadFeature = { ...t, r: R, pitch: info.pitch, profile: info.profile, pair, pairFrom: from };
    return { changed: [rod, th] };
  }
  const th: ThreadFeature = { ...t, pitch: info.pitch, profile: info.profile, pair, pairFrom: from };
  return {
    changed: [th],
    warning: `La tige n'est pas un cylindre simple : son diamètre (Ø${fmt(t.r * 2)}) n'a pas pu être changé. Le trou demande Ø${fmt(info.D)} : modifiez la tige à la main.`,
  };
}
