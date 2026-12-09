// Mesh file writers: OBJ and 3MF (a ZIP of XML). Millimetres, same checked mesh as the STL export.
import type { MeshResult } from "../model/types";

type M = Pick<MeshResult, "vertices" | "indices">;
const num = (v: number) => (Math.round(v * 1e6) / 1e6).toString();
const enc = new TextEncoder();

export function toObj(mesh: M, name = "piece"): ArrayBuffer {
  const lines: string[] = [`# ${name} — units: mm`, `o ${name.replace(/\s+/g, "_")}`];
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i += 3) lines.push(`v ${num(v[i])} ${num(v[i + 1])} ${num(v[i + 2])}`);
  const idx = mesh.indices;
  for (let i = 0; i < idx.length; i += 3) lines.push(`f ${idx[i] + 1} ${idx[i + 1] + 1} ${idx[i + 2] + 1}`);
  const bytes = enc.encode(lines.join("\n") + "\n");
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

// ------------------------------------------------------------------ minimal ZIP --

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP with stored (uncompressed) entries: enough for 3MF, no dependency. */
export function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (dv: DataView, o: number, v: number) => dv.setUint16(o, v, true);
  const u32 = (dv: DataView, o: number, v: number) => dv.setUint32(o, v, true);
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new Uint8Array(30 + name.length);
    const l = new DataView(lh.buffer);
    u32(l, 0, 0x04034b50); u16(l, 4, 20); u16(l, 6, 0x0800); u16(l, 8, 0); u16(l, 10, 0); u16(l, 12, 0x21);
    u32(l, 14, crc); u32(l, 18, f.data.length); u32(l, 22, f.data.length); u16(l, 26, name.length); u16(l, 28, 0);
    lh.set(name, 30);
    parts.push(lh, f.data);
    const ch = new Uint8Array(46 + name.length);
    const c = new DataView(ch.buffer);
    u32(c, 0, 0x02014b50); u16(c, 4, 20); u16(c, 6, 20); u16(c, 8, 0x0800); u16(c, 10, 0); u16(c, 12, 0); u16(c, 14, 0x21);
    u32(c, 16, crc); u32(c, 20, f.data.length); u32(c, 24, f.data.length); u16(c, 28, name.length);
    u32(c, 42, offset);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  u32(e, 0, 0x06054b50); u16(e, 8, files.length); u16(e, 10, files.length); u32(e, 12, cdSize); u32(e, 16, offset);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

export function to3mf(mesh: M, name = "piece"): ArrayBuffer {
  const esc = (s: string) => s.replace(/[<>&"]/g, "_");
  const v = mesh.vertices;
  const idx = mesh.indices;
  const verts: string[] = [];
  for (let i = 0; i < v.length; i += 3) verts.push(`<vertex x="${num(v[i])}" y="${num(v[i + 1])}" z="${num(v[i + 2])}"/>`);
  const tris: string[] = [];
  for (let i = 0; i < idx.length; i += 3) tris.push(`<triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}"/>`);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${esc(name)}</metadata>
<resources><object id="1" type="model" name="${esc(name)}"><mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh></object></resources>
<build><item objectid="1"/></build>
</model>`;
  const types = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  const zip = zipStored([
    { name: "[Content_Types].xml", data: enc.encode(types) },
    { name: "_rels/.rels", data: enc.encode(rels) },
    { name: "3D/3dmodel.model", data: enc.encode(model) },
  ]);
  return zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer;
}
