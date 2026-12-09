import { describe, expect, it } from "vitest";
import { crc32, to3mf, toObj, zipStored } from "../src/engine/formats";

// unit tetrahedron
const mesh = {
  vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]),
  indices: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]),
};
const text = (b: ArrayBuffer) => new TextDecoder().decode(new Uint8Array(b));

describe("OBJ", () => {
  it("writes 1-based faces and every vertex", () => {
    const lines = text(toObj(mesh, "ma pièce")).trim().split("\n");
    expect(lines.filter((l) => l.startsWith("v ")).length).toBe(4);
    const faces = lines.filter((l) => l.startsWith("f "));
    expect(faces.length).toBe(4);
    expect(faces[0]).toBe("f 1 3 2");
    expect(lines[0]).toContain("mm");
  });
});

describe("ZIP / 3MF", () => {
  it("crc32 matches the reference value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
  it("is a readable archive with the three 3MF parts", () => {
    const z = new Uint8Array(to3mf(mesh, "ma pièce"));
    const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x04034b50);
    // end of central directory
    const eocd = z.length - 22;
    expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
    expect(dv.getUint16(eocd + 10, true)).toBe(3);
    // walk the central directory and check each entry's CRC against its data
    let o = dv.getUint32(eocd + 16, true);
    const names: string[] = [];
    for (let i = 0; i < 3; i++) {
      expect(dv.getUint32(o, true)).toBe(0x02014b50);
      const crc = dv.getUint32(o + 16, true);
      const size = dv.getUint32(o + 24, true);
      const nameLen = dv.getUint16(o + 28, true);
      const local = dv.getUint32(o + 42, true);
      names.push(new TextDecoder().decode(z.slice(o + 46, o + 46 + nameLen)));
      const dataStart = local + 30 + dv.getUint16(local + 26, true);
      expect(crc32(z.slice(dataStart, dataStart + size))).toBe(crc);
      o += 46 + nameLen;
    }
    expect(names).toEqual(["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"]);
  });
  it("model has millimetre units and all triangles", () => {
    const raw = text(to3mf(mesh));
    expect(raw).toContain('unit="millimeter"');
    expect((raw.match(/<vertex /g) ?? []).length).toBe(4);
    expect((raw.match(/<triangle /g) ?? []).length).toBe(4);
  });
  it("zipStored handles empty files", () => {
    expect(zipStored([{ name: "a.txt", data: new Uint8Array(0) }]).length).toBe(30 + 5 + 46 + 5 + 22);
  });
});
