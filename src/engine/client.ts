// Main-thread side of the engine worker. Recalculation requests are coalesced: while one is
// running only the latest request is kept, so a slider never builds a backlog.
import type { ComputeResult, Feature } from "../model/types";
import type { FromWorker, StlResult, ToWorker } from "./worker";

export interface ComputeOptions {
  tolerance: number;
  angularTolerance?: number;
  detail: boolean;
}

type Pending = { features: Feature[]; opt: ComputeOptions; resolve: (r: ComputeResult | null) => void; reject: (e: Error) => void };

export class EngineClient {
  private worker: Worker;
  private rid = 0;
  private busy = false;
  private queued: Pending | null = null;
  private current: { rid: number; p: Pending } | null = null;
  private stlWait = new Map<number, { resolve: (r: StlResult) => void; reject: (e: Error) => void }>();
  private readyResolve!: (ms: number) => void;
  private readyReject!: (e: Error) => void;
  ready: Promise<number>;
  /** Called for failures that are not tied to a request (worker crash). */
  onFatal: (message: string) => void = () => {};

  constructor() {
    // Single-file standalone build (tools/make-standalone.mjs): worker code and WASM are embedded in the page, not fetched.
    const sa = (globalThis as unknown as { __DAO_STANDALONE?: { worker: string; wasm: Uint8Array } }).__DAO_STANDALONE;
    this.worker = sa
      ? new Worker(URL.createObjectURL(new Blob([sa.worker], { type: "text/javascript" })))
      : new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.ready = new Promise((res, rej) => { this.readyResolve = res; this.readyReject = rej; });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => {
      const msg = `Le moteur 3D s'est arrêté : ${ev.message || "erreur inconnue"}`;
      this.readyReject(new Error(msg));
      this.onFatal(msg);
    };
    if (sa) {
      const wasm = sa.wasm.buffer.slice(sa.wasm.byteOffset, sa.wasm.byteOffset + sa.wasm.byteLength) as ArrayBuffer;
      this.worker.postMessage({ type: "init", wasm } satisfies ToWorker, [wasm]);
    } else this.send({ type: "init" });
  }

  private send(m: ToWorker) {
    this.worker.postMessage(m);
  }

  private onMessage(m: FromWorker) {
    if (m.type === "ready") {
      this.readyResolve(m.ms);
    } else if (m.type === "result") {
      const cur = this.current;
      if (cur && cur.rid === m.rid) {
        this.current = null;
        cur.p.resolve(m.result);
      }
      this.busy = false;
      this.pump();
    } else if (m.type === "stl") {
      this.stlWait.get(m.rid)?.resolve(m.stl);
      this.stlWait.delete(m.rid);
      this.busy = false;
      this.pump();
    } else if (m.type === "error") {
      const cur = this.current;
      if (cur && cur.rid === m.rid) {
        this.current = null;
        cur.p.reject(new Error(m.message));
      }
      this.stlWait.get(m.rid)?.reject(new Error(m.message));
      this.stlWait.delete(m.rid);
      this.busy = false;
      this.pump();
    }
  }

  private pump() {
    if (this.busy || !this.queued) return;
    const p = this.queued;
    this.queued = null;
    this.busy = true;
    const rid = ++this.rid;
    this.current = { rid, p };
    this.send({
      type: "compute", rid, features: p.features,
      tolerance: p.opt.tolerance, angularTolerance: p.opt.angularTolerance ?? 0.3, detail: p.opt.detail,
    });
  }

  /** Resolves with null when a newer request replaced this one before it started. */
  compute(features: Feature[], opt: ComputeOptions): Promise<ComputeResult | null> {
    return new Promise((resolve, reject) => {
      if (this.queued) this.queued.resolve(null);
      this.queued = { features, opt, resolve, reject };
      this.pump();
    });
  }

  /** STL export of the shape computed by the last compute() call. */
  exportStl(tolerance: number, format: "stl" | "3mf" | "obj" = "stl", name = "piece"): Promise<StlResult> {
    return new Promise((resolve, reject) => {
      const doIt = () => {
        this.busy = true;
        const rid = ++this.rid;
        this.stlWait.set(rid, { resolve, reject });
        this.send({ type: "stl", rid, tolerance, format, name });
      };
      // wait for the worker to be free, so the shape is the latest one
      const wait = () => (this.busy || this.queued ? setTimeout(wait, 20) : doIt());
      wait();
    });
  }
}
