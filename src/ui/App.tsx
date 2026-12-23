import { useEffect, useRef, useState } from "preact/hooks";
import {
  cancelEdit, clearSelection, commitEdit, applyUpdate, deleteFeature, editFeature, fitView, moveFeature, redo, renameFeature, setDensity, toggleSuppressed, renameProject, requestView, saveNow, set,
  sketchIsUsed, startExtrude, startPattern, startRevolve, state, undo, useApp, type ViewName,
} from "../app";
import { PATTERN_SOURCES, featureLabel, fmt, moveProblem } from "../model/doc";
import { analyzeProfile } from "../sketch/profile";
import { Btn, Segmented } from "./components";
import { Dialogs } from "./Dialogs";
import { EditPanel } from "./EditPanel";
import { IUpload,
  ICube, IExtrude, IList, IMenu, IRedo, IRevolve, IRuler, ISketch, IUndo, IWarn, IClose, IEye, IHole, IFillet, IChamfer, ITrash, IEyeOff, IUp, IDown, IEdit, IText, IGrid,
} from "./icons";
import { SketchEditor } from "./SketchEditor";
import { ViewerPane } from "./ViewerPane";

const SAVE_LABEL = { saved: "Enregistré", saving: "Enregistrement…", unsaved: "Modifié", error: "Erreur d'enregistrement" } as const;

export function App() {
  const app = useApp();
  useShortcuts();

  if (app.sketch) {
    return (
      <div class="app">
        <SketchEditor key={app.sketch.featureId} />
        <UpdateBanner />
        <Toasts />
        <Dialogs />
      </div>
    );
  }

  const busyEdit = !!app.edit;
  return (
    <div class={`app${busyEdit ? " editing" : ""}`}>
      <TopBar />
      <main class="main">
        <ViewerPane />
        {busyEdit ? <EditPanel /> : app.showHistory ? <HistoryPanel /> : app.measure ? <MeasurePanel /> : null}
      </main>
      {!busyEdit && <Toolbar />}
      <UpdateBanner />
      <Toasts />
      <Dialogs />
    </div>
  );
}

// ---------------------------------------------------------------------- top bar --

function TopBar() {
  const app = useApp();
  const [name, setName] = useState(app.doc.name);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setName(app.doc.name); }, [app.doc.name, app.doc.id]);
  const lock = !!app.edit;
  return (
    <header class="topbar">
      <button class="icon-btn" onClick={() => set({ dialog: "menu" })} aria-label="Menu" data-testid="menu-btn"><IMenu /></button>
      <div class="titlebox">
        <input
          class="title-input" value={name} aria-label="Nom du projet" data-testid="project-name" maxLength={120}
          onFocus={() => { editing.current = true; }}
          onInput={(e) => setName((e.target as HTMLInputElement).value)}
          onBlur={() => { editing.current = false; if (!name.trim()) setName(app.doc.name); else renameProject(name); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        />
        <span class={`save ${app.saveState}`} data-testid="save-state" aria-live="polite">{SAVE_LABEL[app.saveState]}</span>
      </div>
      <button class="icon-btn" onClick={undo} disabled={lock || !app.past.length} aria-label="Annuler" title="Annuler (Ctrl+Z)" data-testid="undo"><IUndo /></button>
      <button class="icon-btn" onClick={redo} disabled={lock || !app.future.length} aria-label="Rétablir" title="Rétablir (Ctrl+Y)" data-testid="redo"><IRedo /></button>
    </header>
  );
}

// ---------------------------------------------------------------------- toolbar --

function Toolbar() {
  const app = useApp();
  const mesh = app.result?.mesh;
  return (
    <nav class="toolbar" aria-label="Outils">
      <button onClick={() => set({ dialog: "shapes" })} data-testid="tool-shapes"><ICube size={24} /><span>Formes</span></button>
      <button onClick={() => set({ dialog: "planes" })} data-testid="tool-sketch"><ISketch size={24} /><span>Esquisse</span></button>
      <button class={app.measure ? "on" : ""} aria-pressed={!!app.measure} onClick={() => set({ measure: app.measure ? null : { mode: "distance", points: [] }, showHistory: false, selection: { faces: [], edges: [] }, tapAt: null })} data-testid="tool-measure" disabled={!mesh}><IRuler size={24} /><span>Mesurer</span></button>
      <button class={app.showHistory ? "on" : ""} aria-pressed={app.showHistory} onClick={() => set({ showHistory: !app.showHistory, measure: null })} data-testid="tool-history"><IList size={24} /><span>Historique</span></button>
    </nav>
  );
}

// ---------------------------------------------------------------------- history --

const KIND_ICON = { mesh: IUpload, pocket: IExtrude, thread: IHole, shell: ICube, pattern: IList, primitive: ICube, sketch: ISketch, extrude: IExtrude, revolve: IRevolve, hole: IHole, fillet: IFillet, chamfer: IChamfer, text: IText, texture: IGrid } as const;

function HistoryPanel() {
  const app = useApp();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const mesh = app.result?.mesh;
  return (
    <aside class="panel history" data-testid="history-panel" aria-label="Historique des opérations">
      <div class="panel-head">
        <h2>Historique</h2>
        <button class="icon-btn" onClick={() => set({ showHistory: false })} aria-label="Fermer" data-testid="history-close"><IClose /></button>
      </div>
      <div class="panel-body">
        {mesh && (
          <div class="facts" data-testid="part-info">
            <div><span>Dimensions</span><b data-testid="part-size">{mesh.bbox ? mesh.bbox.max.map((v, i) => fmt(v - mesh.bbox!.min[i], 2)).join(" × ") : "—"} mm</b></div>
            <div><span>Volume</span><b>{fmt(mesh.volume / 1000, 2)} cm³</b></div>
            <div><span>Densité (g/cm³)</span><input class="density-input" type="text" inputMode="decimal" placeholder="à saisir" defaultValue={app.doc.settings.density ? String(app.doc.settings.density).replace(".", ",") : ""} data-testid="density-input" aria-label="Densité du matériau en g/cm³"
              onBlur={(e) => { const t = (e.target as HTMLInputElement).value.trim().replace(",", "."); const v = t === "" ? undefined : Number(t); setDensity(v !== undefined && Number.isFinite(v) && v > 0 && v < 30 ? v : undefined); }} /></div>
            {app.doc.settings.density ? <div><span>Masse (pièce pleine)</span><b data-testid="part-mass">{fmt((mesh.volume / 1000) * app.doc.settings.density, 1)} g</b></div> : null}
            <div><span>Étanche</span><b class={mesh.watertight ? "ok" : "bad"} data-testid="part-watertight">{mesh.watertight ? "Oui" : "Non"}</b></div>
          </div>
        )}
        {!app.doc.features.length && <p class="hint">Aucune opération. Ajoutez une forme ou une esquisse.</p>}
        <ol class="feature-list" data-testid="feature-list">
          {app.doc.features.map((f, i) => {
            const st = app.result?.statuses[f.id];
            const Icon = KIND_ICON[f.kind];
            const used = f.kind === "sketch" && sketchIsUsed(f.id);
            const closed = f.kind === "sketch" && analyzeProfile(f.entities).loops.length > 0;
            return (
              <li key={f.id} class={`${st && !st.ok ? "bad" : ""}${f.suppressed ? " off" : ""}`} data-testid="feature-item" data-kind={f.kind} data-suppressed={f.suppressed ? "1" : "0"}>
                {renaming === f.id ? (
                  <input class="rename-input" type="text" autoFocus value={nameDraft} maxLength={60} data-testid="feature-rename-input" aria-label="Nom de l'opération"
                    onInput={(e) => setNameDraft((e.target as HTMLInputElement).value)}
                    onBlur={() => { renameFeature(f.id, nameDraft); setRenaming(null); }}
                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setRenaming(null); } }} />
                ) : (
                  <button class="feature-main" onClick={() => editFeature(f.id)} aria-label={`Modifier ${featureLabel(f)}`}>
                    <Icon size={20} />
                    <span>{featureLabel(f)}</span>
                    {st && !st.ok && <IWarn size={16} />}
                  </button>
                )}
                <button class="icon-btn" onClick={() => { setNameDraft(f.name ?? featureLabel(f)); setRenaming(f.id); }} aria-label={`Renommer ${featureLabel(f)}`} data-testid="feature-rename"><IEdit size={18} /></button>
                <button class="icon-btn" onClick={() => moveFeature(f.id, -1)} disabled={i === 0 || !!moveProblem(app.doc, f.id, i - 1)} aria-label="Monter" data-testid="feature-up"><IUp size={18} /></button>
                <button class="icon-btn" onClick={() => moveFeature(f.id, 1)} disabled={i === app.doc.features.length - 1 || !!moveProblem(app.doc, f.id, i + 1)} aria-label="Descendre" data-testid="feature-down"><IDown size={18} /></button>
                <button class="icon-btn" onClick={() => toggleSuppressed(f.id)} aria-pressed={!!f.suppressed} aria-label={f.suppressed ? `Réactiver ${featureLabel(f)}` : `Désactiver ${featureLabel(f)}`} data-testid="feature-toggle">{f.suppressed ? <IEyeOff size={18} /> : <IEye size={18} />}</button>
                {PATTERN_SOURCES.has(f.kind) && !(f.kind === "hole" && f.existing) && !f.suppressed && (
                  <span class="feature-actions" data-testid="pattern-actions">
                    <Btn onClick={() => startPattern(f.id, "linear")} testId="hist-pattern-linear">Répéter en ligne</Btn>
                    <Btn onClick={() => startPattern(f.id, "circular")} testId="hist-pattern-circular">Circulaire</Btn>
                    <Btn onClick={() => startPattern(f.id, "mirror")} testId="hist-pattern-mirror">Symétrie</Btn>
                  </span>
                )}
                {f.kind === "sketch" && !used && closed && !f.suppressed && (
                  <span class="feature-actions">
                    <Btn onClick={() => startExtrude(f.id)} testId="hist-extrude"><IExtrude size={16} />Extruder</Btn>
                    <Btn onClick={() => startRevolve(f.id)} testId="hist-revolve"><IRevolve size={16} />Révolution</Btn>
                  </span>
                )}
                <button class="icon-btn" onClick={() => deleteFeature(f.id)} aria-label={`Supprimer ${featureLabel(f)}`} data-testid="feature-delete"><ITrash size={18} /></button>
                {st && !st.ok && <div class="feature-err" role="alert">{st.message}</div>}
              </li>
            );
          })}
        </ol>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------- measure --

function MeasurePanel() {
  const app = useApp();
  const m = app.measure!;
  const mesh = app.result?.mesh;
  const f = (v: number) => fmt(v, 2);
  const hint = m.mode === "distance"
    ? ["Touchez le premier point sur la pièce.", "Touchez le second point.", "Distance mesurée. Touchez pour recommencer."][Math.min(m.points.length, 2)]
    : m.mode === "angle"
      ? ["Touchez le premier point.", "Touchez le sommet de l'angle.", "Touchez le troisième point.", "Angle mesuré. Touchez pour recommencer."][Math.min(m.points.length, 3)]
      : "Dimensions hors tout de la pièce.";
  return (
    <aside class="panel measure" data-testid="measure-panel" aria-label="Mesures">
      <div class="panel-head">
        <h2>Mesurer</h2>
        <button class="icon-btn" onClick={() => set({ measure: null })} aria-label="Fermer" data-testid="measure-close"><IClose /></button>
      </div>
      <div class="panel-body">
        <Segmented value={m.mode} onChange={(mode) => set({ measure: { mode, points: [] } })} testId="measure-mode"
          options={[{ value: "distance", label: "Distance" }, { value: "angle", label: "Angle" }, { value: "box", label: "Hors tout" }]} />
        <p class="hint" data-testid="measure-hint"><IEye size={14} /> {hint}</p>
        {m.mode === "box" && mesh?.bbox && (
          <div class="facts" data-testid="measure-box">
            {["X (largeur)", "Y (profondeur)", "Z (hauteur)"].map((l, i) => (
              <div key={l}><span>{l}</span><b>{f(mesh.bbox!.max[i] - mesh.bbox!.min[i])} mm</b></div>
            ))}
          </div>
        )}
        <p class="hint">Précision limitée à celle du maillage affiché (≈ 0,05 mm) ; les points s'accrochent aux sommets, milieux d'arêtes et surfaces.</p>
      </div>
    </aside>
  );
}

// ----------------------------------------------------------------------- toasts --

function UpdateBanner() {
  const app = useApp();
  if (!app.updateReady) return null;
  return (
    <div class="update-banner" role="status" data-testid="update-banner">
      <span>Nouvelle version disponible</span>
      <Btn primary onClick={() => void applyUpdate()} testId="update-now">Mettre à jour</Btn>
      <button class="icon-btn" onClick={() => set({ updateReady: false })} aria-label="Plus tard" data-testid="update-later"><IClose size={18} /></button>
    </div>
  );
}

function Toasts() {
  const app = useApp();
  return (
    <div class="toasts" aria-live="polite" data-testid="toasts">
      {app.toasts.map((t) => <div key={t.id} class={`toast ${t.kind}`} role="status">{t.text}</div>)}
    </div>
  );
}

// -------------------------------------------------------------------- shortcuts --

function useShortcuts() {
  useEffect(() => {
    const VIEW_KEYS: Record<string, ViewName> = { "1": "iso", "2": "top", "3": "bottom", "4": "front", "5": "back", "6": "left", "7": "right" };
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t?.tagName === "INPUT" || t?.tagName === "TEXTAREA";
      if (state.sketch || state.dialog) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void saveNow(); return; }
      if (typing || mod || e.altKey) return;
      if (e.key === "Escape") {
        if (state.edit) cancelEdit();
        else if (state.measure) set({ measure: null });
        else if (state.showHistory) set({ showHistory: false });
        else clearSelection();
      } else if (e.key === "Enter" && state.edit) { commitEdit(); }
      else if (e.key.toLowerCase() === "f") fitView();
      else if (e.key.toLowerCase() === "o") set({ ortho: !state.ortho });
      else if (VIEW_KEYS[e.key]) requestView(VIEW_KEYS[e.key]);
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
}
