import { faceOfEdges } from "../model/textface";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  clearSelection, fitView, requestView, set, setSelection, startChamfer, startExtrude, startFillet, startRevolve, startHead, startHole, startBoreTap, startShell, startPocket, startText, startTexture, startThread, openSketch, state, toast,
  useApp, type MeasureState,
} from "../app";
import { Viewer, type PickResult, type SketchLines, type SnapResult } from "./viewer";
import { tangentChain, angleAt, distance3, hasCircleOutline, sketchPlaneForFace } from "../model/topology";
import { usedSketches } from "../model/doc";
import { boreFace, circleFace, rodFace, roundFaceCentre } from "../model/rodparts";
import { entityPaths } from "../sketch/entities";
import type { Feature, Vec3 } from "../model/types";
import { analyzeProfile } from "../sketch/profile";
import { Btn } from "./components";
import { textTriangles } from "../model/textface";
import { ICheck, IClose, IChamfer, ICube, IExtrude, IRevolve, ICylinder, IFillet, IFit, IGrid, IHole, ISketch, IText } from "./icons";

const fmt1 = (v: number) => (Math.round(v * 100) / 100).toString().replace(".", ",");

/** The viewer's live instance, for exports (PNG capture). */
export let viewerInstance: Viewer | null = null;

export function ViewerPane() {
  const app = useApp();
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [, bump] = useState(0);

  // ---- create the viewer once -------------------------------------------------
  useEffect(() => {
    const v = new Viewer(host.current!, {
      onTap: (pick, screen, additive) => handleTap(pick, screen, additive),
      onMeasureTap: (snap) => handleMeasureTap(snap),
    });
    v.onViewChange = () => {};
    viewer.current = v;
    viewerInstance = v;
    (window as unknown as { __viewer: Viewer }).__viewer = v; // handy for tests / debugging
    bump((n) => n + 1);
    return () => {
      v.dispose();
      viewerInstance = null;
    };
  }, []);

  // ---- overlay panels (phones): keep the part centred in the uncovered area -------------------
  useEffect(() => {
    const update = () => {
      const v = viewer.current, h = host.current;
      if (!v || !h) return;
      const panel = h.parentElement?.querySelector<HTMLElement>(":scope > .panel");
      let bottom = 0, right = 0;
      if (panel && getComputedStyle(panel).position === "absolute") {
        const pr = panel.getBoundingClientRect(), hr = h.getBoundingClientRect();
        if (pr.height >= hr.height - 2) right = Math.max(0, Math.round(hr.right - pr.left)); // full-height side panel
        else bottom = Math.max(0, Math.round(hr.bottom - pr.top));
      }
      v.setInset(bottom, right);
    };
    const raf = requestAnimationFrame(update);
    const panel = host.current?.parentElement?.querySelector<HTMLElement>(":scope > .panel");
    const ro = new ResizeObserver(update);
    if (host.current) ro.observe(host.current);
    if (panel) ro.observe(panel);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [app.edit?.featureId, app.showHistory, !!app.measure]);

  // ---- state -> viewer --------------------------------------------------------
  useEffect(() => {
    const m = app.result?.mesh ?? null;
    viewer.current?.setMesh(m);
    // letters of the texts get their own colour on screen (the STL carries no colour)
    const tris: number[] = [];
    if (m) for (const f of app.doc.features) if (f.kind === "text" && !f.suppressed && app.result?.statuses[f.id]?.ok) for (const t of textTriangles(m, f)) tris.push(t);
    viewer.current?.setTint(tris);
  }, [app.result]);
  useEffect(() => { viewer.current?.setReference(app.reference?.mesh.positions ?? null); }, [app.reference]);
  useEffect(() => { viewer.current?.setSelection(app.selection); }, [app.selection, app.result]);
  useEffect(() => { if (app.fitTick) viewer.current?.frameNow(); }, [app.fitTick]);
  useEffect(() => { if (app.viewReq) viewer.current?.setView(app.viewReq.name); }, [app.viewReq]);
  useEffect(() => { viewer.current?.setOrtho(app.ortho); }, [app.ortho]);
  useEffect(() => { viewer.current?.setMeasureMode(!!app.measure); }, [app.measure]);

  const sketches = useMemo<SketchLines[]>(() => {
    const used = usedSketches(app.doc);
    return app.doc.features
      .filter((f) => f.kind === "sketch" && f.entities.length && !used.has(f.id))
      .map((f) => {
        const sk = f as Extract<typeof f, { kind: "sketch" }>;
        return { id: sk.id, plane: sk.plane, paths: sk.entities.flatMap((e) => entityPaths(e).map((p) => (p.closed ? [...p.pts, p.pts[0]] : p.pts))), active: false };
      });
  }, [app.doc]);
  useEffect(() => { viewer.current?.setSketches(app.sketch ? [] : sketches); }, [sketches, app.sketch]);

  // ---- measure overlay --------------------------------------------------------
  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    const m = app.measure;
    const mesh = app.result?.mesh;
    if (!m) return v.setMeasure([], [], null);
    if (m.mode === "box" && mesh?.bbox) {
      const { min, max } = mesh.bbox;
      const dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
      v.setMeasure([], [
        { pos: [(min[0] + max[0]) / 2, min[1], min[2]], text: `${fmt1(dx)} mm` },
        { pos: [max[0], (min[1] + max[1]) / 2, min[2]], text: `${fmt1(dy)} mm` },
        { pos: [max[0], max[1], (min[2] + max[2]) / 2], text: `${fmt1(dz)} mm` },
      ], mesh.bbox);
      return;
    }
    const labels: { pos: Vec3; text: string }[] = [];
    if (m.mode === "distance" && m.points.length === 2) {
      const [a, b] = m.points;
      labels.push({ pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], text: `${fmt1(distance3(a, b))} mm` });
    }
    if (m.mode === "angle" && m.points.length === 3) {
      const ang = angleAt(m.points[0], m.points[1], m.points[2]);
      if (ang !== null) labels.push({ pos: m.points[1], text: `${fmt1(ang)}°` });
    }
    v.setMeasure(m.points, labels, null);
  }, [app.measure, app.result]);

  // ---- context menu position ---------------------------------------------------
  const menuStyle = useMemo(() => {
    if (!app.tapAt || !host.current) return null;
    const r = host.current.getBoundingClientRect();
    const x = Math.min(Math.max(app.tapAt.x - r.left, 8), r.width - 8);
    const y = Math.min(Math.max(app.tapAt.y - r.top, 8), r.height - 8);
    const flipUp = y > r.height * 0.55;
    // the menu is about 215 px wide: put it right of the tap, else left of it, else against the right edge — never off screen
    const W = 215;
    let left = x + 14;
    if (left + W > r.width - 8) left = x - 14 - W >= 8 ? x - 14 - W : Math.max(8, r.width - 8 - W);
    // anchor on the side with room and cap the height so a long menu (circular faces have 10 entries) scrolls instead of running off screen
    return flipUp
      ? { left: `${left}px`, bottom: `${r.height - y + 14}px`, maxHeight: `${Math.max(120, y - 14 - 8)}px` }
      : { left: `${left}px`, top: `${y + 14}px`, maxHeight: `${Math.max(120, r.height - y - 14 - 8)}px` };
  }, [app.tapAt]);

  const sel = app.selection;
  const mesh = app.result?.mesh;
  const faceInfo = sel.faces.length && mesh ? mesh.faces[sel.faces[0]] : null;
  const showMenu = !!menuStyle && !app.edit && !app.sketch && !app.measure && (sel.faces.length > 0 || sel.edges.length > 0 || !!sel.sketch);
  const selSketch = sel.sketch ? app.doc.features.find((f): f is Extract<Feature, { kind: "sketch" }> => f.id === sel.sketch && f.kind === "sketch") : undefined;
  const sketchLoops = selSketch ? analyzeProfile(selSketch.entities).loops.length : 0;
  const hasSolid = app.doc.features.some((f) => f.kind !== "sketch" && !f.suppressed);

  return (
    <div class="viewport" ref={host} data-testid="viewport">
      <div class="view-tools">
        <button class="icon-btn" onClick={fitView} aria-label="Ajuster la vue à la pièce" title="Ajuster la vue (F)" data-testid="fit"><IFit /></button>
        <button class={`icon-btn txt${app.ortho ? " on" : ""}`} onClick={() => set({ ortho: !state.ortho })} aria-pressed={app.ortho} aria-label="Basculer perspective / orthographique" title="Perspective / orthographique (O)" data-testid="ortho">{app.ortho ? "Ortho" : "Persp"}</button>
        <button class="icon-btn txt" onClick={() => set({ dialog: "views" })} aria-label="Vues prédéfinies" data-testid="views-btn">Vues</button>
      </div>
      {!app.engineReady && !app.engineError && (
        <div class="loading" data-testid="loading"><div class="spinner" />Chargement du moteur 3D…<small>Première ouverture : environ 7 Mo, ensuite le moteur est disponible hors ligne.</small></div>
      )}
      {app.engineError && <div class="loading error" data-testid="engine-error"><IClose />{app.engineError}<Btn onClick={() => location.reload()}>Recharger</Btn></div>}
      {app.engineReady && !mesh && !app.computing && app.doc.features.length === 0 && !app.sketch && (
        <div class="empty-hint" data-testid="empty-hint">Ajoutez une forme (<b>Formes</b>) ou dessinez une <b>Esquisse</b> pour commencer.</div>
      )}
      {app.computing && <div class="busy" aria-live="polite" data-testid="busy">Calcul…</div>}
      {showMenu && menuStyle && (
        <div class="ctx-menu" style={menuStyle} role="menu" data-testid="context-menu">
          {selSketch && (
            <>
              <div class="ctx-title" data-testid="ctx-sketch-title">Esquisse · {sketchLoops} contour{sketchLoops > 1 ? "s" : ""} fermé{sketchLoops > 1 ? "s" : ""}</div>
              <button role="menuitem" onClick={() => startExtrude(selSketch.id)} disabled={!sketchLoops} title={sketchLoops ? "" : "Aucun contour fermé à extruder"} data-testid="act-sketch-extrude"><IExtrude />Extruder</button>
              {hasSolid && <button role="menuitem" onClick={() => startExtrude(selSketch.id, "cut")} disabled={!sketchLoops} data-testid="act-sketch-cut"><IExtrude />Extruder (enlever)</button>}
              <button role="menuitem" onClick={() => startRevolve(selSketch.id)} disabled={!sketchLoops} data-testid="act-sketch-revolve"><IRevolve />Révolution</button>
              <button role="menuitem" onClick={() => openSketch(selSketch.plane, selSketch.id)} data-testid="act-sketch-edit"><ISketch />Modifier l'esquisse</button>
            </>
          )}
          {!selSketch && <div class="ctx-title">
            {sel.edges.length ? `${sel.edges.length} arête${sel.edges.length > 1 ? "s" : ""}` : faceInfo?.type === "PLANE" ? "Face plane" : "Face courbe"}
          </div>}
          {faceInfo?.type === "PLANE" && !sel.edges.length && (
            <button role="menuitem" onClick={() => {
              if (!faceInfo.normal || !state.tapPoint) return;
              const plane = sketchPlaneForFace(mesh!, sel.faces[0], state.tapPoint);
              // a round face (even with a thread cut into its edge) is centred on its circle whatever its edges look like
              // (only when the outline's circle edges did not already give the exact centre)
              const c = hasCircleOutline(mesh!, sel.faces[0]) ? null : roundFaceCentre(mesh!, sel.faces[0]);
              openSketch(c ? { ...plane, origin: c } : plane);
            }} data-testid="act-sketch-face"><ISketch />Esquisse sur la face</button>
          )}
          {(() => {
            // the outline of a flat face (the face itself, or some of its edges) can be cut inwards
            const i = !mesh ? null : sel.edges.length ? faceOfEdges(mesh, sel.edges) : faceInfo?.type === "PLANE" ? sel.faces[0] : null;
            return i === null ? null : <button role="menuitem" onClick={() => startPocket(i)} data-testid="act-pocket"><IExtrude />Extruder à l'intérieur</button>;
          })()}
          {(sel.edges.length > 0 || faceInfo) && (
            <>
              <button role="menuitem" onClick={startFillet} data-testid="act-fillet"><IFillet />Congé</button>
              <button role="menuitem" onClick={startChamfer} data-testid="act-chamfer"><IChamfer />Chanfrein</button>
            </>
          )}
          {faceInfo?.type === "CYLINDRE" && !sel.edges.length && mesh && rodFace(mesh, sel.faces[0]) && (
            <button role="menuitem" onClick={() => startThread(sel.faces[0])} data-testid="act-thread"><IHole />Filet sur la tige</button>
          )}
          {faceInfo?.type === "CYLINDRE" && !sel.edges.length && mesh && boreFace(mesh, sel.faces[0]) && (
            <button role="menuitem" onClick={() => startBoreTap(sel.faces[0])} data-testid="act-bore-tap"><IHole />Tarauder ce trou</button>
          )}
          {faceInfo?.type === "PLANE" && !sel.edges.length && mesh && circleFace(mesh, sel.faces[0]) && (
            <>
              <button role="menuitem" onClick={() => startHead(sel.faces[0], "round")} data-testid="act-head-round"><ICylinder />Tête ronde</button>
              <button role="menuitem" onClick={() => startHead(sel.faces[0], "hexmale")} data-testid="act-head-hexmale"><ICube />Tête hexagonale mâle</button>
              <button role="menuitem" onClick={() => startHead(sel.faces[0], "hexfemale")} data-testid="act-head-hexfemale"><IHole />Tête hexagonale femelle</button>
            </>
          )}
          {faceInfo?.type === "PLANE" && !sel.edges.length && (
            <>
              <button role="menuitem" onClick={() => startHole(sel.faces[0], state.tapPoint)} data-testid="act-hole"><IHole />Trou</button>
              <button role="menuitem" onClick={() => startShell(sel.faces[0])} data-testid="act-shell"><IChamfer />Coque</button>
              <button role="menuitem" onClick={() => startText(sel.faces[0])} data-testid="act-text"><IText />Texte sur la face</button>
            </>
          )}
          {sel.faces.length > 0 && !sel.edges.length && (
            <button role="menuitem" onClick={() => startTexture(sel.faces)} data-testid="act-texture"><IGrid />État de surface (texture)</button>
          )}
          <button role="menuitem" class="ghost" onClick={clearSelection} data-testid="act-clear"><IClose />Désélectionner</button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ handlers --

function handleTap(pick: PickResult, screen: { x: number; y: number }, additive: boolean) {
  if (state.edit || state.sketch || state.measure) return;
  if (pick.sketch) {
    // a drawing made on a plane: select it so that it can be extruded straight away
    if (state.selection.sketch === pick.sketch) return clearSelection();
    return setSelection({ faces: [], edges: [], sketch: pick.sketch }, screen, pick.point);
  }
  const mesh = state.result?.mesh;
  if (!mesh || !mesh.faces.length) return; // draft mesh: no topology yet
  if (pick.edge !== null) {
    const chain = tangentChain(mesh.edges, pick.edge);
    const cur = new Set(state.selection.edges);
    const allIn = chain.every((i) => cur.has(i));
    if (allIn) chain.forEach((i) => cur.delete(i));
    else chain.forEach((i) => cur.add(i));
    const edges = [...cur].sort((a, b) => a - b);
    if (!edges.length) return clearSelection();
    return setSelection({ faces: [], edges: additive ? edges : edges }, screen, pick.point);
  }
  if (pick.face !== null) {
    if (state.selection.faces[0] === pick.face && !state.selection.edges.length) return clearSelection();
    return setSelection({ faces: [pick.face], edges: [] }, screen, pick.point);
  }
  clearSelection();
}

function handleMeasureTap(snap: SnapResult | null) {
  const m = state.measure;
  if (!m || m.mode === "box") return;
  if (!snap) return toast("Touchez la pièce pour placer un point.", "info");
  const need = m.mode === "distance" ? 2 : 3;
  const points = m.points.length >= need ? [snap.point] : [...m.points, snap.point];
  set({ measure: { ...m, points } as MeasureState });
}
