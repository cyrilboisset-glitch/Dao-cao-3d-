// Three.js viewer: touch/mouse navigation, picking of faces and edges, selection overlays,
// sketches, measures, preset views, orthographic/perspective, PNG capture.
// Rendering is on demand (no continuous loop) to save battery on mobile.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import type { MeshResult, PlaneDef, Vec2, Vec3 } from "../model/types";
import type { ViewName } from "../app";

export interface PickResult {
  face: number | null;
  edge: number | null;
  /** Point on the surface under the pointer (null if nothing hit). */
  point: Vec3 | null;
  /** Id of the (not yet extruded) sketch whose outline, or inside, is under the pointer. */
  sketch?: string | null;
}

export interface SnapResult {
  point: Vec3;
  kind: "vertex" | "midpoint" | "surface";
}

export interface ViewerHandlers {
  onTap: (pick: PickResult, screen: { x: number; y: number }, additive: boolean) => void;
  /** Used instead of onTap while a measure tool is active. */
  onMeasureTap: (snap: SnapResult | null) => void;
}

export interface SketchLines { id?: string; plane: PlaneDef; paths: Vec2[][]; active: boolean }

const PART_COLOR = 0xb9c6dc;
const TEXT_COLOR = 0xe8903c;
const SEL_COLOR = 0xff8a1f;
const HOVER_COLOR = 0x4da3ff;

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private persp = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  private ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 5000);
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  private controls: OrbitControls;
  private host: HTMLElement;
  private handlers: ViewerHandlers;
  private raf = 0;
  private disposed = false;

  private mesh: MeshResult | null = null;
  private partMesh: THREE.Mesh | null = null;
  private refMesh: THREE.Mesh | null = null;
  private partEdges: THREE.LineSegments | null = null;
  private triFace = new Int32Array(0);
  private selFace: THREE.Mesh | null = null;
  private selEdges: LineSegments2 | null = null;
  private hoverFace: THREE.Mesh | null = null;
  private hoverEdge: LineSegments2 | null = null;
  private sketchGroup = new THREE.Group();
  private measureGroup = new THREE.Group();
  private boxHelper: THREE.LineSegments | null = null;
  private labels: { pos: THREE.Vector3; el: HTMLDivElement }[] = [];
  private lineMaterials: LineMaterial[] = [];
  private tintMesh: THREE.Mesh | null = null;
  private sketchData: SketchLines[] = [];
  private selSketch: LineSegments2 | null = null;
  private raycaster = new THREE.Raycaster();
  private target = new THREE.Vector3(0, 0, 10);
  private radius = 60;
  private interacting = false;
  private dprTimer: ReturnType<typeof setTimeout> | null = null;
  private measureMode = false;
  /** True while the camera has not been moved by the user: the view then follows the part's size. */
  private autoFrame = true;
  private framing = false;
  /** Pixels at the bottom / right covered by an overlay panel (phones): the scene is centred in what remains. */
  private inset = { bottom: 0, right: 0 };
  private pointerDown: { x: number; y: number; t: number; multi: boolean } | null = null;
  private touches = new Set<number>();
  private ro: ResizeObserver;
  /** Fires on each view change (so overlays can follow). */
  onViewChange: () => void = () => {};

  constructor(host: HTMLElement, handlers: ViewerHandlers) {
    this.host = host;
    this.handlers = handlers;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.domElement.style.touchAction = "none";
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.setAttribute("data-testid", "viewer-canvas");
    host.prepend(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x101826);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4660, 1.0));
    const head = new THREE.DirectionalLight(0xffffff, 1.7);
    head.position.set(0.4, 0.3, 1);
    this.persp.add(head);
    this.ortho.add(head.clone());
    this.scene.add(this.persp, this.ortho);
    this.persp.up.set(0, 0, 1);
    this.ortho.up.set(0, 0, 1);

    // Build plate (Elegoo Centauri Carbon 2: 256 x 256 mm) and axes.
    const grid = new THREE.GridHelper(256, 16, 0x41557a, 0x233049);
    grid.rotation.x = Math.PI / 2;
    this.scene.add(grid);
    const axes = new THREE.AxesHelper(12);
    this.scene.add(axes);
    this.scene.add(this.sketchGroup, this.measureGroup);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.addEventListener("change", () => {
      if (!this.framing) this.autoFrame = false;
      this.updateClipping();
      this.requestRender();
      this.onViewChange();
    });
    this.controls.addEventListener("start", () => this.setInteracting(true));
    this.controls.addEventListener("end", () => this.setInteracting(false));

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointercancel", this.onPointerCancel);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerleave", () => this.setHover(null, null));
    el.addEventListener("contextmenu", (e) => e.preventDefault()); // right-click pans, long-press must not open the browser menu

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.setView("iso");
  }

  // ------------------------------------------------------------- lifecycle --

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    for (const l of this.labels) l.el.remove();
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.persp.aspect = w / h;
    this.applyViewOffset();
    this.updateOrthoFrustum();
    for (const m of this.lineMaterials) m.resolution.set(w, h);
    this.autoFrameIfNeeded();
    this.requestRender();
    this.onViewChange();
  }

  requestRender() {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private render() {
    if (this.disposed) return;
    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
  }

  /** Lower resolution while moving the camera (smoother on a low-end tablet). */
  private setInteracting(on: boolean) {
    this.interacting = on;
    if (this.dprTimer) clearTimeout(this.dprTimer);
    if (on) {
      if ((devicePixelRatio || 1) > 1) this.renderer.setPixelRatio(1);
    } else {
      this.dprTimer = setTimeout(() => {
        this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
        this.resize();
      }, 250);
    }
  }

  get isInteracting() { return this.interacting; }

  // ----------------------------------------------------------------- camera --

  setInset(bottom: number, right: number) {
    if (bottom === this.inset.bottom && right === this.inset.right) return;
    this.inset = { bottom, right };
    this.applyViewOffset();
    this.updateOrthoFrustum();
    this.autoFrameIfNeeded();
    this.requestRender();
  }

  private applyViewOffset() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const { bottom, right } = this.inset;
    for (const cam of [this.persp, this.ortho]) {
      if (bottom > 0 || right > 0) cam.setViewOffset(w, h, right / 2, bottom / 2, w, h);
      else cam.clearViewOffset();
      cam.updateProjectionMatrix();
    }
  }

  private updateOrthoFrustum() {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const d = this.camera.position.distanceTo(this.controls.target);
    const half = Math.max(1e-3, d * Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2)));
    const aspect = w / h;
    this.ortho.left = -half * aspect;
    this.ortho.right = half * aspect;
    this.ortho.top = half;
    this.ortho.bottom = -half;
    this.ortho.updateProjectionMatrix();
  }

  private updateClipping() {
    const d = this.camera.position.distanceTo(this.controls.target);
    const near = Math.max(0.01, (d - this.radius * 3) * 0.5, d * 0.005);
    const far = d + this.radius * 6 + 1000;
    this.persp.near = this.ortho.near = Math.min(near, d * 0.5);
    this.persp.far = this.ortho.far = far;
    this.persp.updateProjectionMatrix();
    this.ortho.updateProjectionMatrix();
  }

  get isOrtho() { return this.camera === this.ortho; }

  setOrtho(on: boolean) {
    if (on === this.isOrtho) return;
    const t = this.controls.target.clone();
    if (on) {
      const d = this.persp.position.distanceTo(t);
      this.ortho.position.copy(this.persp.position);
      this.ortho.quaternion.copy(this.persp.quaternion);
      this.ortho.zoom = 1;
      this.camera = this.ortho;
      this.controls.object = this.ortho;
      void d;
      this.updateOrthoFrustum();
    } else {
      const dir = this.ortho.position.clone().sub(t).normalize();
      const dEff = this.ortho.position.distanceTo(t) / this.ortho.zoom;
      this.persp.position.copy(t).addScaledVector(dir, dEff);
      this.persp.quaternion.copy(this.ortho.quaternion);
      this.camera = this.persp;
      this.controls.object = this.persp;
    }
    this.controls.update();
    this.updateClipping();
    this.requestRender();
    this.onViewChange();
  }

  setView(name: ViewName) {
    const dirs: Record<ViewName, Vec3> = {
      // top/bottom are tilted by a hair so the camera "up" (always +Z, as OrbitControls requires) is never degenerate
      iso: [1, -1.1, 0.85], top: [0, -0.001, 1], bottom: [0, -0.001, -1], front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0],
    };
    const d = new THREE.Vector3(...dirs[name]).normalize();
    this.placeCamera(d);
  }

  private placeCamera(dir: THREE.Vector3) {
    this.framing = true;
    this.autoFrame = true;
    try { this.placeCameraInner(dir); } finally { this.framing = false; }
  }

  /** True when the whole part is visible and not tiny in the view. */
  private partFits(): boolean {
    const b = this.mesh?.bbox;
    if (!b) return true;
    this.camera.updateMatrixWorld(true);
    let lo = Infinity, hi = -Infinity, ymin = Infinity, ymax = -Infinity, xmin = Infinity, xmax = -Infinity;
    for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) {
      const p = new THREE.Vector3(x, y, z).project(this.camera);
      xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x); ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y);
    }
    void lo; void hi;
    const h = Math.max(1, this.host.clientHeight), w = Math.max(1, this.host.clientWidth);
    const yLo = -0.97 + (2 * this.inset.bottom) / h; // visible region excludes the covered strip
    const xHi = 0.97 - (2 * this.inset.right) / w;
    const span = Math.max((xmax - xmin) * (w / h), ymax - ymin);
    return xmin > -0.97 && xmax < xHi && ymin > yLo && ymax < 0.97 && span > 0.35;
  }

  /** Re-frames the part when the user has not navigated and it no longer fits the view (or became tiny). */
  private autoFrameIfNeeded() {
    if (!this.autoFrame || !this.mesh?.bbox || this.partFits()) return;
    this.frameBounds(this.mesh);
    this.fit();
  }

  private placeCameraInner(dir: THREE.Vector3) {
    // fit the bounding sphere in the visible region: the narrower of the vertical and horizontal fields of view
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const t = Math.tan(THREE.MathUtils.degToRad(this.persp.fov / 2));
    const vHalf = Math.atan(t * Math.max(0.3, 1 - this.inset.bottom / h));
    const hHalf = Math.atan(t * (w / h) * Math.max(0.3, 1 - this.inset.right / w));
    const dist = (this.radius / Math.sin(Math.min(vHalf, hHalf))) * 1.15;
    this.controls.target.copy(this.target);
    this.camera.position.copy(this.target).addScaledVector(dir, dist);
    this.camera.lookAt(this.target);
    if (this.isOrtho) {
      this.ortho.zoom = 1;
      this.updateOrthoFrustum();
    }
    this.controls.update();
    this.updateClipping();
    this.requestRender();
    this.onViewChange();
  }

  /** Frames the part (or a default volume when empty), keeping the current viewing direction. */
  fit() {
    const dir = this.camera.position.clone().sub(this.controls.target);
    if (dir.lengthSq() < 1e-9) dir.set(1, -1.1, 0.85);
    this.placeCamera(dir.normalize());
  }

  private frameBounds(mesh: MeshResult | null) {
    if (mesh?.bbox) {
      const { min, max } = mesh.bbox;
      this.target.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      this.radius = Math.max(5, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
    } else {
      this.target.set(0, 0, 10);
      this.radius = 40;
    }
  }

  // -------------------------------------------------------------- the part --

  /** Ghosted display-only mesh (imported STL). Never picked or snapped to. */
  setReference(positions: Float32Array | null) {
    if (this.refMesh) { this.scene.remove(this.refMesh); this.refMesh.geometry.dispose(); (this.refMesh.material as THREE.Material).dispose(); this.refMesh = null; }
    if (positions) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: 0xe0a458, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, roughness: 0.8 });
      this.refMesh = new THREE.Mesh(g, mat);
      this.refMesh.raycast = () => {};
      this.scene.add(this.refMesh);
    }
    this.requestRender();
  }

  setMesh(mesh: MeshResult | null) {
    this.mesh = mesh;
    if (this.partMesh) {
      this.scene.remove(this.partMesh);
      this.partMesh.geometry.dispose();
      this.partMesh = null;
    }
    if (this.partEdges) {
      this.scene.remove(this.partEdges);
      this.partEdges.geometry.dispose();
      this.partEdges = null;
    }
    this.clearOverlays();
    if (this.tintMesh) { this.scene.remove(this.tintMesh); this.tintMesh.geometry.dispose(); (this.tintMesh.material as THREE.Material).dispose(); this.tintMesh = null; }
    if (mesh) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
      g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      g.computeBoundingSphere();
      const mat = new THREE.MeshStandardMaterial({ color: PART_COLOR, roughness: 0.55, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      this.partMesh = new THREE.Mesh(g, mat);
      this.scene.add(this.partMesh);
      const eg = new THREE.BufferGeometry();
      eg.setAttribute("position", new THREE.BufferAttribute(mesh.edgeLines, 3));
      this.partEdges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: 0x0a1020 }));
      this.scene.add(this.partEdges);
      this.triFace = new Int32Array(mesh.indices.length / 3).fill(-1);
      mesh.faces.forEach((f, i) => {
        for (let t = f.triStart; t < f.triStart + f.triCount; t++) this.triFace[t] = i;
      });
      this.autoFrameIfNeeded();
    }
    this.requestRender();
  }

  /** Colours some triangles of the part (letters of a text) differently from the rest. Display only. */
  setTint(tris: number[] | null) {
    if (this.tintMesh) { this.scene.remove(this.tintMesh); this.tintMesh.geometry.dispose(); (this.tintMesh.material as THREE.Material).dispose(); this.tintMesh = null; }
    if (tris && tris.length && this.mesh && this.partMesh) {
      const idx = new Uint32Array(tris.length * 3);
      tris.forEach((t, i) => idx.set(this.mesh!.indices.subarray(t * 3, t * 3 + 3), i * 3));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", this.partMesh.geometry.getAttribute("position"));
      g.setAttribute("normal", this.partMesh.geometry.getAttribute("normal"));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const mat = new THREE.MeshStandardMaterial({ color: TEXT_COLOR, roughness: 0.55, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      this.tintMesh = new THREE.Mesh(g, mat);
      this.tintMesh.raycast = () => {};
      this.scene.add(this.tintMesh);
    }
    this.requestRender();
  }

  /** Re-frames the camera on the current part, keeping the direction. */
  frameNow() {
    this.frameBounds(this.mesh);
    this.fit();
  }

  private clearOverlays() {
    for (const o of [this.selFace, this.hoverFace]) if (o) { this.scene.remove(o); o.geometry.dispose(); }
    for (const o of [this.selEdges, this.hoverEdge]) if (o) { this.scene.remove(o); o.geometry.dispose(); this.lineMaterials = this.lineMaterials.filter((m) => m !== o.material); (o.material as LineMaterial).dispose(); }
    this.selFace = this.hoverFace = null;
    this.selEdges = this.hoverEdge = null;
  }

  // ------------------------------------------------------- selection overlays --

  private faceOverlay(face: number, color: number, opacity: number): THREE.Mesh | null {
    if (!this.mesh || !this.partMesh) return null;
    const f = this.mesh.faces[face];
    if (!f) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", this.partMesh.geometry.getAttribute("position"));
    g.setAttribute("normal", this.partMesh.geometry.getAttribute("normal"));
    g.setIndex(new THREE.BufferAttribute(this.mesh.indices.slice(f.triStart * 3, (f.triStart + f.triCount) * 3), 1));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    return m;
  }

  private edgeOverlay(edges: number[], color: number, width: number): LineSegments2 | null {
    if (!this.mesh || !edges.length) return null;
    const pts: number[] = [];
    for (const i of edges) {
      const e = this.mesh.edges[i];
      if (!e) continue;
      const a = e.segStart * 6;
      const b = (e.segStart + e.segCount) * 6;
      for (let k = a; k < b; k++) pts.push(this.mesh.edgeLines[k]);
    }
    if (!pts.length) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(pts);
    const mat = new LineMaterial({ color, linewidth: width, worldUnits: false, depthTest: false, transparent: true });
    mat.resolution.set(this.host.clientWidth, this.host.clientHeight);
    this.lineMaterials.push(mat);
    const l = new LineSegments2(g, mat);
    l.renderOrder = 10;
    return l;
  }

  setSelection(sel: { faces: number[]; edges: number[]; sketch?: string }) {
    if (this.selSketch) {
      this.scene.remove(this.selSketch); this.selSketch.geometry.dispose();
      this.lineMaterials = this.lineMaterials.filter((m) => m !== this.selSketch!.material); (this.selSketch.material as LineMaterial).dispose();
      this.selSketch = null;
    }
    if (sel.sketch) {
      this.selSketch = this.sketchOverlay(sel.sketch);
      if (this.selSketch) this.scene.add(this.selSketch);
    }
    for (const o of [this.selFace, this.selEdges]) if (o) { this.scene.remove(o); o.geometry.dispose(); }
    if (this.selEdges) { this.lineMaterials = this.lineMaterials.filter((m) => m !== this.selEdges!.material); (this.selEdges.material as LineMaterial).dispose(); }
    this.selFace = this.selEdges = null;
    if (sel.faces.length) {
      this.selFace = this.faceOverlay(sel.faces[0], SEL_COLOR, 0.5);
      if (this.selFace) this.scene.add(this.selFace);
    }
    if (sel.edges.length) {
      this.selEdges = this.edgeOverlay(sel.edges, SEL_COLOR, 5);
      if (this.selEdges) this.scene.add(this.selEdges);
    }
    this.requestRender();
  }

  private setHover(face: number | null, edge: number | null) {
    if (this.hoverFace) { this.scene.remove(this.hoverFace); this.hoverFace.geometry.dispose(); this.hoverFace = null; }
    if (this.hoverEdge) {
      this.scene.remove(this.hoverEdge); this.hoverEdge.geometry.dispose();
      this.lineMaterials = this.lineMaterials.filter((m) => m !== this.hoverEdge!.material);
      (this.hoverEdge.material as LineMaterial).dispose(); this.hoverEdge = null;
    }
    if (edge !== null) {
      this.hoverEdge = this.edgeOverlay([edge], HOVER_COLOR, 4);
      if (this.hoverEdge) this.scene.add(this.hoverEdge);
    } else if (face !== null) {
      this.hoverFace = this.faceOverlay(face, HOVER_COLOR, 0.25);
      if (this.hoverFace) this.scene.add(this.hoverFace);
    }
    this.requestRender();
  }

  // ----------------------------------------------------------- 3D sketches --

  setSketches(sketches: SketchLines[]) {
    this.sketchData = sketches;
    this.sketchGroup.traverse((o) => {
      if (o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
    });
    this.sketchGroup.clear();
    for (const s of sketches) {
      const o = new THREE.Vector3(...s.plane.origin);
      const x = new THREE.Vector3(...s.plane.xDir).normalize();
      const n = new THREE.Vector3(...s.plane.normal).normalize();
      const y = new THREE.Vector3().crossVectors(n, x);
      const pos: number[] = [];
      for (const path of s.paths) {
        for (let i = 0; i + 1 < path.length; i++) {
          for (const p of [path[i], path[i + 1]]) {
            const w = o.clone().addScaledVector(x, p[0]).addScaledVector(y, p[1]);
            pos.push(w.x, w.y, w.z);
          }
        }
      }
      if (!pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: s.active ? 0x4da3ff : 0x2f6fb5, depthTest: false, transparent: true }));
      l.renderOrder = 5;
      this.sketchGroup.add(l);
    }
    this.requestRender();
  }

  // ---------------------------------------------------------------- measures --

  setMeasureMode(on: boolean) {
    this.measureMode = on;
    this.renderer.domElement.style.cursor = on ? "crosshair" : "";
  }

  setMeasure(points: Vec3[], labels: { pos: Vec3; text: string }[], box: { min: Vec3; max: Vec3 } | null) {
    this.measureGroup.traverse((o) => {
      if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
    });
    this.measureGroup.clear();
    if (points.length) {
      const pg = new THREE.BufferGeometry();
      pg.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
      const pts = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffd23f, size: 12, sizeAttenuation: false, depthTest: false }));
      pts.renderOrder = 20;
      this.measureGroup.add(pts);
      if (points.length > 1) {
        const lg = new THREE.BufferGeometry();
        const lp: number[] = [];
        for (let i = 0; i + 1 < points.length; i++) lp.push(...points[i], ...points[i + 1]);
        lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
        const ln = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false }));
        ln.renderOrder = 19;
        this.measureGroup.add(ln);
      }
    }
    if (box) {
      const { min, max } = box;
      const c: Vec3[] = [];
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) c.push([x, y, z]);
      const idx = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
      const lp: number[] = [];
      for (const [a, b] of idx) lp.push(...c[a], ...c[b]);
      const bg = new THREE.BufferGeometry();
      bg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
      const bl = new THREE.LineSegments(bg, new THREE.LineDashedMaterial({ color: 0xffd23f, dashSize: 3, gapSize: 2, depthTest: false }));
      bl.computeLineDistances();
      bl.renderOrder = 18;
      this.measureGroup.add(bl);
    }
    for (const l of this.labels) l.el.remove();
    this.labels = labels.map((l) => {
      const el = document.createElement("div");
      el.className = "measure-label";
      el.textContent = l.text;
      this.host.appendChild(el);
      return { pos: new THREE.Vector3(...l.pos), el };
    });
    this.requestRender();
  }

  private updateLabels() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    for (const l of this.labels) {
      const p = l.pos.clone().project(this.camera);
      const visible = p.z < 1 && Math.abs(p.x) < 1.2 && Math.abs(p.y) < 1.2;
      l.el.style.display = visible ? "block" : "none";
      l.el.style.left = `${((p.x + 1) / 2) * w}px`;
      l.el.style.top = `${((1 - p.y) / 2) * h}px`;
    }
  }

  /** Screen position of a world point (for anchoring overlays). */
  project(v: Vec3): { x: number; y: number } {
    const p = new THREE.Vector3(...v).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.host.clientWidth, y: ((1 - p.y) / 2) * this.host.clientHeight };
  }

  // ---------------------------------------------------------------- picking --

  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  }

  private surfaceHit(ndc: THREE.Vector2): { point: THREE.Vector3; face: number; dist: number } | null {
    if (!this.partMesh) return null;
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObject(this.partMesh, false)[0];
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    return { point: hit.point, face: this.triFace[hit.faceIndex] ?? -1, dist: hit.distance };
  }

  /** Face and edge under a screen position. Edges win when within `px` pixels and not hidden. */
  pick(clientX: number, clientY: number, px = 10): PickResult {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = this.ndc(clientX, clientY);
    const hit = this.surfaceHit(ndc);
    let edge: number | null = null;
    if (this.mesh && this.mesh.edges.length) {
      const best = this.nearestEdge(clientX - rect.left, clientY - rect.top, rect.width, rect.height, px, hit?.dist ?? Infinity);
      if (best) edge = best.edge;
    }
    return {
      face: hit && hit.face >= 0 ? hit.face : null,
      edge,
      point: hit ? [hit.point.x, hit.point.y, hit.point.z] : null,
      sketch: this.pickSketch(clientX, clientY, hit ? hit.dist : Infinity),
    };
  }

  private sketchBasis(s: SketchLines) {
    const o = new THREE.Vector3(...s.plane.origin);
    const x = new THREE.Vector3(...s.plane.xDir).normalize();
    const n = new THREE.Vector3(...s.plane.normal).normalize();
    const y = new THREE.Vector3().crossVectors(n, x);
    return { o, x, y, n };
  }

  /**
   * Sketch under a screen position: its outline within `px` pixels (always wins, the lines are drawn on top),
   * or its inside when the sketch floats in front of the part (or there is no part under the pointer).
   */
  pickSketch(clientX: number, clientY: number, hitDist: number, px = 14): string | null {
    if (!this.sketchData.length) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const sx = clientX - rect.left, sy = clientY - rect.top;
    const v = new THREE.Vector3();
    const scr = (p: THREE.Vector3): [number, number, number] => {
      v.copy(p).project(this.camera);
      return [((v.x + 1) / 2) * rect.width, ((1 - v.y) / 2) * rect.height, v.z];
    };
    let best: { id: string; d: number } | null = null;
    for (const s of this.sketchData) {
      if (!s.id) continue;
      const { o, x, y } = this.sketchBasis(s);
      for (const path of s.paths) {
        let prev: [number, number, number] | null = null;
        for (const q of path) {
          const w = o.clone().addScaledVector(x, q[0]).addScaledVector(y, q[1]);
          const a = scr(w);
          if (prev && !(prev[2] > 1 && a[2] > 1)) {
            const abx = a[0] - prev[0], aby = a[1] - prev[1], l2 = abx * abx + aby * aby;
            const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((sx - prev[0]) * abx + (sy - prev[1]) * aby) / l2));
            const d = Math.hypot(sx - (prev[0] + abx * t), sy - (prev[1] + aby * t));
            if (d < px && (!best || d < best.d)) best = { id: s.id, d };
          }
          prev = a;
        }
      }
    }
    if (best) return best.id;
    // inside a closed outline: ray / sketch plane, then point in polygon
    this.raycaster.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const ray = this.raycaster.ray;
    for (const s of this.sketchData) {
      if (!s.id) continue;
      const { o, x, y, n } = this.sketchBasis(s);
      const den = ray.direction.dot(n);
      if (Math.abs(den) < 1e-6) continue;
      const dist = o.clone().sub(ray.origin).dot(n) / den;
      if (dist < 0) continue;
      if (hitDist !== Infinity && dist > hitDist - 0.02) continue; // behind or on the part surface: the face wins
      const p = ray.origin.clone().addScaledVector(ray.direction, dist).sub(o);
      const u = p.dot(x), w = p.dot(y);
      for (const path of s.paths) {
        if (path.length < 4) continue;
        const f = path[0], l = path[path.length - 1];
        if (Math.hypot(f[0] - l[0], f[1] - l[1]) > 1e-6) continue; // open path
        let inside = false;
        for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
          const [xi, yi] = path[i], [xj, yj] = path[j];
          if ((yi > w) !== (yj > w) && u < ((xj - xi) * (w - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) return s.id;
      }
    }
    return null;
  }

  private sketchOverlay(id: string): LineSegments2 | null {
    const s = this.sketchData.find((k) => k.id === id);
    if (!s) return null;
    const { o, x, y } = this.sketchBasis(s);
    const pts: number[] = [];
    for (const path of s.paths) {
      for (let i = 0; i + 1 < path.length; i++) {
        for (const q of [path[i], path[i + 1]]) {
          const w = o.clone().addScaledVector(x, q[0]).addScaledVector(y, q[1]);
          pts.push(w.x, w.y, w.z);
        }
      }
    }
    if (!pts.length) return null;
    const g = new LineSegmentsGeometry();
    g.setPositions(pts);
    const mat = new LineMaterial({ color: SEL_COLOR, linewidth: 5, worldUnits: false, depthTest: false, transparent: true });
    mat.resolution.set(this.host.clientWidth, this.host.clientHeight);
    this.lineMaterials.push(mat);
    const l = new LineSegments2(g, mat);
    l.renderOrder = 12;
    return l;
  }

  private nearestEdge(sx: number, sy: number, w: number, h: number, px: number, hitDist: number) {
    const m = this.mesh!;
    const L = m.edgeLines;
    const camPos = this.camera.position;
    const v = new THREE.Vector3();
    const proj = (i: number): [number, number, number] => {
      v.set(L[i], L[i + 1], L[i + 2]).project(this.camera);
      return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, v.z];
    };
    let bestD = px;
    let best: { edge: number; dist: number } | null = null;
    for (let ei = 0; ei < m.edges.length; ei++) {
      const e = m.edges[ei];
      for (let s = e.segStart; s < e.segStart + e.segCount; s++) {
        const a = proj(s * 6);
        const b = proj(s * 6 + 3);
        if (a[2] > 1 && b[2] > 1) continue;
        const abx = b[0] - a[0], aby = b[1] - a[1];
        const l2 = abx * abx + aby * aby;
        const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((sx - a[0]) * abx + (sy - a[1]) * aby) / l2));
        const d = Math.hypot(sx - (a[0] + abx * t), sy - (a[1] + aby * t));
        if (d >= bestD) continue;
        // hidden behind a face? compare the edge point's distance to the camera with the surface hit
        const wx = L[s * 6] + (L[s * 6 + 3] - L[s * 6]) * t;
        const wy = L[s * 6 + 1] + (L[s * 6 + 4] - L[s * 6 + 1]) * t;
        const wz = L[s * 6 + 2] + (L[s * 6 + 5] - L[s * 6 + 2]) * t;
        const dc = Math.hypot(wx - camPos.x, wy - camPos.y, wz - camPos.z);
        if (hitDist !== Infinity && dc > hitDist + Math.max(0.3, hitDist * 0.01)) continue;
        bestD = d;
        best = { edge: ei, dist: d };
      }
    }
    return best;
  }

  /** Snap for measuring: nearest vertex/midpoint within px, else the surface point. */
  snap(clientX: number, clientY: number, px = 16): SnapResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const sx = clientX - rect.left, sy = clientY - rect.top;
    const hit = this.surfaceHit(this.ndc(clientX, clientY));
    const m = this.mesh;
    if (m) {
      const v = new THREE.Vector3();
      let best: SnapResult | null = null;
      let bestD = px;
      const consider = (p: Vec3, kind: SnapResult["kind"]) => {
        v.set(...p).project(this.camera);
        if (v.z > 1) return;
        const d = Math.hypot(((v.x + 1) / 2) * rect.width - sx, ((1 - v.y) / 2) * rect.height - sy);
        if (d >= bestD) return;
        if (hit) {
          const dc = Math.hypot(p[0] - this.camera.position.x, p[1] - this.camera.position.y, p[2] - this.camera.position.z);
          if (dc > hit.dist + Math.max(0.5, hit.dist * 0.02)) return;
        }
        bestD = d;
        best = { point: p, kind };
      };
      for (const e of m.edges) {
        consider(e.a, "vertex");
        consider(e.b, "vertex");
        consider(e.mid, "midpoint");
      }
      if (best) return best;
    }
    return hit ? { point: [hit.point.x, hit.point.y, hit.point.z], kind: "surface" } : null;
  }

  // ----------------------------------------------------------------- pointer --

  private onPointerDown = (e: PointerEvent) => {
    this.touches.add(e.pointerId);
    if (this.touches.size > 1) {
      if (this.pointerDown) this.pointerDown.multi = true;
      return;
    }
    this.pointerDown = { x: e.clientX, y: e.clientY, t: performance.now(), multi: false };
  };

  private onPointerCancel = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    this.pointerDown = null;
  };

  private onPointerUp = (e: PointerEvent) => {
    this.touches.delete(e.pointerId);
    const d = this.pointerDown;
    if (!d) return;
    if (this.touches.size === 0) this.pointerDown = null;
    if (d.multi || e.button > 0) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (moved > 8 || performance.now() - d.t > 600) return;
    if (this.measureMode) {
      this.handlers.onMeasureTap(this.snap(e.clientX, e.clientY, e.pointerType === "mouse" ? 12 : 18));
      return;
    }
    const px = e.pointerType === "mouse" ? 8 : 14;
    this.handlers.onTap(this.pick(e.clientX, e.clientY, px), { x: e.clientX, y: e.clientY }, e.shiftKey || e.ctrlKey || e.metaKey);
  };

  private hoverRaf = 0;
  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons || this.measureMode || !this.mesh?.faces.length) return;
    if (this.hoverRaf) return;
    const { clientX, clientY } = e;
    this.hoverRaf = requestAnimationFrame(() => {
      this.hoverRaf = 0;
      if (this.disposed) return;
      const p = this.pick(clientX, clientY, 8);
      this.setHover(p.sketch ? null : p.edge === null ? p.face : null, p.sketch ? null : p.edge);
    });
  };

  // ----------------------------------------------------------------- capture --

  capturePng(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => this.renderer.domElement.toBlob((b) => resolve(b), "image/png"));
  }
}
