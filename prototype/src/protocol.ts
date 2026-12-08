// Messages exchanged between the UI thread and the CAD engine worker.

export interface MeshData {
  vertices: Float32Array;
  normals: Float32Array;
  triangles: Uint32Array;
  edgeLines: Float32Array;
  /** Mesh integrity check: every edge must be shared by exactly 2 triangles. */
  watertight: boolean;
  openEdges: number;
  nonManifoldEdges: number;
}

export interface StepResult {
  name: string;
  ms: number;
  ok: boolean;
  info?: string;
}

export type ToWorker =
  | { type: "init" }
  | { type: "bench"; sliderRuns: number }
  | { type: "rebuild"; id: number; radius: number; tolerance: number }
  | { type: "stl"; tolerance: number };

export type FromWorker =
  | { type: "ready"; ms: number }
  | { type: "step"; step: StepResult }
  | { type: "benchDone"; sliderMs: number[] }
  | { type: "mesh"; id: number; ms: number; meshMs: number; mesh: MeshData; triangles: number }
  | { type: "rebuildFailed"; id: number; radius: number; message: string }
  | { type: "stl"; ms: number; bytes: ArrayBuffer }
  | { type: "error"; message: string };
