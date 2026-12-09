/// <reference lib="webworker" />
// CAD engine worker: all geometry runs here so the UI thread only draws and handles touch.
import opencascade from "replicad-opencascadejs";
import wasmUrl from "replicad-opencascadejs/wasm?url";
import { setOC } from "replicad";
import { ensureFont } from "../text/font";
import { Engine, describeError } from "./engine";
import type { ComputeResult, Feature } from "../model/types";

export type ToWorker =
  | { type: "init"; /** Standalone single-file build: the WASM bytes travel with the message instead of being fetched. */ wasm?: ArrayBuffer }
  | { type: "compute"; rid: number; features: Feature[]; tolerance: number; angularTolerance: number; detail: boolean }
  | { type: "stl"; rid: number; tolerance: number; format?: "stl" | "3mf" | "obj"; name?: string };

export type StlResult = {
  bytes: ArrayBuffer; triangles: number; watertight: boolean; volume: number;
  bbox: { min: [number, number, number]; max: [number, number, number] } | null;
};

export type FromWorker =
  | { type: "ready"; ms: number }
  | { type: "result"; rid: number; result: ComputeResult }
  | { type: "stl"; rid: number; stl: StlResult }
  | { type: "error"; rid: number; message: string };

const engine = new Engine();
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const msg = ev.data;
  try {
    if (msg.type === "init") {
      const t0 = performance.now();
      const bytes = msg.wasm;
      // Emscripten accepts an `instantiateWasm` hook (not in the package's typings)
      const opts = bytes
        ? { instantiateWasm: (imports: WebAssembly.Imports, ok: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => { void WebAssembly.instantiate(bytes, imports).then((r) => ok(r.instance, r.module)); return {}; } }
        : { locateFile: () => wasmUrl };
      setOC(await opencascade(opts as never));
      await ensureFont();
      post({ type: "ready", ms: performance.now() - t0 });
    } else if (msg.type === "compute") {
      const result = engine.compute(
        { features: msg.features },
        { tolerance: msg.tolerance, angularTolerance: msg.angularTolerance, detail: msg.detail },
      );
      const m = result.mesh;
      post({ type: "result", rid: msg.rid, result }, m ? [m.vertices.buffer, m.normals.buffer, m.indices.buffer, m.edgeLines.buffer] : []);
    } else if (msg.type === "stl") {
      const stl = engine.exportStl(msg.tolerance, msg.format ?? "stl", msg.name);
      post({ type: "stl", rid: msg.rid, stl }, [stl.bytes]);
    }
  } catch (e) {
    post({ type: "error", rid: "rid" in msg ? msg.rid : 0, message: describeError(e) });
  }
};
