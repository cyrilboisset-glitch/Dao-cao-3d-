// The CAD engine: replays the feature list with a checkpoint cache (only what changed is
// recomputed), rejects results that are not watertight, and meshes the final shape.
import { measureVolume, type Shape3D } from "replicad";
import type { BoolMode, ComputeResult, DocumentModel, Feature, FeatureStatus, SketchFeature, TextureFeature } from "../model/types";
import { PATTERN_SOURCES } from "../model/doc";
import {
  FeatureError, patternMoves, buildShell, cutThread, cutHoleThread, buildChamfer, buildText, buildExtrude, buildFillet, buildHole, buildPrimitive, buildRevolve, combine,
} from "./build";
import { buildImported } from "./meshsolid";
import { buildPocket } from "./pocket";
import { fastTopology } from "./topology";
import { applyTextures } from "./texturize";
import { isWatertightShape, meshShape, toBinaryStl, type MeshOptions } from "./mesh";
import { to3mf, toObj } from "./formats";

export type ExportFormat = "stl" | "3mf" | "obj";

interface Entry {
  json: string;
  /** Shape after this feature (same object as the previous entry when the feature adds none). */
  shape: Shape3D | null;
  /** True when this entry created `shape` (and must free it). */
  owned: boolean;
  status: FeatureStatus;
  validated: boolean;
}

/** Converts OpenCascade exceptions (opaque WebAssembly objects) and errors into a French message. */
export function describeError(e: unknown): string {
  if (e instanceof FeatureError) return e.message;
  const text = e instanceof Error ? e.message : String(e);
  if (typeof WebAssembly !== "undefined" && e instanceof (WebAssembly as unknown as { Exception: new () => object }).Exception) {
    return "Cette opération est impossible sur cette pièce (le moteur géométrique l'a refusée).";
  }
  if (/StdFail|BRep_API|not done/i.test(text)) return "Cette opération est impossible sur cette pièce (le moteur géométrique l'a refusée).";
  return text || "Erreur inattendue.";
}

export class Engine {
  private cache: Entry[] = [];
  private lastKey = "";
  private lastMesh: ComputeResult["mesh"] = null;
  private lastTex: TextureFeature[] = [];
  private texInfo: Record<string, FeatureStatus> = {};

  /** Diagonal of the current bounding box, used to size "through all" tools. */
  private bigLen(shape: Shape3D | null): number {
    if (!shape) return 1000;
    const b = shape.boundingBox.bounds;
    return 2 * Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]) + 100;
  }

  private release(from: number) {
    for (let i = this.cache.length - 1; i >= from; i--) {
      const e = this.cache[i];
      if (e.owned && e.shape) {
        try { e.shape.delete(); } catch { /* already freed */ }
      }
    }
    this.cache.length = from;
    this.lastKey = "";
  }

  reset() {
    this.release(0);
    this.lastMesh = null;
  }

  /** The solid an operation adds or removes (before it is combined), or null for operations that work on the whole part. */
  private toolOf(f: Feature, prev: Shape3D | null, sketches: Map<string, SketchFeature>): { tool: Shape3D; mode: BoolMode } | null {
    switch (f.kind) {
      case "primitive": return { tool: buildPrimitive(f), mode: f.mode };
      case "mesh": return { tool: buildImported(f), mode: f.mode };
      case "extrude": {
        const sk = sketches.get(f.sketch);
        if (!sk) throw new FeatureError("L'esquisse de cette extrusion n'existe plus.");
        return { tool: buildExtrude(f, sk, this.bigLen(prev)), mode: f.mode };
      }
      case "revolve": {
        const sk = sketches.get(f.sketch);
        if (!sk) throw new FeatureError("L'esquisse de cette révolution n'existe plus.");
        return { tool: buildRevolve(f, sk), mode: f.mode };
      }
      case "hole": return { tool: buildHole(f, this.bigLen(prev)), mode: "cut" };
      default: return null;
    }
  }

  private apply(f: Feature, prev: Shape3D | null, sketches: Map<string, SketchFeature>, byId: Map<string, Feature>): { shape: Shape3D | null; owned: boolean; note?: string } {
    switch (f.kind) {
      case "pattern": {
        if (!prev) throw new FeatureError("Il faut un volume avant une répétition.");
        const src = byId.get(f.source);
        if (!src || src.suppressed || !PATTERN_SOURCES.has(src.kind)) throw new FeatureError("L'opération à répéter n'existe plus ou est désactivée.");
        const made = this.toolOf(src, prev, sketches);
        if (!made) throw new FeatureError("Cette opération ne peut pas être répétée.");
        let acc: Shape3D = prev;
        let accOwned = false;
        try {
          for (const move of patternMoves(f)) {
            const copy = move(made.tool.clone()); // replicad transforms consume their input: work on a clone
            let next: Shape3D;
            try { next = combine(acc, copy, made.mode); } finally { copy.delete(); }
            if (accOwned) acc.delete();
            acc = next;
            accOwned = true;
          }
        } finally { made.tool.delete(); }
        if (!accOwned) throw new FeatureError("La répétition ne produit aucune copie.");
        return { shape: acc, owned: true };
      }
      case "sketch":
        return { shape: prev, owned: false };
      case "primitive": {
        const tool = buildPrimitive(f);
        const out = combine(prev, tool, f.mode);
        return { shape: out, owned: true };
      }
      case "mesh":
        return { shape: combine(prev, buildImported(f), f.mode), owned: true };
      case "extrude": {
        const sk = sketches.get(f.sketch);
        if (!sk) throw new FeatureError("L'esquisse de cette extrusion n'existe plus.");
        const tool = buildExtrude(f, sk, this.bigLen(prev));
        return { shape: combine(prev, tool, f.mode), owned: true };
      }
      case "revolve": {
        const sk = sketches.get(f.sketch);
        if (!sk) throw new FeatureError("L'esquisse de cette révolution n'existe plus.");
        return { shape: combine(prev, buildRevolve(f, sk), f.mode), owned: true };
      }
      case "hole": {
        if (!prev) throw new FeatureError("Il faut un volume pour percer un trou.");
        if (f.existing) {
          if (!f.thread?.helical || f.thread.kind !== "tap") return { shape: prev, owned: false };
          return { shape: cutHoleThread(prev, f), owned: true };
        }
        const bored = combine(prev, buildHole(f, this.bigLen(prev)), "cut");
        if (!(f.thread?.helical && f.thread.kind === "tap")) return { shape: bored, owned: true };
        try { return { shape: cutHoleThread(bored, f), owned: true }; } finally { bored.delete(); }
      }
      case "fillet":
        if (!prev) throw new FeatureError("Il faut un volume pour arrondir une arête.");
        return { shape: buildFillet(prev, f), owned: true };
      case "chamfer":
        if (!prev) throw new FeatureError("Il faut un volume pour chanfreiner une arête.");
        return { shape: buildChamfer(prev, f), owned: true };
      case "thread":
        if (!prev) throw new FeatureError("Il faut une tige pour y tailler un filet.");
        return { shape: cutThread(prev, f), owned: true };
      case "texture":
        // the relief is applied to the mesh once all the solid operations are done (see compute)
        if (!prev) throw new FeatureError("Il faut un volume pour y appliquer une texture.");
        return { shape: prev, owned: false };
      case "text": {
        const r = buildText(prev, f);
        return { shape: r.shape, owned: true, note: r.note };
      }
      case "pocket": {
        if (!prev) throw new FeatureError("Il faut un volume pour l'évider.");
        const r = buildPocket(prev, f);
        return { shape: r.shape, owned: true, note: r.note };
      }
      case "shell":
        if (!prev) throw new FeatureError("Il faut un volume pour créer une coque.");
        return { shape: buildShell(prev, f), owned: true };
    }
  }

  /** Recomputes entries from index `from` on, using the document's features. */
  private runFrom(from: number, features: Feature[], jsons: string[]) {
    const sketches = new Map<string, SketchFeature>();
    const byId = new Map<string, Feature>();
    for (const f of features) { byId.set(f.id, f); if (f.kind === "sketch") sketches.set(f.id, f); }
    for (let i = from; i < features.length; i++) {
      const prev = i > 0 ? this.cache[i - 1].shape : null;
      let entry: Entry;
      try {
        const r = this.apply(features[i], prev, sketches, byId);
        entry = { json: jsons[i], shape: r.shape, owned: r.owned, status: r.note ? { ok: true, note: r.note } : { ok: true }, validated: !r.owned };
      } catch (e) {
        entry = { json: jsons[i], shape: prev, owned: false, status: { ok: false, message: describeError(e) }, validated: true };
      }
      this.cache.push(entry);
    }
  }

  compute(doc: Pick<DocumentModel, "features">, optIn: MeshOptions): ComputeResult {
    fastTopology();
    let opt = optIn;
    const t0 = performance.now();
    const features = doc.features;
    const jsons = features.map((f) => JSON.stringify(f));
    let k = 0;
    while (k < this.cache.length && k < jsons.length && this.cache[k].json === jsons[k]) k++;
    this.release(k);
    const recomputedFrom = k;
    this.runFrom(k, features, jsons);

    const finalShape = () => (this.cache.length ? this.cache[this.cache.length - 1].shape : null);
    // textures are relief applied to the mesh once the solid is done; they need the face descriptors
    const texFeats = features.filter((f, i): f is TextureFeature => f.kind === "texture" && !!this.cache[i]?.status.ok);
    this.lastTex = texFeats;
    if (texFeats.length) opt = { ...opt, detail: true };
    const key = jsons.join("|") + `@${opt.tolerance}/${opt.angularTolerance}/${opt.detail}`;
    let mesh: ComputeResult["mesh"] = null;
    if (key === this.lastKey && this.lastMesh) {
      mesh = this.lastMesh;
    } else {
      // Mesh the final shape. If it is not watertight, find which feature broke it, reject that
      // feature (keep the previous shape) and replay the rest. OpenCascade can return a broken
      // solid WITHOUT raising an error, so this check is what guarantees a printable result.
      for (let guard = 0; guard < features.length + 1; guard++) {
        const shape = finalShape();
        if (!shape) break;
        mesh = meshShape(shape, opt);
        if (mesh.watertight) break;
        let bad = -1;
        for (let i = 0; i < this.cache.length; i++) {
          const e = this.cache[i];
          if (!e.owned || !e.shape || e.validated) continue;
          if (isWatertightShape(e.shape)) e.validated = true;
          else { bad = i; break; }
        }
        if (bad < 0) break; // cannot attribute it: the mesh is reported as not watertight
        const e = this.cache[bad];
        const prev = bad > 0 ? this.cache[bad - 1].shape : null;
        try { e.shape?.delete(); } catch { /* ignore */ }
        this.release(bad + 1);
        this.cache[bad] = {
          json: e.json, shape: prev, owned: false, validated: true,
          status: { ok: false, message: "Résultat invalide (la pièce ne serait plus étanche) : cette opération est refusée." },
        };
        this.runFrom(bad + 1, features, jsons);
        mesh = null;
      }
      if (!mesh) {
        const shape = finalShape();
        mesh = shape ? meshShape(shape, opt) : null;
      }
      this.texInfo = {};
      if (mesh && texFeats.length) {
        const out = applyTextures(mesh, texFeats);
        mesh = out.mesh;
        for (const f of texFeats) this.texInfo[f.id] = out.errors[f.id] ? { ok: false, message: out.errors[f.id] } : { ok: true, note: out.notes[f.id] };
      }
      this.lastKey = key;
      this.lastMesh = mesh;
    }

    const statuses: Record<string, FeatureStatus> = {};
    features.forEach((f, i) => (statuses[f.id] = this.texInfo[f.id] ?? this.cache[i]?.status ?? { ok: true }));
    return { statuses, mesh, ms: performance.now() - t0, recomputed: features.length - recomputedFrom };
  }

  /** Current final shape (after compute). */
  get shape(): Shape3D | null {
    return this.cache.length ? this.cache[this.cache.length - 1].shape : null;
  }

  /** Exports the current shape as binary STL at the given precision. */
  exportStl(tolerance: number, format: ExportFormat = "stl", name = "piece") {
    const shape = this.shape;
    if (!shape) throw new FeatureError("Rien à exporter : la pièce est vide.");
    // the angular limit follows the requested precision, otherwise small round holes would not get finer
    const angularTolerance = Math.min(0.3, Math.max(0.05, tolerance * 3));
    let mesh = meshShape(shape, { tolerance, angularTolerance, detail: this.lastTex.length > 0 });
    if (this.lastTex.length) mesh = applyTextures(mesh, this.lastTex).mesh;
    return {
      bytes: format === "3mf" ? to3mf(mesh, name) : format === "obj" ? toObj(mesh, name) : toBinaryStl(mesh),
      triangles: mesh.triangles,
      watertight: mesh.watertight,
      bbox: mesh.bbox,
      volume: this.lastTex.length ? mesh.volume : measureVolume(shape),
    };
  }
}
