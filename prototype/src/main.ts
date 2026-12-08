import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { FromWorker, MeshData, StepResult, ToWorker } from "./protocol";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ------------------------------------------------------------------ worker --
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const send = (m: ToWorker) => worker.postMessage(m);

// ------------------------------------------------------------------ viewer --
const host = $("view");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1624);
const camera = new THREE.PerspectiveCamera(40, 1, 1, 2000);
camera.up.set(0, 0, 1); // Z up, like most CAD tools
camera.position.set(95, -110, 80);
scene.add(new THREE.HemisphereLight(0xffffff, 0x334466, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(100, -80, 200);
scene.add(sun);
const grid = new THREE.GridHelper(200, 20, 0x3a4a6b, 0x1f2b44);
grid.rotation.x = Math.PI / 2;
scene.add(grid);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 15);
controls.enableDamping = true;
controls.update();

const partMat = new THREE.MeshStandardMaterial({ color: 0x8fb4ff, roughness: 0.55, metalness: 0.1 });
const edgeMat = new THREE.LineBasicMaterial({ color: 0x0b1220 });
let partMesh: THREE.Mesh | null = null;
let partEdges: THREE.LineSegments | null = null;

function showMesh(m: MeshData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.vertices, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
  g.setIndex(new THREE.BufferAttribute(m.triangles, 1));
  const eg = new THREE.BufferGeometry();
  eg.setAttribute("position", new THREE.BufferAttribute(m.edgeLines, 3));
  if (!partMesh) {
    partMesh = new THREE.Mesh(g, partMat);
    partEdges = new THREE.LineSegments(eg, edgeMat);
    scene.add(partMesh, partEdges);
  } else {
    partMesh.geometry.dispose();
    partEdges!.geometry.dispose();
    partMesh.geometry = g;
    partEdges!.geometry = eg;
  }
}

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(host);
resize();

// Frame-time tracking: tells us whether the UI thread stays responsive while the worker computes.
const frames = { last: performance.now(), worst: 0, sum: 0, n: 0, tracking: false };
function loop(t: number) {
  const dt = t - frames.last;
  frames.last = t;
  if (frames.tracking) {
    frames.worst = Math.max(frames.worst, dt);
    frames.sum += dt;
    frames.n++;
  }
  if (frames.tracking && partMesh) {
    // Auto-rotate during the benchmark so dropped frames are visible.
    camera.position.applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.01);
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// -------------------------------------------------------------------- state --
const state = {
  ready: false,
  initMs: 0,
  busy: false, // a live rebuild is in flight
  pending: null as null | { radius: number; tolerance: number },
  nextId: 1,
  liveMs: [] as number[],
  steps: [] as StepResult[],
  sliderMs: [] as number[],
  benching: false,
  lastTriangles: 0,
  watertight: null as null | boolean,
  stlBytes: 0,
  stlMs: 0,
};

const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${ms.toFixed(0)} ms`);
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
};

// ----------------------------------------------------------------- live path --
const slider = $<HTMLInputElement>("radius");

function requestRebuild(radius: number, tolerance: number) {
  if (state.busy) {
    state.pending = { radius, tolerance }; // coalesce: only the latest value is kept
    return;
  }
  state.busy = true;
  send({ type: "rebuild", id: state.nextId++, radius, tolerance });
}

slider.addEventListener("input", () => {
  const r = parseFloat(slider.value);
  $("rval").textContent = `${r.toFixed(1).replace(".", ",")} mm`;
  requestRebuild(r, 0.3); // light mesh while dragging
});
slider.addEventListener("change", () => {
  requestRebuild(parseFloat(slider.value), 0.05); // fine mesh on release
});

// ----------------------------------------------------------------- worker rx --
worker.onmessage = (ev: MessageEvent<FromWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case "ready":
      state.ready = true;
      state.initMs = m.ms;
      $("status").textContent = `Moteur prêt (chargé en ${fmt(m.ms)})`;
      slider.disabled = false;
      $<HTMLButtonElement>("bench").disabled = false;
      $<HTMLButtonElement>("stl").disabled = false;
      requestRebuild(parseFloat(slider.value), 0.05);
      break;
    case "mesh":
      showMesh(m.mesh);
      state.lastTriangles = m.triangles;
      state.watertight = m.mesh.watertight;
      if (!state.benching) {
        state.liveMs.push(m.ms);
        $("live").innerHTML =
          `Recalcul : <b>${fmt(m.ms)}</b> (dont maillage ${fmt(m.meshMs)}) · ${m.triangles.toLocaleString("fr-FR")} triangles · ` +
          (m.mesh.watertight
            ? `<span class="ok">pièce étanche</span>`
            : `<span class="bad">NON étanche (${m.mesh.openEdges} arêtes ouvertes)</span>`);
      }
      state.busy = false;
      if (state.pending) {
        const p = state.pending;
        state.pending = null;
        requestRebuild(p.radius, p.tolerance);
      }
      break;
    case "rebuildFailed":
      $("live").innerHTML =
        `<span class="warn">Un congé de ${m.radius.toFixed(1).replace(".", ",")} mm est impossible ici (arête trop courte ou faces trop étroites). ` +
        `La pièce garde le dernier congé valide.</span><br><span class="muted">${m.message}</span>`;
      state.busy = false;
      if (state.pending) {
        const p = state.pending;
        state.pending = null;
        requestRebuild(p.radius, p.tolerance);
      }
      break;
    case "step":
      state.steps.push(m.step);
      renderResults(false);
      break;
    case "benchDone":
      state.sliderMs = m.sliderMs;
      frames.tracking = false;
      state.benching = false;
      $<HTMLButtonElement>("bench").disabled = false;
      slider.disabled = false;
      $("status").textContent = "Test terminé";
      renderResults(true);
      break;
    case "stl": {
      state.stlBytes = m.bytes.byteLength;
      state.stlMs = m.ms;
      const url = URL.createObjectURL(new Blob([m.bytes], { type: "model/stl" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "piece-test.stl";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      $("status").textContent = `STL exporté : ${(m.bytes.byteLength / 1024).toFixed(0)} Ko en ${fmt(m.ms)}`;
      $<HTMLButtonElement>("stl").disabled = false;
      break;
    }
    case "error":
      $("status").textContent = "Erreur";
      $("results").hidden = false;
      renderResults(false);
      $("report").textContent = `ERREUR: ${m.message}\n` + reportText();
      state.busy = false;
      $<HTMLButtonElement>("bench").disabled = false;
      break;
  }
};

$("bench").addEventListener("click", () => {
  state.steps = [];
  state.sliderMs = [];
  state.benching = true;
  state.busy = true; // block live rebuilds while the benchmark owns the worker
  state.pending = null;
  frames.worst = 0; frames.sum = 0; frames.n = 0; frames.tracking = true;
  $<HTMLButtonElement>("bench").disabled = true;
  slider.disabled = true;
  $("status").textContent = "Test en cours… (la pièce tourne : elle doit rester fluide)";
  $("results").hidden = false;
  send({ type: "bench", sliderRuns: 20 });
  // The worker is single-threaded: free the "busy" latch once the bench finishes.
  const off = (e: MessageEvent<FromWorker>) => {
    if (e.data.type === "benchDone") { state.busy = false; worker.removeEventListener("message", off); }
  };
  worker.addEventListener("message", off);
});

$("stl").addEventListener("click", () => {
  $<HTMLButtonElement>("stl").disabled = true;
  $("status").textContent = "Export STL en cours…";
  send({ type: "stl", tolerance: 0.02 });
});

// ------------------------------------------------------------------- results --
function verdict() {
  const med = median(state.sliderMs);
  const fps = frames.n ? 1000 / (frames.sum / frames.n) : 0;
  const failed = state.steps.filter((s) => !s.ok);
  const lines: string[] = [];
  let level: "ok" | "warn" | "bad" = "ok";
  const bump = (l: "warn" | "bad") => { if (level !== "bad") level = l; };
  if (failed.length) { lines.push(`${failed.length} étape(s) en erreur`); bump("bad"); }
  if (med > 400) { lines.push(`congé en direct lent (médiane ${fmt(med)})`); bump("bad"); }
  else if (med > 150) { lines.push(`congé en direct acceptable (médiane ${fmt(med)})`); bump("warn"); }
  else lines.push(`congé en direct fluide (médiane ${fmt(med)})`);
  if (frames.worst > 150) { lines.push(`affichage saccadé (pire image ${fmt(frames.worst)})`); bump("warn"); }
  else lines.push(`affichage fluide (pire image ${fmt(frames.worst)}, ${fps.toFixed(0)} i/s)`);
  if (state.initMs > 8000) { lines.push(`démarrage long (${fmt(state.initMs)})`); bump("warn"); }
  const label = level === "ok" ? "✅ Moteur adapté" : level === "warn" ? "⚠️ Utilisable avec réserves" : "❌ Trop lent ou en erreur";
  return { level, text: `${label} — ${lines.join(" ; ")}` };
}

function reportText() {
  const v = verdict();
  const rows = state.steps.map((s) => `${s.ok ? "OK " : "ERR"} ${s.name}: ${fmt(s.ms)}${s.info ? ` (${s.info})` : ""}`);
  const sm = state.sliderMs;
  return [
    `Verdict: ${v.text}`,
    `Démarrage du moteur: ${fmt(state.initMs)}`,
    ...rows,
    `Curseur (20 recalculs): médiane ${fmt(median(sm))}, p95 ${fmt(pct(sm, 0.95))}, max ${fmt(Math.max(0, ...sm))}`,
    `Affichage pendant le test: pire image ${fmt(frames.worst)}, moyenne ${frames.n ? (1000 / (frames.sum / frames.n)).toFixed(0) : "?"} i/s`,
    `Pièce étanche: ${state.watertight}`,
    `Appareil: ${deviceText().replace(/\n/g, " | ")}`,
  ].join("\n");
}

function renderResults(final: boolean) {
  const t = $<HTMLTableElement>("tbl");
  t.innerHTML =
    `<tr><th>Étape</th><th class="n">Durée</th></tr>` +
    state.steps
      .map((s) => `<tr><td class="${s.ok ? "" : "bad"}">${s.ok ? "" : "✖ "}${s.name}${s.info ? `<br><span class="muted">${s.info}</span>` : ""}</td><td class="n">${fmt(s.ms)}</td></tr>`)
      .join("");
  if (final) {
    const sm = state.sliderMs;
    t.innerHTML += `<tr><td>Curseur : 20 recalculs (congé + maillage)<br><span class="muted">médiane ${fmt(median(sm))} · p95 ${fmt(pct(sm, 0.95))} · max ${fmt(Math.max(0, ...sm))}</span></td><td class="n">${fmt(median(sm))}</td></tr>`;
    const v = verdict();
    const el = $("verdict");
    el.className = v.level;
    el.textContent = v.text;
    $("report").textContent = reportText();
  }
}

$("copy").addEventListener("click", async () => {
  const txt = reportText();
  try { await navigator.clipboard.writeText(txt); $("status").textContent = "Rapport copié"; }
  catch { $("report").textContent = txt; $("status").textContent = "Copie impossible : sélectionnez le texte ci-dessous"; }
});

// -------------------------------------------------------------------- device --
function deviceText() {
  const gl = renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "inconnu";
  const nav = navigator as Navigator & { deviceMemory?: number };
  return [
    `Navigateur: ${navigator.userAgent}`,
    `Cœurs CPU: ${navigator.hardwareConcurrency ?? "?"} · RAM (approx.): ${nav.deviceMemory ?? "?"} Go`,
    `GPU: ${gpu}`,
    `Écran: ${screen.width}×${screen.height} px, densité ${devicePixelRatio}`,
    `WebAssembly: ${typeof WebAssembly === "object" ? "oui" : "non"} · SharedArrayBuffer: ${typeof SharedArrayBuffer === "function" ? "oui" : "non"}`,
  ].join("\n");
}
$("device").textContent = deviceText();
$("hud").textContent = "Moteur : OpenCascade (WASM) via Replicad";

send({ type: "init" });
