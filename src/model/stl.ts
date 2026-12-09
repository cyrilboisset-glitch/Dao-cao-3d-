// STL reader (binary and ASCII) for reference meshes. The result is display-only: OpenCascade cannot boolean a triangle soup.
import type { Vec3 } from "./types";

export interface StlMesh {
  /** Flat triangle soup: 9 numbers per triangle. */
  positions: Float32Array;
  triangles: number;
  bbox: { min: Vec3; max: Vec3 };
  /** Signed-volume sum in mm³ (absolute value; meaningful only for a closed mesh). */
  volume: number;
}

function finish(pos: Float32Array): StlMesh {
  const n = pos.length / 9;
  if (!n) throw new Error("Fichier STL vide.");
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let vol = 0;
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    for (let v = 0; v < 3; v++) {
      for (let a = 0; a < 3; a++) {
        const c = pos[o + v * 3 + a];
        if (!Number.isFinite(c)) throw new Error("Fichier STL invalide (valeur non numérique).");
        if (c < min[a]) min[a] = c;
        if (c > max[a]) max[a] = c;
      }
    }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [pos[o], pos[o + 1], pos[o + 2], pos[o + 3], pos[o + 4], pos[o + 5], pos[o + 6], pos[o + 7], pos[o + 8]];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return { positions: pos, triangles: n, bbox: { min, max }, volume: Math.abs(vol) };
}

export function parseStl(buf: ArrayBuffer): StlMesh {
  if (buf.byteLength >= 84) {
    const dv = new DataView(buf);
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const pos = new Float32Array(n * 9);
      for (let t = 0; t < n; t++) {
        const o = 84 + t * 50 + 12; // skip the normal
        for (let k = 0; k < 9; k++) pos[t * 9 + k] = dv.getFloat32(o + k * 4, true);
      }
      return finish(pos);
    }
  }
  const text = new TextDecoder().decode(buf);
  if (!/^\s*solid/i.test(text)) throw new Error("Ce fichier n'est pas un STL valide.");
  const nums: number[] = [];
  const re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) nums.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (nums.length % 9) throw new Error("Fichier STL ASCII incomplet.");
  return finish(Float32Array.from(nums));
}
