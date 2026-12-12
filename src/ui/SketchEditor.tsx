// 2D sketch editor: its own canvas with pan/zoom, drawing tools, grid and point snapping,
// editable dimensions, drag handles, 2D fillets, undo/redo. Touch, stylus and mouse.
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { cancelSketch, finishSketch, openTuto, sketchOfSession, state, toast, useApp } from "../app";
import { evaluate } from "../model/expr";
import { sketchBindKey, variableValues } from "../model/doc";
import { pruneConstraints, refPoint, refSegMid, segmentCount, solveConstraints } from "../sketch/solver";
import type { Constraint, ConstraintRef } from "../model/types";
import type { SketchEntity, Vec2 } from "../model/types";
import {
  cornerCandidates, entityFields, entityHandles, entityPaths, getCornerRadius, isDegenerate, makeArc,
  makeCircle, makeEllipse, makePoly, makePolygon, makeRect, maxCornerRadius, moveHandle, pickEntity, setCornerRadius,
  translateEntity, type Field,
} from "../sketch/entities";
import { analyzeProfile, loopPolygon } from "../sketch/profile";
import {
  DEFAULT_SNAP_KINDS, SNAP_KINDS, SNAP_LABEL, nearestOnShapes, relativeSnapPoints, staticSnapPoints, type SnapKind, type SnapKinds, type SnapPoint,
} from "../sketch/snap";
import { dist, round, sub } from "../sketch/geometry";
import { Btn, ParamField, Sheet, Toggle, parseNum } from "./components";
import { ConstraintsSheet, elementsOf } from "./ConstraintsSheet";
import {
  IArc, ICheck, ICircle, ICorner, IClose, IEllipse, IFit, IGrid, IHelp, ILine, ILink, IMagnet, IPoly, IRect, IRedo, ISelect, ISettings, ITrash, IUndo,
} from "./icons";

type Tool = "select" | "line" | "rect" | "circle" | "arc" | "polygon" | "ellipse" | "corner";

const TOOLS: { id: Tool; label: string; icon: (p: { size?: number }) => preact.JSX.Element; hint: string }[] = [
  { id: "select", label: "Sélection", icon: ISelect, hint: "Touchez une forme pour la choisir : ses cotes apparaissent. Glissez-la pour la déplacer, ou glissez ses points pour la modifier." },
  { id: "line", label: "Ligne", icon: ILine, hint: "Touchez chaque point. Touchez le premier point pour fermer la forme, ou « Terminer » pour la laisser ouverte." },
  { id: "rect", label: "Rectangle", icon: IRect, hint: "Touchez un coin puis le coin opposé (ou glissez)." },
  { id: "circle", label: "Cercle", icon: ICircle, hint: "Touchez le centre, puis un point du cercle." },
  { id: "arc", label: "Arc", icon: IArc, hint: "Touchez le début, la fin, puis un point par lequel passe l'arc." },
  { id: "polygon", label: "Polygone", icon: IPoly, hint: "Touchez le centre, puis un sommet. Réglez le nombre de côtés ci-dessous." },
  { id: "ellipse", label: "Ellipse", icon: IEllipse, hint: "Touchez le centre, puis le coin de la boîte de l'ellipse." },
  { id: "corner", label: "Congé 2D", icon: ICorner, hint: "Touchez un coin d'une forme, puis réglez le rayon." },
];

const GRID_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

interface View { cx: number; cy: number; scale: number } // scale = pixels per mm

export function SketchEditor() {
  const app = useApp();
  const session = app.sketch!;
  const init = useMemo(() => sketchOfSession()!, [session.featureId]);
  const initialEntities = useRef<SketchEntity[]>(init.entities);
  const plane = session.plane;

  const [entities, setEntitiesRaw] = useState<SketchEntity[]>(init.entities);
  const entitiesRef = useRef(entities);
  type Snap = { e: SketchEntity[]; c: Constraint[] };
  const [cons, setConsRaw] = useState<Constraint[]>(init.constraints);
  const consRef = useRef(cons);
  const initialCons = useRef<Constraint[]>(init.constraints);
  // dimensions driven by named variables: key `e:<entityId>:<field>` -> expression
  const [binds, setBindsRaw] = useState<Record<string, string>>(init.bind);
  const bindsRef = useRef(binds);
  const initialBinds = useRef(init.bind);
  const setBinds = (b: Record<string, string>) => { bindsRef.current = b; setBindsRaw(b); };
  const [fxPrompt, setFxPrompt] = useState<{ field: Field; entityId: string } | null>(null);
  const past = useRef<Snap[]>([]);
  const future = useRef<Snap[]>([]);
  const [consSheet, setConsSheet] = useState(false);
  const [tool, setToolRaw] = useState<Tool>(init.entities.length ? "select" : "rect");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [corner, setCorner] = useState<{ id: string; key: number | "r" } | null>(null);
  const [gridOn, setGridOn] = useState(true);
  const [snapOn, setSnapOn] = useState(true);
  const [kinds, setKinds] = useState<SnapKinds>(() => {
    try { return { ...DEFAULT_SNAP_KINDS, ...JSON.parse(localStorage.getItem("dao3d-snap-kinds") || "{}") }; } catch { return { ...DEFAULT_SNAP_KINDS }; }
  });
  const [snapSheet, setSnapSheet] = useState(false);
  const [polyN, setPolyN] = useState(6);
  const [prompt, setPrompt] = useState<{ field: Field; entityId: string } | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [, tick] = useState(0);
  const rerender = () => tick((n) => n + 1);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ cx: 0, cy: 0, scale: 4 });
  const size = useRef({ w: 300, h: 300 });
  const draft = useRef<{ pts: Vec2[]; cursor: Vec2 | null; snapKind: string; snapLabel?: string }>({ pts: [], cursor: null, snapKind: "none" });
  const transient = useRef<SketchEntity[] | null>(null); // entities while dragging
  const labelRects = useRef<{ x: number; y: number; w: number; h: number; field: Field; entityId: string }[]>([]);
  const toolRef = useRef(tool); toolRef.current = tool;
  const selRef = useRef(selectedId); selRef.current = selectedId;
  const cornerRef = useRef(corner); cornerRef.current = corner;
  const gridRef = useRef(gridOn); gridRef.current = gridOn;
  const snapRef = useRef(snapOn); snapRef.current = snapOn;
  const kindsRef = useRef(kinds); kindsRef.current = kinds;
  const polyNRef = useRef(polyN); polyNRef.current = polyN;

  const planeLabel = plane.normal[2] === 1 && plane.origin.every((v) => v === 0) ? "Dessus (XY)" : plane.normal[1] === -1 && plane.origin.every((v) => v === 0) ? "Face (XZ)" : plane.normal[0] === 1 && plane.origin.every((v) => v === 0) ? "Côté (YZ)" : "Face choisie";

  // ---- the part, projected on the sketch plane, for context ------------------------
  const projection = useMemo(() => {
    const mesh = app.result?.mesh;
    if (!mesh) return { lines: new Float32Array(0), inPlane: [] as Vec2[], bounds: null as null | { min: Vec2; max: Vec2 } };
    const o = plane.origin;
    const x = plane.xDir;
    const n = plane.normal;
    const y: [number, number, number] = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    const L = mesh.edgeLines;
    const out = new Float32Array((L.length / 3) * 2);
    const inPlane: Vec2[] = [];
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (let i = 0; i < L.length / 3; i++) {
      const px = L[3 * i] - o[0], py = L[3 * i + 1] - o[1], pz = L[3 * i + 2] - o[2];
      const u = px * x[0] + py * x[1] + pz * x[2];
      const v = px * y[0] + py * y[1] + pz * y[2];
      out[2 * i] = u;
      out[2 * i + 1] = v;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
      const d = px * n[0] + py * n[1] + pz * n[2];
      if (Math.abs(d) < 1e-3 && i % 1 === 0) inPlane.push([u, v]);
    }
    // snap targets: only segment ends of in-plane edges (every other vertex starts a segment)
    return { lines: out, inPlane, bounds: Number.isFinite(minU) ? { min: [minU, minV] as Vec2, max: [maxU, maxV] as Vec2 } : null };
  }, [app.result, plane]);

  // ---- history ------------------------------------------------------------------------
  const snapshot = (): Snap => ({ e: entitiesRef.current, c: consRef.current });
  const pushHistory = () => {
    past.current.push(snapshot());
    if (past.current.length > 100) past.current.shift();
    future.current = [];
  };
  const applyState = (e: SketchEntity[], c: Constraint[]) => {
    entitiesRef.current = e; setEntitiesRaw(e);
    consRef.current = c; setConsRaw(c);
  };
  /** Applies an edit, then lets the constraint solver correct it. Incompatible constraints refuse the edit. */
  const setEntities = (next: SketchEntity[], record = true) => {
    const live = pruneConstraints(next, consRef.current);
    let final = next;
    if (live.length) {
      const r = solveConstraints(next, live);
      if (!r.ok) { toast("Contraintes incompatibles avec cette modification : elle est refusée.", "error"); return; }
      final = r.entities;
    }
    if (record) pushHistory();
    entitiesRef.current = final;
    setEntitiesRaw(final);
    if (live.length !== consRef.current.length) { consRef.current = live; setConsRaw(live); }
  };
  const setConstraints = (next: Constraint[]) => {
    const live = pruneConstraints(entitiesRef.current, next);
    const r = solveConstraints(entitiesRef.current, live);
    if (!r.ok) { toast("Cette contrainte est incompatible avec les autres : elle n'est pas ajoutée.", "error"); return false; }
    pushHistory();
    applyState(r.entities, live);
    return true;
  };
  /** Constraint-corrected preview while dragging (falls back to the raw geometry if unsolvable). */
  const liveSolve = (next: SketchEntity[]): SketchEntity[] => {
    const live = pruneConstraints(next, consRef.current);
    if (!live.length) return next;
    const r = solveConstraints(next, live);
    return r.ok ? r.entities : next;
  };
  const undo = () => {
    const p = past.current.pop();
    if (!p) return;
    future.current.push(snapshot());
    applyState(p.e, p.c);
    if (selRef.current && !p.e.some((e) => e.id === selRef.current)) setSelectedId(null);
    draft.current.pts = [];
  };
  const redo = () => {
    const n = future.current.pop();
    if (!n) return;
    past.current.push(snapshot());
    applyState(n.e, n.c);
  };
  const dirty = () => JSON.stringify(entitiesRef.current) !== JSON.stringify(initialEntities.current) || JSON.stringify(consRef.current) !== JSON.stringify(initialCons.current) || JSON.stringify(bindsRef.current) !== JSON.stringify(initialBinds.current);

  const setTool = (t: Tool) => {
    draft.current.pts = [];
    draft.current.cursor = null;
    setCorner(null);
    if (t !== "select" && t !== "corner") setSelectedId(null);
    toolRef.current = t; // effective immediately, before the next render
    setToolRaw(t);
  };

  // ---- coordinate helpers -----------------------------------------------------------
  const toWorld = (sx: number, sy: number): Vec2 => {
    const v = view.current;
    return [v.cx + (sx - size.current.w / 2) / v.scale, v.cy - (sy - size.current.h / 2) / v.scale];
  };
  const toScreen = (p: Vec2): [number, number] => {
    const v = view.current;
    return [size.current.w / 2 + (p[0] - v.cx) * v.scale, size.current.h / 2 - (p[1] - v.cy) * v.scale];
  };
  const gridStep = () => GRID_STEPS.find((s) => s * view.current.scale >= 14) ?? 500;

  /**
   * Snaps a screen position. Priority: object snaps (end, mid, centre, quadrant, intersection, then tangent and
   * perpendicular seen from the previous point), "nearest on shape" if enabled, then the grid, then H/V alignment.
   */
  const snapCache = useRef<{ ents: SketchEntity[]; skip?: string; key: string; pts: SnapPoint[] } | null>(null);
  const snap = (sx: number, sy: number, from?: Vec2, skip?: string): { p: Vec2; kind: string; label?: string } => {
    const raw = toWorld(sx, sy);
    if (!snapRef.current) return { p: raw, kind: "none" };
    const kinds = kindsRef.current;
    const key = JSON.stringify(kinds);
    const ents = entitiesRef.current;
    let c = snapCache.current;
    if (!c || c.ents !== ents || c.skip !== skip || c.key !== key) {
      c = { ents, skip, key, pts: staticSnapPoints(ents, skip, kinds) };
      snapCache.current = c;
    }
    const BONUS: Record<SnapKind, number> = { inter: 4, end: 3, center: 2, mid: 1.5, quad: 1, tangent: 0, perp: 0, near: 0 };
    let best: { p: Vec2; label: string } | null = null;
    let bestScore = 12;
    const consider = (q: Vec2, kind: SnapKind, label = SNAP_LABEL[kind]) => {
      const [qx, qy] = toScreen(q);
      const d = Math.hypot(qx - sx, qy - sy);
      if (d <= 12 && d - BONUS[kind] < bestScore) { bestScore = d - BONUS[kind]; best = { p: q, label }; }
    };
    if (kinds.end) consider([0, 0], "end", "Origine");
    for (const q of c.pts) consider(q.p, q.kind);
    if (kinds.end) for (const q of projection.inPlane) consider(q, "end", "Pièce");
    if (from) for (const q of relativeSnapPoints(ents, skip, from, kinds)) consider(q.p, q.kind);
    if (best) return { p: (best as { p: Vec2 }).p, kind: "point", label: (best as { label: string }).label };
    if (kinds.near) {
      const n = nearestOnShapes(ents, skip, raw);
      if (n && n.d * view.current.scale <= 10) return { p: n.p, kind: "point", label: SNAP_LABEL.near };
    }
    let p = raw;
    let kind = "none";
    if (gridRef.current) {
      const g = gridStep();
      p = [round(Math.round(raw[0] / g) * g), round(Math.round(raw[1] / g) * g)];
      kind = "grid";
    } else if (from) {
      const tol = 8 / view.current.scale;
      if (Math.abs(raw[0] - from[0]) < tol) { p = [from[0], raw[1]]; kind = "align"; }
      else if (Math.abs(raw[1] - from[1]) < tol) { p = [raw[0], from[1]]; kind = "align"; }
    }
    return { p, kind };
  };

  // ---- view fitting ---------------------------------------------------------------------
  const fit = () => {
    const pts: Vec2[] = [[0, 0]];
    for (const e of entitiesRef.current) for (const p of entityPaths(e)) pts.push(...p.pts);
    if (entitiesRef.current.length === 0 && projection.bounds) pts.push(projection.bounds.min, projection.bounds.max);
    const min: Vec2 = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))];
    const max: Vec2 = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    const minSpan = entitiesRef.current.length === 0 && !projection.bounds ? 100 : 20;
    const w = Math.max(max[0] - min[0], minSpan);
    const h = Math.max(max[1] - min[1], minSpan);
    view.current = {
      cx: (min[0] + max[0]) / 2, cy: (min[1] + max[1]) / 2,
      scale: Math.max(0.2, Math.min((size.current.w * 0.8) / w, (size.current.h * 0.8) / h)),
    };
    redraw();
  };

  // ---- drawing -----------------------------------------------------------------------------
  const redrawRaf = useRef(0);
  const redraw = () => {
    if (redrawRaf.current) return;
    redrawRaf.current = requestAnimationFrame(() => {
      redrawRaf.current = 0;
      draw();
    });
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const { w, h } = size.current;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0f1624";
    ctx.fillRect(0, 0, w, h);
    const v = view.current;
    const ents = transient.current ?? entitiesRef.current;

    // grid
    const g = gridStep();
    const [x0, y1] = [v.cx - w / 2 / v.scale, v.cy + h / 2 / v.scale];
    const [x1, y0] = [v.cx + w / 2 / v.scale, v.cy - h / 2 / v.scale];
    ctx.lineWidth = 1;
    for (let k = Math.floor(x0 / g); k <= Math.ceil(x1 / g); k++) {
      const [sx] = toScreen([k * g, 0]);
      ctx.strokeStyle = k % 5 === 0 ? "#26365a" : "#1a2640";
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, h); ctx.stroke();
    }
    for (let k = Math.floor(y0 / g); k <= Math.ceil(y1 / g); k++) {
      const [, sy] = toScreen([0, k * g]);
      ctx.strokeStyle = k % 5 === 0 ? "#26365a" : "#1a2640";
      ctx.beginPath(); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(w, Math.round(sy) + 0.5); ctx.stroke();
    }
    // axes
    const [ox, oy] = toScreen([0, 0]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#c0504d"; ctx.beginPath(); ctx.moveTo(0, oy); ctx.lineTo(w, oy); ctx.stroke();
    ctx.strokeStyle = "#4daa57"; ctx.beginPath(); ctx.moveTo(ox, 0); ctx.lineTo(ox, h); ctx.stroke();

    // the part seen from this plane (context)
    const P = projection.lines;
    if (P.length) {
      ctx.strokeStyle = "#4a5c82";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i + 1 < P.length / 2; i += 2) {
        const [ax, ay] = toScreen([P[2 * i], P[2 * i + 1]]);
        const [bx, by] = toScreen([P[2 * i + 2], P[2 * i + 3]]);
        ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }

    // filled closed profiles (even-odd: holes stay empty)
    const an = analyzeProfile(ents);
    if (an.loops.length) {
      ctx.beginPath();
      for (const loop of an.loops) {
        const poly = loopPolygon(loop);
        poly.forEach((p, i) => { const [sx, sy] = toScreen(p); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
        ctx.closePath();
      }
      ctx.fillStyle = "rgba(77,163,255,0.16)";
      ctx.fill("evenodd");
    }

    // entities
    for (const e of ents) {
      const sel = e.id === selRef.current;
      ctx.strokeStyle = sel ? "#ff8a1f" : e.anchor ? "#3ddc97" : e.construction ? "#7f93bd" : "#d6e4ff";
      ctx.lineWidth = sel ? 3 : 2;
      ctx.setLineDash(e.anchor ? [3, 5] : e.construction ? [8, 6] : []);
      for (const path of entityPaths(e)) {
        ctx.beginPath();
        path.pts.forEach((p, i) => { const [sx, sy] = toScreen(p); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
        if (path.closed) ctx.closePath();
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // constraint glyphs
    if (consRef.current.length) {
      ctx.font = "bold 13px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const byId = new Map(ents.map((e) => [e.id, e]));
      const mid = (r: ConstraintRef): Vec2 | null => { const e = byId.get(r.e); return e ? refSegMid(e, r) : null; };
      const glyph = (t: string) => ({ horizontal: "H", vertical: "V", parallel: "∥", perpendicular: "⊥", equal: "=", equalRadius: "=", tangent: "T", coincident: "●" } as Record<string, string>)[t];
      for (const c of consRef.current) {
        const m = c.type === "coincident" ? (() => { const e = byId.get(c.a.e); return e ? refPoint(e, c.a) : null; })() : mid(c.a);
        if (!m) continue;
        const [sx, sy] = toScreen(m);
        ctx.fillStyle = "rgba(20,30,50,0.85)";
        ctx.beginPath(); ctx.arc(sx, sy - 12, 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#7ee0a0";
        ctx.fillText(glyph(c.type) ?? "?", sx, sy - 12);
        if ("b" in c && c.type !== "coincident") {
          const m2 = mid(c.b);
          if (m2) { const [bx, by] = toScreen(m2); ctx.fillStyle = "rgba(20,30,50,0.85)"; ctx.beginPath(); ctx.arc(bx, by - 12, 10, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#7ee0a0"; ctx.fillText(glyph(c.type) ?? "?", bx, by - 12); }
        }
      }
    }

    // corner candidates (fillet tool)
    if (toolRef.current === "corner") {
      for (const e of ents) for (const c of cornerCandidates(e)) {
        const [sx, sy] = toScreen(c.pos);
        const isSel = cornerRef.current?.id === e.id && cornerRef.current.key === c.key && (e.type !== "poly" || true);
        ctx.fillStyle = isSel ? "#ff8a1f" : "rgba(255,210,63,0.9)";
        ctx.beginPath(); ctx.arc(sx, sy, 7, 0, Math.PI * 2); ctx.fill();
      }
    }

    // handles of the selected entity
    const selEnt = ents.find((e) => e.id === selRef.current);
    if (selEnt && toolRef.current === "select") {
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#ff8a1f";
      ctx.lineWidth = 2;
      for (const hd of entityHandles(selEnt)) {
        const [sx, sy] = toScreen(hd.pos);
        ctx.beginPath(); ctx.rect(sx - 6, sy - 6, 12, 12); ctx.fill(); ctx.stroke();
      }
    }

    // draft preview
    const d = draft.current;
    const t = toolRef.current;
    const cur = d.cursor;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "#ffd23f";
    ctx.lineWidth = 2;
    const preview = cur ? previewEntity(t, d.pts, cur, polyNRef.current) : null;
    if (preview) for (const path of entityPaths(preview)) {
      ctx.beginPath();
      path.pts.forEach((p, i) => { const [sx, sy] = toScreen(p); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      if (path.closed) ctx.closePath();
      ctx.stroke();
    }
    if (t === "line" && d.pts.length) {
      ctx.beginPath();
      d.pts.forEach((p, i) => { const [sx, sy] = toScreen(p); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      if (cur) { const [sx, sy] = toScreen(cur); ctx.lineTo(sx, sy); }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const p of d.pts) {
      const [sx, sy] = toScreen(p);
      ctx.fillStyle = "#ffd23f";
      ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2); ctx.fill();
    }
    if (cur && t !== "select" && t !== "corner") {
      const [sx, sy] = toScreen(cur);
      ctx.strokeStyle = d.snapKind === "point" ? "#4ade80" : "#ffd23f";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, d.snapKind === "point" ? 9 : 5, 0, Math.PI * 2); ctx.stroke();
      // live size readout next to the cursor
      const info = liveReadout(t, d.pts, cur);
      if (info) pill(ctx, info, sx + 14, sy - 14);
      if (d.snapKind === "point" && d.snapLabel) {
        ctx.fillStyle = "#4ade80";
        ctx.font = "12px system-ui, sans-serif";
        ctx.fillText(d.snapLabel, sx + 14, sy + 24);
      }
    }

    // dimension labels of the selected entity (tap one to type a value)
    labelRects.current = [];
    if (selEnt && toolRef.current === "select") {
      for (const f of entityFields(selEnt)) {
        if (!f.anchor) continue;
        const [sx, sy] = toScreen(f.anchor);
        const text = `${String(round(f.value, f.unit === "°" ? 1 : 2)).replace(".", ",")}${f.unit === "mm" ? "" : f.unit}`;
        const r = pill(ctx, text, sx, sy, true);
        labelRects.current.push({ ...r, field: f, entityId: selEnt.id });
      }
    }
    ctx.fillStyle = "#6b7ea3";
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(`Grille ${String(g).replace(".", ",")} mm`, 10, h - 10);
  };

  // test / debugging hook: world <-> screen mapping and the current entities
  useEffect(() => {
    (window as unknown as { __sketch: unknown }).__sketch = {
      toScreen: (p: Vec2) => { const r = canvasRef.current!.getBoundingClientRect(); const [x, y] = toScreen(p); return { x: r.left + x, y: r.top + y }; },
      entities: () => entitiesRef.current,
      draft: () => ({ ...draft.current }),
      handles: () => entitiesRef.current.flatMap((e) => entityHandles(e).map((h) => ({ id: h.id, pos: h.pos, entity: e.id }))),
    };
    return () => { delete (window as unknown as { __sketch?: unknown }).__sketch; };
  }, []);

  // ---- resize / initial fit -----------------------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      size.current = { w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) };
      redraw();
    });
    ro.observe(el);
    size.current = { w: Math.max(50, el.clientWidth), h: Math.max(50, el.clientHeight) };
    fit();
    return () => ro.disconnect();
  }, []);
  useEffect(() => { redraw(); }, [entities, selectedId, tool, corner, gridOn, snapOn, polyN, projection]);

  // ---- pointer handling -----------------------------------------------------------------------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<null | { kind: "pinch"; d0: number; s0: number; mid0: Vec2 } | { kind: "pan"; x: number; y: number; cx: number; cy: number }>(null);
  const press = useRef<null | {
    id: number; sx: number; sy: number; world: Vec2; moved: boolean; mode: "tool" | "handle" | "body";
    handleId?: string; entityId?: string; startSnap?: Vec2;
  }>(null);

  const evPos = (e: PointerEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const onDown = (e: PointerEvent) => {
    const canvas = canvasRef.current!;
    canvas.setPointerCapture(e.pointerId);
    const [sx, sy] = evPos(e);
    pointers.current.set(e.pointerId, { x: sx, y: sy });
    if (pointers.current.size === 2) {
      // second finger: pinch/pan; abandon any one-finger action in progress
      if (press.current && transient.current) transient.current = null;
      press.current = null;
      const [a, b] = [...pointers.current.values()];
      const mid = toWorld((a.x + b.x) / 2, (a.y + b.y) / 2);
      gesture.current = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y), s0: view.current.scale, mid0: mid };
      redraw();
      return;
    }
    if (pointers.current.size > 2) return;
    if (e.pointerType === "mouse" && (e.button === 1 || e.button === 2)) {
      gesture.current = { kind: "pan", x: sx, y: sy, cx: view.current.cx, cy: view.current.cy };
      return;
    }
    // tapping a dimension label opens its numeric prompt
    for (const r of labelRects.current) {
      if (sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        setPrompt({ field: r.field, entityId: r.entityId });
        return;
      }
    }
    const t = toolRef.current;
    const world = toWorld(sx, sy);
    const base = { id: e.pointerId, sx, sy, world, moved: false };
    if (t === "select") {
      const sel = entitiesRef.current.find((x) => x.id === selRef.current);
      if (sel) {
        for (const hd of entityHandles(sel)) {
          const [hx, hy] = toScreen(hd.pos);
          if (Math.hypot(hx - sx, hy - sy) <= 16) {
            press.current = { ...base, mode: "handle", handleId: hd.id, entityId: sel.id };
            return;
          }
        }
      }
      const hit = pickEntity(entitiesRef.current, world, 14 / view.current.scale);
      if (hit) {
        setSelectedId(hit.id);
        selRef.current = hit.id;
        press.current = { ...base, mode: "body", entityId: hit.id, startSnap: snap(sx, sy, undefined, hit.id).p };
      } else {
        setSelectedId(null);
        selRef.current = null;
        gesture.current = { kind: "pan", x: sx, y: sy, cx: view.current.cx, cy: view.current.cy };
        press.current = { ...base, mode: "tool" };
      }
      redraw();
      return;
    }
    const from = t === "line" && draft.current.pts.length ? draft.current.pts[draft.current.pts.length - 1] : undefined;
    const s = snap(sx, sy, from);
    press.current = { ...base, mode: "tool", startSnap: s.p };
    draft.current.cursor = s.p;
    draft.current.snapKind = s.kind; draft.current.snapLabel = s.label;
    redraw();
  };

  const onMove = (e: PointerEvent) => {
    const [sx, sy] = evPos(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: sx, y: sy });
    const gs = gesture.current;
    if (gs?.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const scale = Math.min(400, Math.max(0.2, gs.s0 * (d / Math.max(gs.d0, 1))));
      view.current.scale = scale;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.current.cx = gs.mid0[0] - (mx - size.current.w / 2) / scale;
      view.current.cy = gs.mid0[1] + (my - size.current.h / 2) / scale;
      redraw();
      return;
    }
    if (gs?.kind === "pan") {
      view.current.cx = gs.cx - (sx - gs.x) / view.current.scale;
      view.current.cy = gs.cy + (sy - gs.y) / view.current.scale;
      if (press.current) press.current.moved = true;
      redraw();
      return;
    }
    const p = press.current;
    const t = toolRef.current;
    if (!p) {
      // hover (mouse / stylus): show the snapped cursor
      if (t !== "select" && t !== "corner") {
        const from = t === "line" && draft.current.pts.length ? draft.current.pts[draft.current.pts.length - 1] : undefined;
        const s = snap(sx, sy, from);
        draft.current.cursor = s.p;
        draft.current.snapKind = s.kind; draft.current.snapLabel = s.label;
        redraw();
      }
      return;
    }
    if (p.id !== e.pointerId) return;
    if (!p.moved && Math.hypot(sx - p.sx, sy - p.sy) > 7) p.moved = true;
    if (!p.moved) return;
    if (p.mode === "handle") {
      const ent = entitiesRef.current.find((x) => x.id === p.entityId)!;
      const s = snap(sx, sy, undefined, ent.id);
      const moved = moveHandle(ent, p.handleId!, s.p);
      transient.current = liveSolve(entitiesRef.current.map((x) => (x.id === ent.id ? moved : x)));
      redraw();
    } else if (p.mode === "body") {
      const ent = entitiesRef.current.find((x) => x.id === p.entityId)!;
      const s = snap(sx, sy, undefined, ent.id);
      const delta = sub(s.p, p.startSnap!);
      transient.current = liveSolve(entitiesRef.current.map((x) => (x.id === ent.id ? translateEntity(ent, delta) : x)));
      redraw();
    } else {
      const from = t === "line" && draft.current.pts.length ? draft.current.pts[draft.current.pts.length - 1] : undefined;
      const s = snap(sx, sy, from);
      draft.current.cursor = s.p;
      draft.current.snapKind = s.kind; draft.current.snapLabel = s.label;
      redraw();
    }
  };

  const onUp = (e: PointerEvent) => {
    const [sx, sy] = evPos(e);
    pointers.current.delete(e.pointerId);
    if (gesture.current) {
      if (pointers.current.size < 2) gesture.current = null;
      if (pointers.current.size === 0) press.current = null;
      if (!press.current) return;
    }
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    const t = toolRef.current;
    if (p.mode === "handle" || p.mode === "body") {
      if (transient.current) {
        const next = transient.current;
        transient.current = null;
        setEntities(next);
      }
      redraw();
      return;
    }
    if (t === "select") { redraw(); return; }
    if (t === "corner") { onCornerTap(sx, sy); return; }
    const from = t === "line" && draft.current.pts.length ? draft.current.pts[draft.current.pts.length - 1] : undefined;
    const s = snap(sx, sy, from);
    const dragged = p.moved && dist(toWorld(p.sx, p.sy), toWorld(sx, sy)) * view.current.scale > 12;
    toolPoint(t, dragged ? p.startSnap! : null, s.p);
  };

  /** A point was placed (tap) or a drag ended (start + end given). */
  const toolPoint = (t: Tool, dragStart: Vec2 | null, pt: Vec2) => {
    const d = draft.current;
    if (t === "line") {
      if (dragStart && !d.pts.length) d.pts.push(dragStart);
      if (d.pts.length >= 3 && dist(pt, d.pts[0]) < 1e-6) return endLine(true);
      if (d.pts.length && dist(pt, d.pts[d.pts.length - 1]) < 1e-6) return endLine(false); // double tap ends the line
      d.pts.push(pt);
      d.cursor = pt;
      rerender(); redraw();
      return;
    }
    const need = t === "arc" ? 3 : 2;
    if (dragStart && !d.pts.length) d.pts.push(dragStart);
    d.pts.push(pt);
    if (d.pts.length < need) { d.cursor = pt; rerender(); redraw(); return; }
    const ent = previewEntity(t, d.pts.slice(0, need - 1), pt, polyNRef.current);
    d.pts = [];
    d.cursor = null;
    if (ent && !isDegenerate(ent)) {
      setEntities([...entitiesRef.current, ent]);
      setSelectedId(ent.id);
      selRef.current = ent.id;
      // keep drawing with the same tool, but show the new shape's dimensions
    }
    rerender(); redraw();
  };

  const endLine = (closed: boolean) => {
    const d = draft.current;
    const pts = d.pts.filter((p, i) => i === 0 || dist(p, d.pts[i - 1]) > 1e-6);
    d.pts = [];
    d.cursor = null;
    if (pts.length >= 2) {
      const ent = makePoly(pts, closed && pts.length >= 3);
      setEntities([...entitiesRef.current, ent]);
      setSelectedId(ent.id);
      selRef.current = ent.id;
    }
    rerender(); redraw();
  };

  const onCornerTap = (sx: number, sy: number) => {
    let best: { id: string; key: number | "r"; d: number } | null = null;
    for (const e of entitiesRef.current) for (const c of cornerCandidates(e)) {
      const [cx, cy] = toScreen(c.pos);
      const d = Math.hypot(cx - sx, cy - sy);
      if (d <= 22 && (!best || d < best.d)) best = { id: e.id, key: c.key, d };
    }
    if (best) {
      setCorner({ id: best.id, key: best.key });
      setSelectedId(best.id);
      // a first tap on a sharp corner proposes a sensible default radius
      const e = entitiesRef.current.find((x) => x.id === best!.id)!;
      if (getCornerRadius(e, best.key) <= 0) {
        const r = Math.min(2, round(maxCornerRadius(e, best.key) / 2, 1));
        setEntities(entitiesRef.current.map((x) => (x.id === e.id ? setCornerRadius(e, best!.key, r) : x)));
      }
    } else setCorner(null);
    redraw();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const [sx, sy] = [e.offsetX, e.offsetY];
    const before = toWorld(sx, sy);
    const scale = Math.min(400, Math.max(0.2, view.current.scale * Math.exp(-e.deltaY * 0.0015)));
    view.current.scale = scale;
    view.current.cx = before[0] - (sx - size.current.w / 2) / scale;
    view.current.cy = before[1] + (sy - size.current.h / 2) / scale;
    redraw();
  };

  // ---- keyboard ----------------------------------------------------------------------------------
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      else if (e.key === "Escape") { if (draft.current.pts.length) { draft.current.pts = []; draft.current.cursor = null; rerender(); redraw(); } else setTool("select"); }
      else if (e.key === "Enter") { if (toolRef.current === "line" && draft.current.pts.length) endLine(false); }
      else if (e.key === "Delete" || e.key === "Backspace") deleteSelected();
      else {
        const map: Record<string, Tool> = { v: "select", l: "line", r: "rect", c: "circle", a: "arc", p: "polygon", e: "ellipse", f: "corner" };
        const t = map[e.key.toLowerCase()];
        if (t && !e.ctrlKey && !e.metaKey) setTool(t);
      }
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);

  const deleteSelected = () => {
    const id = selRef.current;
    if (!id) return;
    setEntities(entitiesRef.current.filter((e) => e.id !== id));
    setSelectedId(null);
    selRef.current = null;
    setCorner(null);
  };

  /** Helper geometry toggle: construction shapes stay visible and snappable but are not extruded. */
  const toggleConstruction = () => {
    const id = selRef.current;
    if (!id) return;
    setEntities(entitiesRef.current.map((e) => (e.id === id ? { ...e, construction: !e.construction, anchor: false } : e)));
  };

  /** Fixing-helper toggle: the shape marks where a link to another project goes (never extruded). */
  const toggleAnchor = () => {
    const id = selRef.current;
    if (!id) return;
    setEntities(entitiesRef.current.map((e) => (e.id === id ? { ...e, anchor: !e.anchor, construction: false } : e)));
  };

  const done = () => {
    if (draft.current.pts.length >= 2 && toolRef.current === "line") endLine(false);
    finishSketch(entitiesRef.current, consRef.current, bindsRef.current);
  };
  const cancel = () => {
    if (dirty()) setConfirmCancel(true);
    else cancelSketch();
  };

  const selected = entities.find((e) => e.id === selectedId) ?? null;
  const toolInfo = TOOLS.find((x) => x.id === tool)!;
  const analysis = useMemo(() => analyzeProfile(entities), [entities]);

  const applyField = (field: Field, v: number, entityId: string, keepBind = false) => {
    const ent = entitiesRef.current.find((e) => e.id === entityId);
    if (!ent) return;
    const bk = sketchBindKey(entityId, field.key);
    if (!keepBind && bindsRef.current[bk]) { const { [bk]: _drop, ...rest } = bindsRef.current; setBinds(rest); } // typing a value frees the variable
    const fresh = entityFields(ent).find((f) => f.key === field.key);
    if (!fresh) return;
    const min = fresh.min ?? 0;
    if (!Number.isFinite(v) || v < min || (min === 0 && fresh.unit === "mm" && v <= 0 && fresh.key !== "r")) return;
    const next = fresh.set(v);
    setEntities(entitiesRef.current.map((e) => (e.id === entityId ? next : e)));
    // a typed size may push the shape out of the visible area: bring it back into view
    const out = entityPaths(next).some((path) => path.pts.some((q) => {
      const [sx, sy] = toScreen(q);
      return sx < 0 || sy < 0 || sx > size.current.w || sy > size.current.h;
    }));
    if (out) fit();
  };

  return (
    <div class="sketch-editor" data-testid="sketch-editor">
      <header class="sketch-top">
        <Btn onClick={cancel} testId="sketch-cancel"><IClose size={18} />Annuler</Btn>
        <div class="sketch-title">
          <b>Esquisse</b>
          <span>{planeLabel}</span>
          <span class={`chip-state ${analysis.loops.length ? "ok" : "warn"}`} data-testid="sketch-profile-state">
            {analysis.loops.length ? `${analysis.loops.length} contour${analysis.loops.length > 1 ? "s" : ""} fermé${analysis.loops.length > 1 ? "s" : ""}` : "Aucun contour fermé"}
          </span>
        </div>
        <button class="icon-btn" onClick={() => openTuto("esquisse-plan")} aria-label="Aide sur l'esquisse" title="Aide sur l'esquisse" data-testid="sketch-help"><IHelp /></button>
        <Btn primary onClick={done} testId="sketch-done"><ICheck size={18} />Terminer</Btn>
      </header>

      <div class="sketch-body">
        <nav class="sketch-tools" aria-label="Outils d'esquisse">
          {TOOLS.map((t) => (
            <button key={t.id} class={`tool${tool === t.id ? " on" : ""}`} onClick={() => setTool(t.id)} data-testid={`tool-${t.id}`} aria-pressed={tool === t.id} title={t.label}>
              <t.icon size={22} /><span>{t.label}</span>
            </button>
          ))}
          <div class="tool-sep" />
          <button class="tool" onClick={undo} disabled={!past.current.length} data-testid="sketch-undo" aria-label="Défaire la dernière action"><IUndo size={22} /><span>Défaire</span></button>
          <button class="tool" onClick={redo} disabled={!future.current.length} data-testid="sketch-redo" aria-label="Refaire"><IRedo size={22} /><span>Refaire</span></button>
          <button class="tool" onClick={deleteSelected} disabled={!selectedId} data-testid="sketch-delete" aria-label="Supprimer la forme"><ITrash size={22} /><span>Supprimer</span></button>
          <button class={`tool${selected?.construction ? " on" : ""}`} onClick={toggleConstruction} disabled={!selectedId} aria-pressed={!!selected?.construction} data-testid="sketch-construction" title="Forme d'aide : visible mais jamais extrudée"><IGrid size={22} /><span>Aide</span></button>
          <button class={`tool${selected?.anchor ? " on" : ""}`} onClick={toggleAnchor} disabled={!selectedId} aria-pressed={!!selected?.anchor} data-testid="sketch-anchor" title="Aide fixation : repère de liaison avec un autre projet, jamais extrudé"><ILink size={22} /><span>Fixation</span></button>
          <button class={`tool${gridOn ? " on" : ""}`} onClick={() => setGridOn(!gridOn)} aria-pressed={gridOn} data-testid="toggle-grid"><IGrid size={22} /><span>Grille</span></button>
          <button class={`tool${snapOn ? " on" : ""}`} onClick={() => setSnapOn(!snapOn)} aria-pressed={snapOn} data-testid="toggle-snap"><IMagnet size={22} /><span>Accroche</span></button>
          <button class={`tool${cons.length ? " on" : ""}`} onClick={() => setConsSheet(true)} data-testid="sketch-constraints" title="Contraintes : horizontal, parallèle, même longueur…"><IMagnet size={22} /><span>Contraintes{cons.length ? ` (${cons.length})` : ""}</span></button>
          <button class="tool" onClick={() => setSnapSheet(true)} data-testid="snap-options"><ISettings size={22} /><span>Types</span></button>
          <button class="tool" onClick={fit} data-testid="sketch-fit"><IFit size={22} /><span>Ajuster</span></button>
        </nav>

        <div class="sketch-canvas-wrap" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            data-testid="sketch-canvas"
            onPointerDown={onDown as never}
            onPointerMove={onMove as never}
            onPointerUp={onUp as never}
            onPointerCancel={((e: PointerEvent) => { pointers.current.delete(e.pointerId); press.current = null; transient.current = null; gesture.current = null; redraw(); }) as never}
            onWheel={onWheel as never}
            onContextMenu={(e) => e.preventDefault()}
          />
          <div class="sketch-hint" data-testid="sketch-hint">{toolInfo.hint}</div>
          {tool === "line" && draft.current.pts.length >= 2 && (
            <div class="sketch-float"><Btn primary onClick={() => endLine(false)} testId="line-finish">Terminer la ligne</Btn></div>
          )}
          {tool === "polygon" && (
            <div class="sketch-float" data-testid="polygon-sides">
              <span>Côtés</span>
              <Btn onClick={() => setPolyN(Math.max(3, polyN - 1))} aria-label="Moins de côtés">−</Btn>
              <b>{polyN}</b>
              <Btn onClick={() => setPolyN(Math.min(64, polyN + 1))} aria-label="Plus de côtés">+</Btn>
            </div>
          )}
        </div>

        {(selected || corner) && (
          <aside class="sketch-inspector" data-testid="sketch-inspector">
            {tool === "corner" && corner && selected ? (
              <CornerEditor entity={selected} cornerKey={corner.key} onLive={(r) => setEntities(entitiesRef.current.map((e) => (e.id === selected.id ? setCornerRadius(e, corner.key, r) : e)), false)} onCommit={(r) => {
                const base = entitiesRef.current;
                setEntities(base.map((e) => (e.id === selected.id ? setCornerRadius(e, corner.key, r) : e)));
              }} />
            ) : selected ? (
              <>
                <h3>{ENTITY_LABEL[selected.type]}</h3>
                <div class="fields">
                  {entityFields(selected).map((f) => (
                    <NumRow key={`${selected.id}-${f.key}`} field={f} onCommit={(v) => applyField(f, v, selected.id)}
                      bound={binds[sketchBindKey(selected.id, f.key)]} onFx={() => setFxPrompt({ field: f, entityId: selected.id })} />
                  ))}
                </div>
                {selected.type === "poly" && cornerCandidates(selected).length > 0 && <div class="hint">Pour arrondir un coin : outil « Congé 2D ».</div>}
              </>
            ) : null}
          </aside>
        )}
      </div>

      {prompt && (
        <Sheet title={prompt.field.label} onClose={() => setPrompt(null)} testId="dim-prompt">
          <PromptForm field={prompt.field} onSubmit={(v) => { applyField(prompt.field, v, prompt.entityId); setPrompt(null); }} />
        </Sheet>
      )}
      {fxPrompt && (
        <FxPrompt field={fxPrompt.field} current={binds[sketchBindKey(fxPrompt.entityId, fxPrompt.field.key)] ?? ""} onClose={() => setFxPrompt(null)}
          onApply={(expr) => {
            const k = sketchBindKey(fxPrompt.entityId, fxPrompt.field.key);
            if (expr === null) { const { [k]: _d, ...rest } = bindsRef.current; setBinds(rest); setFxPrompt(null); return null; }
            const { values } = variableValues(state.doc);
            let v: number;
            try { v = evaluate(expr, values); } catch (err) { return (err as Error).message; }
            if (!Number.isFinite(v)) return "Le résultat n'est pas un nombre.";
            if (fxPrompt.field.unit === "mm" && fxPrompt.field.min === undefined && v <= 0) return "La valeur doit être positive.";
            pushHistory();
            setBinds({ ...bindsRef.current, [k]: expr });
            applyField(fxPrompt.field, v, fxPrompt.entityId, true);
            setFxPrompt(null);
            return null;
          }} />
      )}
      {consSheet && (
        <ConstraintsSheet entities={entities} constraints={cons} selectedId={selectedId} onClose={() => setConsSheet(false)}
          onAdd={(c) => setConstraints([...consRef.current, c])}
          onRemove={(id) => { pushHistory(); const c = consRef.current.filter((x) => x.id !== id); consRef.current = c; setConsRaw(c); }} />
      )}
      {snapSheet && (
        <Sheet title="Types d'accroche" onClose={() => setSnapSheet(false)} testId="snap-sheet">
          {SNAP_KINDS.map((k) => (
            <Toggle key={k} label={SNAP_LABEL[k]} on={kinds[k]} testId={`snap-kind-${k}`} onChange={(v) => {
              const next = { ...kindsRef.current, [k]: v };
              setKinds(next);
              try { localStorage.setItem("dao3d-snap-kinds", JSON.stringify(next)); } catch { /* private mode */ }
            }} />
          ))}
          <p class="hint">Tangente et perpendiculaire apparaissent en traçant une ligne, à partir du point précédent. « Sur la forme » colle le point au contour le plus proche (désactivé par défaut : il concurrence la grille).</p>
        </Sheet>
      )}
      {confirmCancel && (
        <Sheet title="Abandonner l'esquisse ?" onClose={() => setConfirmCancel(false)} testId="confirm-cancel">
          <p>Les modifications de cette esquisse seront perdues.</p>
          <div class="row">
            <Btn danger onClick={() => cancelSketch()} testId="confirm-discard">Abandonner</Btn>
            <Btn onClick={() => setConfirmCancel(false)}>Continuer l'esquisse</Btn>
          </div>
        </Sheet>
      )}
    </div>
  );
}

const ENTITY_LABEL: Record<SketchEntity["type"], string> = {
  poly: "Ligne / polyligne", rect: "Rectangle", circle: "Cercle", ellipse: "Ellipse", arc: "Arc", polygon: "Polygone",
};

/** The shape being drawn, from the points placed so far and the cursor. */
function previewEntity(tool: Tool, pts: Vec2[], cur: Vec2, n: number): SketchEntity | null {
  if (!pts.length) return null;
  const a = pts[0];
  switch (tool) {
    case "rect": return makeRect(a, cur);
    case "circle": return makeCircle(a, dist(a, cur));
    case "ellipse": return makeEllipse(a, Math.abs(cur[0] - a[0]), Math.abs(cur[1] - a[1]));
    case "polygon": return makePolygon(a, dist(a, cur), n, Math.atan2(cur[1] - a[1], cur[0] - a[0]));
    case "arc": return pts.length >= 2 ? makeArc(pts[0], cur, pts[1]) : makePoly([pts[0], cur], false);
    default: return null;
  }
}

function liveReadout(tool: Tool, pts: Vec2[], cur: Vec2): string | null {
  const f = (v: number) => String(round(v, 2)).replace(".", ",");
  if (!pts.length) return `${f(cur[0])} ; ${f(cur[1])}`;
  const a = pts[pts.length - 1];
  switch (tool) {
    case "line": return `${f(dist(a, cur))} mm`;
    case "rect": return `${f(Math.abs(cur[0] - pts[0][0]))} × ${f(Math.abs(cur[1] - pts[0][1]))}`;
    case "circle": return `Ø ${f(dist(pts[0], cur) * 2)}`;
    case "polygon": return `R ${f(dist(pts[0], cur))}`;
    case "ellipse": return `${f(Math.abs(cur[0] - pts[0][0]) * 2)} × ${f(Math.abs(cur[1] - pts[0][1]) * 2)}`;
    default: return null;
  }
}

function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, tappable = false) {
  ctx.font = "13px system-ui, sans-serif";
  const w = ctx.measureText(text).width + 14;
  const h = 24;
  const rx = x - w / 2;
  const ry = y - h / 2;
  ctx.fillStyle = tappable ? "rgba(255,138,31,0.95)" : "rgba(15,22,36,0.9)";
  ctx.strokeStyle = tappable ? "#ffd8b0" : "#3a4c72";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(tappable ? rx : x, tappable ? ry : y - h, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = tappable ? "#1a0f00" : "#e8edf7";
  ctx.textBaseline = "middle";
  ctx.fillText(text, (tappable ? rx : x) + 7, (tappable ? ry : y - h) + h / 2);
  ctx.textBaseline = "alphabetic";
  return tappable ? { x: rx, y: ry, w, h } : { x, y: y - h, w, h };
}

// ---------------------------------------------------------------------- small forms --

function FxPrompt({ field, current, onApply, onClose }: { field: Field; current: string; onApply: (expr: string | null) => string | null; onClose: () => void }) {
  const [text, setText] = useState(current);
  const [err, setErr] = useState("");
  const names = (state.doc.variables ?? []).map((v) => v.name).join(", ");
  return (
    <Sheet title={`${field.label} : formule`} onClose={onClose} testId="fx-sketch-prompt">
      <p class="hint">{names ? `Variables : ${names}.` : "Aucune variable : créez-en dans le menu Variables."} Exemple : largeur / 2 + 3</p>
      <form class="prompt" onSubmit={(e) => { e.preventDefault(); setErr(onApply(text.trim()) ?? ""); }}>
        <input type="text" value={text} data-testid="fx-sketch-input" onInput={(e) => { setText((e.target as HTMLInputElement).value); setErr(""); }} />
        <Btn primary type="submit" testId="fx-sketch-ok"><ICheck size={18} />OK</Btn>
      </form>
      {err && <p class="error" data-testid="fx-sketch-error">{err}</p>}
      {current && <Btn onClick={() => onApply(null)} testId="fx-sketch-free">Libérer la cote</Btn>}
    </Sheet>
  );
}

function NumRow({ field, onCommit, bound, onFx }: { field: Field; onCommit: (v: number) => void; bound?: string; onFx?: () => void }) {
  const dec = field.int ? 0 : 2;
  const show = (v: number) => String(round(v, dec)).replace(".", ",");
  const [text, setText] = useState(show(field.value));
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setText(show(field.value)); }, [field.value]);
  const commit = () => {
    editing.current = false;
    const v = parseNum(text);
    if (v === null) return setText(show(field.value));
    onCommit(v);
  };
  return (
    <label class="numrow">
      <span>{field.label}</span>
      <span class="param-num">
        <input type="text" inputMode="decimal" value={text} data-testid={`field-${field.key}`} aria-label={field.label} disabled={bound !== undefined}
          onFocus={(e) => { editing.current = true; (e.target as HTMLInputElement).select(); }}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
        {field.unit && <span class="unit">{field.unit}</span>}
        {onFx && <button type="button" class={`fx-btn${bound !== undefined ? " on" : ""}`} onClick={onFx} title={bound !== undefined ? `= ${bound}` : "Piloter par une variable"} data-testid={`fx-${field.key}`} aria-label="Formule">ƒ</button>}
      </span>
    </label>
  );
}

function PromptForm({ field, onSubmit }: { field: Field; onSubmit: (v: number) => void }) {
  const [text, setText] = useState(String(round(field.value, field.int ? 0 : 3)).replace(".", ","));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const submit = () => { const v = parseNum(text); if (v !== null) onSubmit(v); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }} class="prompt">
      <input ref={ref} type="text" inputMode="decimal" value={text} data-testid="prompt-input" onInput={(e) => setText((e.target as HTMLInputElement).value)} />
      <span class="unit">{field.unit}</span>
      <Btn primary type="submit" testId="prompt-ok"><ICheck size={18} />OK</Btn>
    </form>
  );
}

function CornerEditor({ entity, cornerKey, onLive, onCommit }: { entity: SketchEntity; cornerKey: number | "r"; onLive: (r: number) => void; onCommit: (r: number) => void }) {
  const max = maxCornerRadius(entity, cornerKey);
  const r = getCornerRadius(entity, cornerKey);
  return (
    <>
      <h3>Congé 2D</h3>
      <ParamField label="Rayon" value={r} min={0} max={Math.max(1, Math.round(max * 10) / 10)} step={0.1} unit="mm" testId="corner-r" onLive={onLive} onCommit={onCommit} />
      {entity.type === "rect" && <div class="hint">Le rayon s'applique aux 4 coins du rectangle.</div>}
      <div class="hint">0 supprime le congé.</div>
    </>
  );
}
