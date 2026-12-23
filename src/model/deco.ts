// Outlines of the Christmas decorations (flat shapes, extruded by their thickness).
// Coordinates are in mm, Y is "up" in the drawing; `size` is the overall height (star: the diameter).
import type { Loop, Seg } from "../sketch/profile";
import type { PrimitiveShape, Vec2 } from "./types";

export const DECO_SHAPES = ["star", "moon", "heart", "tree", "snowflake", "bauble", "bell", "cane"] as const;
export type DecoShape = (typeof DECO_SHAPES)[number];
export const isDeco = (s: PrimitiveShape): s is DecoShape => (DECO_SHAPES as readonly string[]).includes(s);

/** `add` outlines are merged together, then the `cut` outlines (holes) are removed. */
export interface DecoOutline {
  add: Loop[];
  cut: Loop[];
}

/** Shapes that have a width to choose: its label and default for a size of 40 mm. */
export const DECO_WIDTH: Partial<Record<DecoShape, { label: string; value: number }>> = {
  moon: { label: "Largeur du croissant", value: 14 },
  snowflake: { label: "Largeur des branches", value: 3 },
  cane: { label: "Épaisseur de la canne", value: 6 },
};

const polygon = (pts: Vec2[]): Loop => ({ kind: "path", segs: pts.map((a, i): Seg => ({ t: "l", a, b: pts[(i + 1) % pts.length] })) });
const circle = (x: number, y: number, r: number): Loop => ({ kind: "circle", c: [x, y], r });
const line = (a: Vec2, b: Vec2): Seg => ({ t: "l", a, b });
const arc = (a: Vec2, m: Vec2, b: Vec2): Seg => ({ t: "a", a, m, b });
const polar = (r: number, deg: number, c: Vec2 = [0, 0]): Vec2 => [c[0] + r * Math.cos((deg * Math.PI) / 180), c[1] + r * Math.sin((deg * Math.PI) / 180)];
/** A straight bar of width w from a to b. */
const bar = (a: Vec2, b: Vec2, w: number): Loop => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n: Vec2 = [(-(b[1] - a[1]) / l) * (w / 2), ((b[0] - a[0]) / l) * (w / 2)];
  return polygon([[a[0] - n[0], a[1] - n[1]], [b[0] - n[0], b[1] - n[1]], [b[0] + n[0], b[1] + n[1]], [a[0] + n[0], a[1] + n[1]]]);
};

/** Throws a French message when the values give no shape. */
export function decoOutline(shape: DecoShape, size: number, o: { n?: number; w?: number } = {}): DecoOutline {
  if (!(size > 0)) throw new Error("La taille doit être supérieure à 0.");
  const S = size;
  const w = o.w ?? ((DECO_WIDTH[shape]?.value ?? 0) * S) / 40;
  if (DECO_WIDTH[shape] && !(w > 0)) throw new Error(`${DECO_WIDTH[shape]!.label} : doit être supérieure à 0.`);
  /** Point given as a fraction of the height, the drawing being centred. */
  const at = (x: number, y: number): Vec2 => [x * S, (y - 0.5) * S];

  switch (shape) {
    case "star": {
      const n = Math.round(o.n ?? 5);
      if (n < 3 || n > 24) throw new Error("Une étoile a entre 3 et 24 branches.");
      const pts = Array.from({ length: 2 * n }, (_, i) => polar(i % 2 ? (S / 2) * 0.45 : S / 2, 90 + (i * 180) / n));
      return { add: [polygon(pts)], cut: [] };
    }
    case "moon": {
      const R = S / 2, r = 0.85 * R, d = w - R + r;
      if (!(w > 2 * (R - r) + 0.01 * R && w < 2 * R - 0.01 * R)) {
        const f = (v: number) => String(Math.round(v * 10) / 10).replace(".", ",");
        throw new Error(`La largeur du croissant doit être entre ${f(0.31 * R)} et ${f(1.98 * R)} mm pour cette taille.`);
      }
      const x = (R * R - r * r + d * d) / (2 * d);
      const y = Math.sqrt(Math.max(0, R * R - x * x));
      const dx = -(-R + Math.max(x, 0)) / 2; // centre the crescent
      const top: Vec2 = [x + dx, y], bottom: Vec2 = [x + dx, -y];
      return { add: [{ kind: "path", segs: [arc(top, [-R + dx, 0], bottom), arc(bottom, [d - r + dx, 0], top)] }], cut: [] };
    }
    case "heart": {
      // two discs and the two tangents down to the tip (drawn with a radius of 1, then scaled)
      const c = 0.9, tip = 2.4, height = tip + 1;
      const k = S / height, down = (tip - 1) / 2;
      const P = (p: Vec2): Vec2 => [p[0] * k, (p[1] + down) * k];
      const dist = Math.hypot(c, tip);
      const tangent = (Math.atan2(-tip, -c) + Math.acos(1 / dist)) * (180 / Math.PI);
      const dipY = Math.sqrt(1 - c * c);
      const dipAngle = Math.atan2(dipY, -c) * (180 / Math.PI);
      const right = polar(1, tangent, [c, 0]), mid = polar(1, (tangent + dipAngle) / 2, [c, 0]);
      const mirror = (p: Vec2): Vec2 => [-p[0], p[1]];
      const T: Vec2 = [0, -tip], dip: Vec2 = [0, dipY];
      return {
        add: [{ kind: "path", segs: [line(P(T), P(right)), arc(P(right), P(mid), P(dip)), arc(P(dip), P(mirror(mid)), P(mirror(right))), line(P(mirror(right)), P(T))] }],
        cut: [],
      };
    }
    case "tree": {
      const half: [number, number][] = [[0.08, 0], [0.08, 0.15], [0.4, 0.15], [0.18, 0.42], [0.32, 0.42], [0.12, 0.68], [0.24, 0.68]];
      const pts = [...half.map(([x, y]) => at(x, y)), at(0, 1), ...half.slice().reverse().map(([x, y]) => at(-x, y))];
      return { add: [polygon(pts)], cut: [] };
    }
    case "snowflake": {
      const R = S / 2;
      if (w > R / 3) throw new Error("Branches trop larges pour ce flocon : réduisez-les.");
      const add: Loop[] = [polygon(Array.from({ length: 6 }, (_, i) => polar(Math.max(1.5 * w, 0.2 * R), 60 * i)))];
      for (let i = 0; i < 6; i++) {
        const a = 90 + 60 * i;
        add.push(bar([0, 0], polar(R, a), w));
        const root = polar(0.55 * R, a);
        for (const side of [-45, 45]) add.push(bar(root, polar(0.32 * R, a + side, root), w));
      }
      return { add, cut: [] };
    }
    case "bauble": {
      const c = (y: number, r: number) => circle(0, (y - 0.5) * S, r * S);
      return { add: [c(0.39, 0.39), polygon([at(-0.12, 0.74), at(0.12, 0.74), at(0.12, 0.87), at(-0.12, 0.87)]), c(0.915, 0.085)], cut: [c(0.915, 0.04)] };
    }
    case "bell": {
      const c = (y: number, r: number) => circle(0, (y - 0.5) * S, r * S);
      const body: Loop = {
        kind: "path",
        segs: [
          line(at(-0.36, 0.22), at(0.36, 0.22)),
          arc(at(0.36, 0.22), at(0.27, 0.42), at(0.24, 0.65)),
          arc(at(0.24, 0.65), at(0, 0.86), at(-0.24, 0.65)),
          arc(at(-0.24, 0.65), at(-0.27, 0.42), at(-0.36, 0.22)),
        ],
      };
      const rim = polygon([at(-0.45, 0.15), at(0.45, 0.15), at(0.45, 0.25), at(-0.45, 0.25)]);
      return { add: [body, rim, c(0.1, 0.1), c(0.915, 0.085)], cut: [c(0.915, 0.04)] };
    }
    case "cane": {
      const Ro = 0.22 * S, Ri = Ro - w;
      if (!(Ri > 0.02 * S)) throw new Error("Canne trop épaisse pour cette taille : réduisez-la.");
      const bot = -S / 2, yc = S / 2 - Ro, end = yc - 0.12 * S;
      return {
        add: [{
          kind: "path",
          segs: [
            line([Ri, bot], [Ro, bot]), line([Ro, bot], [Ro, yc]), arc([Ro, yc], [0, yc + Ro], [-Ro, yc]), line([-Ro, yc], [-Ro, end]),
            line([-Ro, end], [-Ri, end]), line([-Ri, end], [-Ri, yc]), arc([-Ri, yc], [0, yc + Ri], [Ri, yc]), line([Ri, yc], [Ri, bot]),
          ],
        }],
        cut: [],
      };
    }
  }
}

/** An outline as points (arcs sampled), for drawing it as an icon. */
export function loopPoints(l: Loop, steps = 12): Vec2[] {
  if (l.kind === "circle") return Array.from({ length: 4 * steps }, (_, i) => polar(l.r, (i * 90) / steps, l.c));
  if (l.kind !== "path") return [];
  return l.segs.flatMap((s): Vec2[] => {
    if (s.t === "l") return [s.a];
    const [[ax, ay], [mx, my], [bx, by]] = [s.a, s.m, s.b];
    const d = 2 * (ax * (my - by) + mx * (by - ay) + bx * (ay - my));
    if (Math.abs(d) < 1e-9) return [s.a, s.m];
    const sq = (x: number, y: number) => x * x + y * y;
    const cx = (sq(ax, ay) * (my - by) + sq(mx, my) * (by - ay) + sq(bx, by) * (ay - my)) / d;
    const cy = (sq(ax, ay) * (bx - mx) + sq(mx, my) * (ax - bx) + sq(bx, by) * (mx - ax)) / d;
    const deg = (p: Vec2) => (Math.atan2(p[1] - cy, p[0] - cx) * 180) / Math.PI;
    const turn = (from: number, to: number) => (((to - from) % 360) + 360) % 360;
    const a0 = deg(s.a);
    // go round the side that passes through the middle point
    const sweep = turn(a0, deg(s.m)) <= turn(a0, deg(s.b)) ? turn(a0, deg(s.b)) : turn(a0, deg(s.b)) - 360;
    return Array.from({ length: steps }, (_, i) => polar(Math.hypot(ax - cx, ay - cy), a0 + (sweep * i) / steps, [cx, cy]));
  });
}
