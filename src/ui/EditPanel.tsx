// Feature editors: one panel per operation, with live preview, numeric entry and OK / Cancel.
import { useMemo, useRef, useState } from "preact/hooks";
import {
  cancelEdit, commitEdit, currentEditStatus, deleteFeature, listExternalHoles, oppositeFaceRef, openTuto, pairThreadWithExternalHole, pairThreadWithHole, type ExternalHole, state, updateFeature, useApp,
} from "../app";
import type {
  BoolMode, TextFeature, TextureFeature, ChamferFeature, PatternFeature, ShellFeature, ThreadFeature, ExtrudeFeature, Feature, FilletFeature, HoleFeature, MeshFeature, PocketFeature, PrimitiveFeature, RevolveFeature, Vec3,
} from "../model/types";
import { screwHoleDiameter } from "../model/profiles";
import { holeThreadInfo, tappedHoles } from "../model/pairing";
import { threadPrintAdvice, EXTERNAL_POSITIONS, INTERNAL_POSITIONS, THREAD_PROFILES, THREAD_SPECS, externalShift, internalShift, isoDeviation, specsForDiameter, typedClearance, threadSpec, type ThreadProfile } from "../model/threads";
import { MODE_LABEL, SHAPE_LABEL, featureLabel, planeFromFace } from "../model/doc";
import { Btn, ParamField, Segmented, Toggle } from "./components";
import { ICheck, IClose, IHelp, ITrash, IWarn } from "./icons";
import { TEXTURE_FAMILIES, TEXTURES, textureById, textureHeight } from "../model/texture";
import { DECO_WIDTH, isDeco } from "../model/deco";
import { TUTO_FOR_KIND } from "../tuto/pages";

export function EditPanel() {
  const app = useApp();
  const session = app.edit;
  if (!session) return null;
  const idx = app.doc.features.findIndex((f) => f.id === session.featureId);
  const f = app.doc.features[idx];
  if (!f) return null;
  const status = currentEditStatus();
  const hasSolidBefore = app.doc.features.slice(0, idx).some((x) => x.kind !== "sketch");
  const mesh = app.result?.mesh;
  const modeOptions = (allowIntersect = true) => (
    [
      { value: "union" as BoolMode, label: MODE_LABEL.union },
      { value: "cut" as BoolMode, label: MODE_LABEL.cut, disabled: !hasSolidBefore, title: hasSolidBefore ? "" : "Il faut d'abord un volume" },
      ...(allowIntersect ? [{ value: "intersect" as BoolMode, label: "Intersection", disabled: !hasSolidBefore }] : []),
    ]
  );
  const upd = (next: Feature, live = false) => updateFeature(next, live);

  return (
    <aside class="panel edit-panel" data-testid="edit-panel" aria-label={`Réglages : ${featureLabel(f)}`}>
      <div class="panel-head">
        <h2>{session.isNew ? "" : "Modifier : "}{titleOf(f)}</h2>
        <button class="icon-btn" onClick={() => openTuto(TUTO_FOR_KIND[f.kind === "primitive" ? f.shape : f.kind] ?? null)} aria-label="Aide sur cette fonction" title="Aide sur cette fonction" data-testid="edit-help"><IHelp /></button>
      </div>
      <div class="panel-body">
        {f.kind === "primitive" && <PrimitiveForm f={f} upd={upd} modeOptions={modeOptions} />}
        {f.kind === "pocket" && <PocketForm f={f} upd={upd} note={status?.note} />}
        {f.kind === "mesh" && <MeshForm f={f} upd={upd} modeOptions={modeOptions} />}
        {f.kind === "extrude" && <ExtrudeForm f={f} upd={upd} modeOptions={modeOptions} hasSolid={hasSolidBefore} />}
        {f.kind === "revolve" && <RevolveForm f={f} upd={upd} modeOptions={modeOptions} />}
        {f.kind === "hole" && <HoleForm f={f} upd={upd} />}
        {f.kind === "fillet" && <FilletForm f={f} upd={upd} minLen={minEdgeLen(f.edges, mesh)} />}
        {f.kind === "chamfer" && <ChamferForm f={f} upd={upd} minLen={minEdgeLen(f.edges, mesh)} />}
        {f.kind === "pattern" && <PatternForm f={f} upd={upd} />}
        {f.kind === "shell" && <ShellForm f={f} upd={upd} />}
        {f.kind === "thread" && <ThreadForm f={f} upd={upd} />}
        {f.kind === "texture" && <TextureForm f={f} upd={upd} note={status?.note} />}
        {f.kind === "text" && <TextForm f={f} upd={upd} note={status?.note} />}
      </div>
      {status && !status.ok && (
        <div class="alert error" role="alert" data-testid="edit-error"><IWarn size={18} />{status.message}</div>
      )}
      <div class="panel-foot">
        <Btn primary onClick={() => commitEdit()} testId="edit-ok" disabled={!!status && !status.ok}><ICheck size={18} />Valider</Btn>
        <Btn onClick={cancelEdit} testId="edit-cancel"><IClose size={18} />Annuler</Btn>
        {!session.isNew && <Btn danger onClick={() => { const id = f.id; cancelEdit(); deleteFeature(id); }} testId="edit-delete" aria-label="Supprimer"><ITrash size={18} /></Btn>}
      </div>
    </aside>
  );
}

function titleOf(f: Feature): string {
  switch (f.kind) {
    case "pocket": return "Extrusion intérieure";
    case "mesh": return "Pièce STL";
    case "primitive": return SHAPE_LABEL[f.shape];
    case "extrude": return "Extrusion";
    case "revolve": return "Révolution";
    case "hole": return f.existing ? "Tarauder un trou" : "Trou";
    case "fillet": return "Congé";
    case "chamfer": return "Chanfrein";
    case "shell": return "Coque";
    case "text": return "Texte";
    case "texture": return "État de surface";
    case "thread": return "Filet";
    case "pattern": return f.type === "mirror" ? "Symétrie" : "Répétition";
    default: return "Esquisse";
  }
}

function minEdgeLen(refs: { len: number }[], _mesh: unknown): number {
  return refs.length ? Math.min(...refs.map((r) => r.len)) : 10;
}

type Upd = (f: Feature, live?: boolean) => void;
type ModeOpts = (allowIntersect?: boolean) => { value: BoolMode; label: string; disabled?: boolean; title?: string }[];

// ------------------------------------------------------------------ inside extrusion --

function PocketForm({ f, upd, note }: { f: PocketFeature; upd: Upd; note?: string }) {
  return (
    <>
      <ParamField label="Épaisseur des parois" value={f.t} min={0.4} max={10} step={0.2} unit="mm" testId="pocket-t" bind={{ id: f.id, key: "pocket.t" }}
        onLive={(t) => upd({ ...f, t }, true)} onCommit={(t) => upd({ ...f, t })} />
      <Segmented label="Fond" value={f.through ? "through" : "floor"} options={[{ value: "floor", label: "Avec fond" }, { value: "through", label: "Traversant" }]}
        onChange={(v) => upd({ ...f, through: v === "through" })} testId="pocket-bottom-mode" />
      {!f.through && (
        <ParamField label="Épaisseur du fond" value={f.bottom} min={0.4} max={20} step={0.2} unit="mm" testId="pocket-bottom" bind={{ id: f.id, key: "pocket.bottom" }}
          onLive={(bottom) => upd({ ...f, bottom }, true)} onCommit={(bottom) => upd({ ...f, bottom })} />
      )}
      <div class="hint" data-testid="pocket-note">Le contour de la face est rentré de l'épaisseur choisie, puis enlevé tout droit dans la pièce. « Traversant » donne un emporte-pièce ou un contour ajouré.</div>
      {note && <div class="hint print-warn">{note}</div>}
    </>
  );
}

// ------------------------------------------------------------------ imported STL --

function MeshForm({ f, upd, modeOptions }: { f: MeshFeature; upd: Upd; modeOptions: ModeOpts }) {
  const scale = (v: number, live: boolean) => upd({ ...f, scale: v }, live);
  return (
    <>
      <Segmented label="Opération" value={f.mode} options={modeOptions()} onChange={(mode) => upd({ ...f, mode })} testId="mode" />
      <div class="hint" data-testid="mesh-note">Fichier « {f.file} ». Ses faces plates se dessinent et se percent comme les autres. Les parties courbes restent à facettes.</div>
      <ParamField label="Échelle" value={f.scale} min={0.01} max={Math.max(10, f.scale)} step={0.01} unit="×" testId="mesh-scale" bind={{ id: f.id, key: "mesh.scale" }}
        onLive={(v) => scale(v, true)} onCommit={(v) => scale(v, false)} />
      <div class="chip-group">
        <span class="chip-label">Unité du fichier</span>
        {([["mm", 1], ["pouces", 25.4], ["cm", 10], ["mètres", 1000]] as const).map(([label, k]) => (
          <button key={label} type="button" class={`chip${f.scale === k ? " on" : ""}`} data-testid={`mesh-unit-${k}`} onClick={() => upd({ ...f, scale: k })}>{label}</button>
        ))}
      </div>
      {(["X", "Y", "Z"] as const).map((n, i) => (
        <div class="chip-group" key={n}>
          <span class="chip-label">Tourner autour de {n} ({f.rot[i]}°)</span>
          <button type="button" class="chip" data-testid={`mesh-rot-${n}`} onClick={() => upd({ ...f, rot: setAt(f.rot, i, (f.rot[i] + 90) % 360) })}>+ 90°</button>
        </div>
      ))}
      <details class="more" open={false}>
        <summary>Position (centre du dessous)</summary>
        {(["X", "Y", "Z"] as const).map((n, i) => (
          <ParamField key={n} label={n} value={f.pos[i]} min={-1000} max={150} step={1} unit="mm" testId={`pos-${n}`}
            onLive={(v) => upd({ ...f, pos: setAt(f.pos, i, v) }, true)} onCommit={(v) => upd({ ...f, pos: setAt(f.pos, i, v) })} />
        ))}
      </details>
    </>
  );
}

// ------------------------------------------------------------------ primitives --

function PrimitiveForm({ f, upd, modeOptions }: { f: PrimitiveFeature; upd: Upd; modeOptions: ModeOpts }) {
  const setP = (patch: Partial<PrimitiveFeature["p"]>, live: boolean) => upd({ ...f, p: { ...f.p, ...patch } }, live);
  const dim = (key: keyof PrimitiveFeature["p"], label: string, max: number, opts: { scale?: number; min?: number } = {}) => {
    const k = opts.scale ?? 1;
    return (
      <ParamField
        label={label} value={(f.p[key] ?? 0) * k} min={opts.min ?? 0.1} max={max} step={0.5} unit="mm" testId={`p-${key}`} bind={{ id: f.id, key: `p.${key}` }}
        onLive={(v) => setP({ [key]: v / k }, true)}
        onCommit={(v) => setP({ [key]: v / k }, false)}
      />
    );
  };
  return (
    <>
      <Segmented label="Opération" value={f.mode} options={modeOptions()} onChange={(mode) => upd({ ...f, mode })} testId="mode" />
      {f.shape === "box" && <>{dim("w", "Largeur (X)", 100)}{dim("d", "Profondeur (Y)", 100)}{dim("h", "Hauteur (Z)", 100)}</>}
      {f.shape === "cylinder" && <>{dim("r", "Diamètre", 80, { scale: 2 })}{dim("h", "Hauteur", 100)}</>}
      {f.shape === "sphere" && dim("r", "Diamètre", 80, { scale: 2 })}
      {f.shape === "prism" && <>{dim("r", "Diamètre circonscrit", 80, { scale: 2 })}{dim("h", "Hauteur", 100)}
        <ParamField label="Nombre de côtés" value={f.p.n ?? 6} min={3} max={64} step={1} unit="" testId="p-n" onLive={(v) => setP({ n: Math.round(v) }, true)} onCommit={(v) => setP({ n: Math.round(v) }, false)} /></>}
      {f.shape === "trapezoid" && <>{dim("w", "Largeur du bas", 100)}{dim("w2", "Largeur du haut", 100)}{dim("d", "Longueur (Y)", 150)}{dim("h", "Hauteur", 100)}</>}
      {f.shape === "screw" && <>{dim("r", "Diamètre nominal", 30, { scale: 2 })}{dim("pitch", "Pas", 5, { min: 0.1 })}{dim("h", "Longueur", 100)}
        <div class="hint" data-testid="screw-rod-note">Filet ISO 60° taillé en hélice (pas gros ISO : voir les puces du trou). Calcul de quelques secondes.</div>
        <PrintHint profile="iso" pitch={f.p.pitch} />
        <FitBox fit={f.fit} pitch={f.p.pitch ?? 1} D={(f.p.r ?? 2.5) * 2} onChange={(fit) => upd({ ...f, fit })} testId="screw-fit" /></>}
      {f.shape === "cone" && <>{dim("r", "Diamètre de la base", 80, { scale: 2, min: 0 })}{dim("r2", "Diamètre du haut (0 = pointe)", 80, { scale: 2, min: 0 })}{dim("h", "Hauteur", 100)}</>}
      {isDeco(f.shape) && <>
        {dim("d", f.shape === "star" ? "Diamètre" : "Taille (hauteur)", 150, { min: 5 })}
        {dim("h", "Épaisseur", 30)}
        {f.shape === "star" && <ParamField label="Nombre de branches" value={f.p.n ?? 5} min={3} max={24} step={1} unit="" testId="p-n" onLive={(v) => setP({ n: Math.round(v) }, true)} onCommit={(v) => setP({ n: Math.round(v) }, false)} />}
        {DECO_WIDTH[f.shape] && dim("w", DECO_WIDTH[f.shape]!.label, 40, { min: 0.5 })}
      </>}
      {(f.shape === "cylinder" || f.shape === "cone" || f.shape === "prism" || f.shape === "screw") && (
        <Segmented label="Direction de l'axe" value={f.axis} options={[{ value: "z", label: "Z (haut)" }, { value: "x", label: "X" }, { value: "y", label: "Y" }]} onChange={(axis) => upd({ ...f, axis })} testId="axis" />
      )}
      <details class="more" open={false}>
        <summary>Position ({f.shape === "sphere" ? "centre" : "centre de la base"})</summary>
        {(["X", "Y", "Z"] as const).map((n, i) => (
          <ParamField key={n} label={n} value={f.pos[i]} min={-1000} max={150} step={1} unit="mm" testId={`pos-${n}`}
            onLive={(v) => upd({ ...f, pos: setAt(f.pos, i, v) }, true)} onCommit={(v) => upd({ ...f, pos: setAt(f.pos, i, v) })} />
        ))}
      </details>
    </>
  );
}

const setAt = (v: Vec3, i: number, x: number): Vec3 => { const c = [...v] as Vec3; c[i] = x; return c; };

// ------------------------------------------------------------ extrude / revolve --

function ExtrudeForm({ f, upd, modeOptions, hasSolid }: { f: ExtrudeFeature; upd: Upd; modeOptions: ModeOpts; hasSolid: boolean }) {
  return (
    <>
      <Segmented label="Opération" value={f.mode} options={modeOptions(false)} onChange={(mode) => upd({ ...f, mode })} testId="mode" />
      {!(f.mode === "cut" && f.through) && (
        <ParamField label="Longueur" value={f.dist} min={0.1} max={100} step={0.5} unit="mm" testId="p-dist" bind={{ id: f.id, key: "dist" }}
          onLive={(v) => upd({ ...f, dist: v }, true)} onCommit={(v) => upd({ ...f, dist: v })} />
      )}
      {f.mode === "cut" && <Toggle label="Traverser toute la pièce" on={f.through} onChange={(through) => upd({ ...f, through })} testId="through" />}
      <Toggle label="Symétrique (de part et d'autre)" on={f.symmetric} onChange={(symmetric) => upd({ ...f, symmetric })} testId="symmetric" />
      <Toggle label="Inverser le sens" on={f.flip} onChange={(flip) => upd({ ...f, flip })} testId="flip" />
      {!hasSolid && f.mode === "union" && <div class="hint">Première forme du projet.</div>}
    </>
  );
}

function RevolveForm({ f, upd, modeOptions }: { f: RevolveFeature; upd: Upd; modeOptions: ModeOpts }) {
  return (
    <>
      <Segmented label="Opération" value={f.mode} options={modeOptions(false)} onChange={(mode) => upd({ ...f, mode })} testId="mode" />
      <ParamField label="Angle" value={f.angle} min={1} max={360} step={1} unit="°" testId="p-angle" bind={{ id: f.id, key: "angle" }}
        onLive={(v) => upd({ ...f, angle: Math.min(360, v) }, true)} onCommit={(v) => upd({ ...f, angle: Math.min(360, v) })} />
      <Segmented label="Axe de rotation (de l'esquisse)" value={f.axis} options={[{ value: "y", label: "Axe vertical" }, { value: "x", label: "Axe horizontal" }]} onChange={(axis) => upd({ ...f, axis })} testId="rev-axis" />
      <div class="hint">Le profil doit rester d'un seul côté de l'axe.</div>
    </>
  );
}

// ----------------------------------------------------------------------- hole --

/** Thread cut in a bore that already exists: diameter and depth are the bore's own, only the thread is set here. */
function BoreTapForm({ f, upd }: { f: HoleFeature; upd: Upd }) {
  const t = f.thread ?? { size: "custom", kind: "tap" as const, helical: true, pitch: 1, profile: "iso" as const };
  const info = holeThreadInfo(f);
  return (
    <>
      <PrintHint profile={f.thread?.profile} pitch={f.thread?.pitch} />
      <div class="hint" data-testid="bore-note">Trou existant de Ø{String(f.dia).replace(".", ",")} mm, {f.depth === null ? "traversant" : `profond de ${String(f.depth).replace(".", ",")} mm`}. Rien n'est percé : seul le filet est taillé vers l'extérieur, jusqu'à Ø{String(Math.round((f.dia + (t.pitch ?? 1)) * 1000) / 1000).replace(".", ",")} mm (le diamètre qu'aura la tige). Le calcul prend plusieurs secondes ; un trou traversant est fileté sur toute l'épaisseur de la pièce.</div>
      <Segmented label="Profil du filet" value={t.profile ?? "iso"} options={(Object.keys(THREAD_PROFILES) as ThreadProfile[]).map((v) => ({ value: v, label: THREAD_PROFILES[v].label }))}
        onChange={(profile) => upd({ ...f, thread: { ...t, profile } })} testId="hole-profile" />
      <ParamField label="Pas du filet" value={t.pitch ?? 1} min={0.2} max={12} step={0.05} unit="mm" testId="p-hpitch" bind={{ id: f.id, key: "h.pitch" }}
        onLive={(pitch) => upd({ ...f, thread: { ...t, pitch } }, true)} onCommit={(pitch) => upd({ ...f, thread: { ...t, pitch } })} />
      <Segmented label="Jeu du filet (ISO 965, position)" value={t.fitPos ?? "H"} options={INTERNAL_POSITIONS.map((v) => ({ value: v, label: v === "H" ? "H (aucun)" : v }))}
        onChange={(fitPos) => upd({ ...f, thread: { ...t, fitPos } })} testId="hole-fit-pos" />
      <div class="hint" data-testid="hole-fit-note">Filet intérieur : ISO 965 position {t.fitPos ?? "H"} ({mm3(isoDeviation(t.fitPos, info?.pitch ?? 1))} mm sur le diamètre, groove décalé de {mm3(internalShift(t.fitPos, info?.pitch ?? 1))} mm). Le jeu de la tige se règle sur la tige.</div>
    </>
  );
}

function HoleForm({ f, upd }: { f: HoleFeature; upd: Upd }) {
  return f.existing ? <BoreTapForm f={f} upd={upd} /> : <PlainHoleForm f={f} upd={upd} />;
}

function PlainHoleForm({ f, upd }: { f: HoleFeature; upd: Upd }) {
  // offsets are relative to the point where the hole was first placed
  const origin = useRef<Vec3>(f.point);
  const frame = useMemo(() => planeFromFace(f.point, f.normal), [f.normal, f.point]);
  const off = useRef({ du: 0, dv: 0 });
  const place = (du: number, dv: number, live: boolean) => {
    off.current = { du, dv };
    const x = frame.xDir;
    const n = frame.normal;
    const y: Vec3 = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    const o = origin.current;
    const r = (a: number) => Math.round(a * 1e4) / 1e4;
    upd({ ...f, point: [r(o[0] + x[0] * du + y[0] * dv), r(o[1] + x[1] * du + y[1] * dv), r(o[2] + x[2] * du + y[2] * dv)] }, live);
  };
  return (
    <>
      <Segmented label="Type" value={f.type} options={[{ value: "simple", label: "Simple" }, { value: "cbore", label: "Lamé" }, { value: "csink", label: "Fraisé" }]} onChange={(type) => upd({ ...f, type })} testId="hole-type" />
      <ParamField label="Diamètre" value={f.dia} min={0.5} max={30} step={0.1} unit="mm" testId="p-dia" bind={{ id: f.id, key: "dia" }}
        onLive={(x) => upd({ ...f, dia: x, thread: keepCustom(f) }, true)} onCommit={(x) => upd({ ...f, dia: x, thread: keepCustom(f) })} />
      <div class="seg-label">Vis (métrique, pas photo, trapézoïdal)</div>
      <div class="chips" aria-label="Vis normalisées" data-testid="screw-chips">
        {(["pass", "tap"] as const).map((kind) => (
          <div class="chip-group" key={kind}>
            <span class="chip-label">{kind === "pass" ? "Passage" : "Taraudage"}</span>
            {THREAD_SPECS.map((s) => (
              <button key={s.id} type="button" class={`chip${f.thread?.size === s.id && f.thread.kind === kind ? " on" : ""}`} data-testid={`screw-${kind}-${s.id}`}
                onClick={() => { const d = screwHoleDiameter(s.id, kind, state.settings.clearances[state.doc.settings.filamentId]?.[kind] ?? 0); if (d) upd({ ...f, dia: d, thread: { size: s.id, kind, fitPos: state.settings.threadFit?.int ?? "H" } }); }}>{s.label}</button>
            ))}
          </div>
        ))}
      </div>
      {f.thread && f.thread.size !== "custom" && f.thread.kind === "tap" && f.thread.helical && (() => { const i = holeThreadInfo(f); return i ? <PrintHint profile={i.profile} pitch={i.pitch} /> : null; })()}
      {f.thread && f.thread.size !== "custom" && <div class="hint" data-testid="screw-note">{f.thread.kind === "tap" ? `Taraudage ${f.thread.size} : trou de ${String(f.dia).replace(".", ",")} mm (diamètre nominal − pas${(state.settings.clearances[state.doc.settings.filamentId]?.tap ?? 0) ? " + votre jeu" : ""}).` : `Passage ${f.thread.size} : trou de ${String(f.dia).replace(".", ",")} mm${(state.settings.clearances[state.doc.settings.filamentId]?.pass ?? 0) ? " (jeu inclus)" : " (sans jeu : réglez-le dans Filament et imprimante)"}.`}</div>}
      <div class="chips" aria-label="Diamètres courants">
        {[3, 3.4, 4, 5, 6, 8, 10].map((d) => <button key={d} type="button" class={`chip${f.dia === d ? " on" : ""}`} onClick={() => upd({ ...f, dia: d, thread: undefined })}>Ø{String(d).replace(".", ",")}</button>)}
      </div>
      {f.thread?.size === "custom" ? (
        <>
          <Segmented label="Profil du filet" value={f.thread.profile ?? "iso"} options={(Object.keys(THREAD_PROFILES) as ThreadProfile[]).map((v) => ({ value: v, label: THREAD_PROFILES[v].label }))}
            onChange={(profile) => upd({ ...f, thread: { ...f.thread!, profile } })} testId="hole-profile" />
          <ParamField label="Pas du filet" value={f.thread.pitch ?? 1} min={0.2} max={12} step={0.05} unit="mm" testId="p-hpitch" bind={{ id: f.id, key: "h.pitch" }}
            onLive={(pitch) => upd({ ...f, thread: { ...f.thread!, pitch } }, true)} onCommit={(pitch) => upd({ ...f, thread: { ...f.thread!, pitch } })} />
          <PrintHint profile={f.thread.profile} pitch={f.thread.pitch} />
          <div class="hint" data-testid="custom-tap-note">Le trou de Ø{String(f.dia).replace(".", ",")} mm est le diamètre intérieur ; le filet est taillé vers l'extérieur jusqu'à Ø{String(Math.round((f.dia + (f.thread.pitch ?? 1)) * 1000) / 1000).replace(".", ",")} mm (le diamètre qu'aura la tige). Le calcul prend plusieurs secondes ; un trou traversant est fileté sur toute l'épaisseur de la pièce. Sur la tige, choisissez « Adapter à un trou » pour qu'elle prenne ce diamètre et ce pas.</div>
          <Btn onClick={() => upd({ ...f, thread: undefined })} testId="hole-custom-off">Retirer le taraudage</Btn>
        </>
      ) : !f.thread && (
        <Btn onClick={() => upd({ ...f, thread: { size: "custom", kind: "tap", helical: true, pitch: 1, profile: "iso", fitPos: state.settings.threadFit?.int ?? "H" } })} testId="hole-custom-tap">Tarauder ce trou (le filet s'adapte au diamètre)</Btn>
      )}
      {f.thread?.kind === "tap" && (f.thread.helical || f.thread.size === "custom") && (
        <>
          <Segmented label="Jeu du filet (ISO 965, position)" value={f.thread.fitPos ?? "H"} options={INTERNAL_POSITIONS.map((v) => ({ value: v, label: v === "H" ? "H (aucun)" : v }))}
            onChange={(fitPos) => upd({ ...f, thread: { ...f.thread!, fitPos } })} testId="hole-fit-pos" />
          <div class="hint" data-testid="hole-fit-note">Filet intérieur : ISO 965 position {f.thread.fitPos ?? "H"} ({mm3(isoDeviation(f.thread.fitPos, holeThreadInfo(f)?.pitch ?? 1))} mm sur le diamètre, groove décalé de {mm3(internalShift(f.thread.fitPos, holeThreadInfo(f)?.pitch ?? 1))} mm). Le jeu de la tige se règle sur la tige.</div>
        </>
      )}
      {f.thread?.kind === "tap" && f.thread.size !== "custom" && (
        <>
          <Toggle label="Filet hélicoïdal réel" on={!!f.thread.helical} onChange={(on) => upd({ ...f, thread: { ...f.thread!, helical: on } })} testId="helical" />
          {f.thread.helical && <div class="hint" data-testid="helical-note">Filet {THREAD_PROFILES[threadSpec(f.thread.size)?.profile ?? "iso"].label} taillé en hélice : le calcul prend quelques secondes (davantage sur téléphone, et davantage encore sur un trou traversant épais). Ajoutez-le en dernier.</div>}
        </>
      )}
      <Toggle label="Trou traversant" on={f.depth === null} onChange={(t) => upd({ ...f, depth: t ? null : 10 })} testId="through" />
      {f.depth !== null && (
        <ParamField label="Profondeur" value={f.depth} min={0.1} max={60} step={0.5} unit="mm" testId="p-depth" bind={{ id: f.id, key: "depth" }}
          onLive={(x) => upd({ ...f, depth: x }, true)} onCommit={(x) => upd({ ...f, depth: x })} />
      )}
      {f.type === "cbore" && (
        <>
          <ParamField label="Diamètre du lamage" value={f.cbDia} min={f.dia + 0.2} max={40} step={0.1} unit="mm" testId="p-cbdia" bind={{ id: f.id, key: "cbDia" }}
            onLive={(x) => upd({ ...f, cbDia: x }, true)} onCommit={(x) => upd({ ...f, cbDia: x })} />
          <ParamField label="Profondeur du lamage" value={f.cbDepth} min={0.1} max={30} step={0.1} unit="mm" testId="p-cbdepth" bind={{ id: f.id, key: "cbDepth" }}
            onLive={(x) => upd({ ...f, cbDepth: x }, true)} onCommit={(x) => upd({ ...f, cbDepth: x })} />
        </>
      )}
      {f.type === "csink" && (
        <ParamField label="Diamètre de la fraisure (90°)" value={f.cbDia} min={f.dia + 0.2} max={40} step={0.1} unit="mm" testId="p-csdia" bind={{ id: f.id, key: "cbDia" }}
          onLive={(x) => upd({ ...f, cbDia: x }, true)} onCommit={(x) => upd({ ...f, cbDia: x })} />
      )}
      <details class="more">
        <summary>Décaler le trou sur la face</summary>
        <ParamField label="Horizontalement" value={off.current.du} min={-500} max={50} step={0.5} unit="mm" testId="off-u"
          onLive={(x) => place(x, off.current.dv, true)} onCommit={(x) => place(x, off.current.dv, false)} />
        <ParamField label="Verticalement" value={off.current.dv} min={-500} max={50} step={0.5} unit="mm" testId="off-v"
          onLive={(x) => place(off.current.du, x, true)} onCommit={(x) => place(off.current.du, x, false)} />
      </details>
    </>
  );
}

// ------------------------------------------------------------ fillet / chamfer --

function FilletForm({ f, upd, minLen }: { f: FilletFeature; upd: Upd; minLen: number }) {
  return (
    <>
      <div class="hint">{f.edges.length} arête{f.edges.length > 1 ? "s" : ""} arrondie{f.edges.length > 1 ? "s" : ""}.</div>
      <ParamField label="Rayon" value={f.r} min={0.1} max={Math.max(5, Math.min(30, minLen / 2))} step={0.1} unit="mm" testId="p-r" bind={{ id: f.id, key: "r" }}
        onLive={(r) => upd({ ...f, r }, true)} onCommit={(r) => upd({ ...f, r })} />
    </>
  );
}

function ChamferForm({ f, upd, minLen }: { f: ChamferFeature; upd: Upd; minLen: number }) {
  const max = Math.max(5, Math.min(30, minLen / 2));
  const two = f.d2 !== undefined;
  const angle = (Math.atan2(f.d2 ?? f.d, f.d) * 180) / Math.PI;
  return (
    <>
      <div class="hint">{f.edges.length} arête{f.edges.length > 1 ? "s" : ""} chanfreinée{f.edges.length > 1 ? "s" : ""}.</div>
      <Toggle label="Deux longueurs différentes" on={two} onChange={(on) => upd(on ? { ...f, d2: f.d } : { ...f, d2: undefined, swap: undefined, bind: f.bind ? Object.fromEntries(Object.entries(f.bind).filter(([k]) => k !== "d2")) : undefined })} testId="chamfer-two" />
      <ParamField label={two ? "Longueur 1 (face A)" : "Distance"} value={f.d} min={0.1} max={max} step={0.1} unit="mm" testId="p-d" bind={{ id: f.id, key: "d" }}
        onLive={(d) => upd({ ...f, d }, true)} onCommit={(d) => upd({ ...f, d })} />
      {two && (
        <>
          <ParamField label="Longueur 2 (face B)" value={f.d2!} min={0.1} max={max} step={0.1} unit="mm" testId="p-d2" bind={{ id: f.id, key: "d2" }}
            onLive={(d2) => upd({ ...f, d2 }, true)} onCommit={(d2) => upd({ ...f, d2 })} />
          <div class="hint" data-testid="chamfer-angle">Angle du chanfrein : {String(Math.round(angle * 10) / 10).replace(".", ",")}° par rapport à la face A (il découle des deux longueurs : 45° si elles sont égales).</div>
          <Toggle label="Inverser les faces A et B" on={!!f.swap} onChange={(swap) => upd({ ...f, swap })} testId="chamfer-swap" />
          <div class="hint">Face A : la face voisine la plus tournée vers le haut (sinon vers +X, puis +Y).</div>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------- pattern --

const AXES: { value: "x" | "y" | "z"; label: string }[] = [{ value: "x", label: "X" }, { value: "y", label: "Y" }, { value: "z", label: "Z" }];
const axisVec = (a: "x" | "y" | "z"): Vec3 => (a === "x" ? [1, 0, 0] : a === "y" ? [0, 1, 0] : [0, 0, 1]);
const axisOf = (v: Vec3): "x" | "y" | "z" => (Math.abs(v[0]) > 0.5 ? "x" : Math.abs(v[1]) > 0.5 ? "y" : "z");

function PatternForm({ f, upd }: { f: PatternFeature; upd: Upd }) {
  const src = state.doc.features.find((x) => x.id === f.source);
  return (
    <>
      <div class="hint">Répète : <b>{src ? featureLabel(src) : "(opération supprimée)"}</b></div>
      <Segmented label="Type" value={f.type} options={[{ value: "linear", label: "En ligne" }, { value: "circular", label: "Circulaire" }, { value: "mirror", label: "Symétrie" }]} onChange={(type) => upd({ ...f, type })} testId="pattern-type" />
      {f.type !== "mirror" && (
        <ParamField label="Nombre d'exemplaires (l'original compte)" value={f.count} min={2} max={24} step={1} testId="pat-count"
          onLive={(v) => upd({ ...f, count: Math.round(v) }, true)} onCommit={(v) => upd({ ...f, count: Math.round(v) })} />
      )}
      {f.type === "linear" && (["X", "Y", "Z"] as const).map((n, i) => (
        <ParamField key={n} label={`Écart ${n}`} value={f.step[i]} min={-1000} max={100} step={1} unit="mm" testId={`pat-step-${n}`}
          onLive={(v) => upd({ ...f, step: setAt(f.step, i, v) }, true)} onCommit={(v) => upd({ ...f, step: setAt(f.step, i, v) })} />
      ))}
      {f.type === "circular" && (
        <>
          <Segmented label="Axe de rotation" value={axisOf(f.axis)} options={AXES} onChange={(a) => upd({ ...f, axis: axisVec(a) })} testId="pat-axis" />
          <ParamField label="Angle total (360° = tour complet)" value={f.angle} min={1} max={360} step={1} unit="°" testId="pat-angle"
            onLive={(v) => upd({ ...f, angle: v }, true)} onCommit={(v) => upd({ ...f, angle: v })} />
          <details class="more">
            <summary>Centre de rotation</summary>
            {(["X", "Y", "Z"] as const).map((n, i) => (
              <ParamField key={n} label={n} value={f.center[i]} min={-1000} max={150} step={1} unit="mm" testId={`pat-center-${n}`}
                onLive={(v) => upd({ ...f, center: setAt(f.center, i, v) }, true)} onCommit={(v) => upd({ ...f, center: setAt(f.center, i, v) })} />
            ))}
          </details>
        </>
      )}
      {f.type === "mirror" && (
        <>
          <Segmented label="Plan de symétrie perpendiculaire à" value={f.mirrorAxis} options={AXES} onChange={(mirrorAxis) => upd({ ...f, mirrorAxis })} testId="pat-mirror-axis" />
          <ParamField label="Position du plan" value={f.offset} min={-1000} max={100} step={1} unit="mm" testId="pat-offset"
            onLive={(v) => upd({ ...f, offset: v }, true)} onCommit={(v) => upd({ ...f, offset: v })} />
        </>
      )}
    </>
  );
}

// ----------------------------------------------------------------------- shell --

const mm3 = (x: number) => String(Math.round(x * 1000) / 1000).replace(".", ",");

/** ISO 965 clearance of an external thread: tolerance position plus the extra clearance typed by the user. */
function FitBox({ fit, pitch, D, onChange, testId }: { fit: { pos: string; extra: number; pct?: number } | undefined; pitch: number; D: number; onChange: (f: { pos: string; extra: number; pct?: number }) => void; testId: string }) {
  const pos = fit?.pos ?? "h", extra = fit?.extra ?? 0, pct = fit?.pct ?? 0;
  const typed = typedClearance({ extra, pct }, D);
  const total = isoDeviation(pos, pitch) + typed;
  return (
    <>
      <Segmented label="Jeu du filet (ISO 965, position)" value={pos} options={EXTERNAL_POSITIONS.map((v) => ({ value: v, label: v === "h" ? "h (aucun)" : v }))} onChange={(p) => onChange({ pos: p, extra, pct })} testId={`${testId}-pos`} />
      <ParamField label="Jeu en plus (sur le diamètre)" value={extra} min={0} max={1} step={0.05} unit="mm" testId={`${testId}-extra`}
        onLive={(e) => onChange({ pos, extra: e, pct })} onCommit={(e) => onChange({ pos, extra: e, pct })} />
      <ParamField label="Jeu en plus (% du diamètre)" value={pct} min={0} max={5} step={0.1} unit="%" testId={`${testId}-pct`}
        onLive={(v) => onChange({ pos, extra, pct: v })} onCommit={(v) => onChange({ pos, extra, pct: v })} />
      <div class="hint" data-testid={`${testId}-note`}>Jeu sur le diamètre : {mm3(total)} mm = ISO 965 position {pos} au pas {String(pitch).replace(".", ",")} ({mm3(isoDeviation(pos, pitch))} mm) + votre jeu ({mm3(typed)} mm : {mm3(extra)} mm + {String(pct).replace(".", ",")} % de Ø{mm3(D)}). Le filet est décalé de {mm3(externalShift({ pos, extra, pct }, pitch, D))} mm vers l'axe sur chaque côté.</div>
    </>
  );
}

const keepCustom = (f: HoleFeature) => (f.thread?.size === "custom" ? f.thread : undefined);

function ThreadForm({ f, upd }: { f: ThreadFeature; upd: Upd }) {
  const D = f.r * 2;
  const sizes = specsForDiameter(D);
  const holes = tappedHoles(state.doc.features);
  const [ext, setExt] = useState<ExternalHole[] | null>(null);
  const profile: ThreadProfile = f.profile ?? "iso";
  const maxLen = Math.max(1, f.rodLen - f.offset);
  const flip = () => {
    const d: Vec3 = [-f.dir[0], -f.dir[1], -f.dir[2]];
    const point: Vec3 = [f.point[0] + f.dir[0] * f.rodLen, f.point[1] + f.dir[1] * f.rodLen, f.point[2] + f.dir[2] * f.rodLen];
    upd({ ...f, point, dir: d, offset: 0 });
  };
  return (
    <>
      <div class="hint" data-testid="thread-note">Filet {THREAD_PROFILES[profile].label} taillé en hélice sur une tige de Ø{String(Math.round(D * 100) / 100).replace(".", ",")} mm{sizes.length ? ` (tailles normalisées à ce diamètre : ${sizes.map((s) => `${s.label} pas ${String(s.pitch).replace(".", ",")} mm`).join(", ")})` : " : ce diamètre n'est pas une taille normalisée connue, réglez le pas vous-même"}. Le calcul prend de 3 à 10 secondes (jusqu'à 30 s avec beaucoup de tours) ; les petits diamètres et les pas fins sont les moins fiables : raccourcissez la longueur filetée si le calcul échoue.</div>
      <div class="seg-label">Adapter à un trou taraudé</div>
      {holes.length === 0 ? <div class="hint" data-testid="pair-none">Aucun trou taraudé dans le projet. Créez un trou, puis « Taraudage » (ou « Tarauder ce trou »), pour que la tige s'y adapte.</div> : (
        <div class="chips" aria-label="Trous taraudés" data-testid="pair-holes">
          {holes.map((h) => (
            <button key={h.id} type="button" class={`chip${f.pair === h.id ? " on" : ""}`} data-testid={`pair-${h.id}`} onClick={() => pairThreadWithHole(f.id, h.id)}>{holeThreadInfo(h)!.label} · {featureLabel(h)}</button>
          ))}
        </div>
      )}
      {ext === null ? (
        <Btn onClick={() => void listExternalHoles().then(setExt)} testId="pair-other-projects">Trous taraudés des autres projets…</Btn>
      ) : ext.length === 0 ? (
        <div class="hint" data-testid="pair-ext-none">Aucun trou taraudé dans les autres projets enregistrés.</div>
      ) : (
        <div class="chips" aria-label="Trous taraudés des autres projets" data-testid="pair-ext-holes">
          {ext.map((x) => (
            <button key={x.project + x.hole.id} type="button" class={`chip${f.pairFrom?.project === x.project && f.pairFrom.hole === x.hole.id ? " on" : ""}`} data-testid={`pair-ext-${x.hole.id}`}
              onClick={() => void pairThreadWithExternalHole(f.id, x.project, x.hole.id)}>{x.projectName} : {x.label}</button>
          ))}
        </div>
      )}
      {f.pairFrom && <div class="hint" data-testid="pair-ext-note">Adapté au trou « {f.pairFrom.label} » du projet « {f.pairFrom.name} » : pas, profil et diamètre de la tige (Ø{String(Math.round(D * 1000) / 1000).replace(".", ",")} mm). C'est une copie : si le trou change dans l'autre projet, touchez-le de nouveau pour réadapter.</div>}
      {f.pair && !f.pairFrom && holes.some((h) => h.id === f.pair) && <div class="hint" data-testid="pair-note">Adapté au trou choisi : pas, profil et diamètre de la tige (Ø{String(Math.round(D * 1000) / 1000).replace(".", ",")} mm). Modifiez le trou puis touchez-le de nouveau pour réadapter.</div>}
      <Segmented label="Profil" value={profile} options={(Object.keys(THREAD_PROFILES) as ThreadProfile[]).map((v) => ({ value: v, label: THREAD_PROFILES[v].label }))} onChange={(p) => upd({ ...f, profile: p })} testId="thread-profile" />
      <PrintHint profile={profile} pitch={f.pitch} />
      {sizes.length > 0 && (
        <div class="chips" aria-label="Tailles normalisées" data-testid="thread-specs">
          {sizes.map((s) => (
            <button key={s.id} type="button" class={`chip${f.pitch === s.pitch && profile === s.profile ? " on" : ""}`} data-testid={`thread-spec-${s.id}`}
              title={s.note} onClick={() => upd({ ...f, pitch: s.pitch, profile: s.profile })}>{s.label}</button>
          ))}
        </div>
      )}
      {sizes.find((s) => s.note) && <div class="hint">{sizes.find((s) => s.note)!.note}.</div>}
      <ParamField label="Pas" value={f.pitch} min={0.2} max={Math.max(0.3, Math.min(12, D / 2))} step={0.05} unit="mm" testId="p-thread-pitch" bind={{ id: f.id, key: "thread.pitch" }}
        onLive={(pitch) => upd({ ...f, pitch }, true)} onCommit={(pitch) => upd({ ...f, pitch })} />
      <ParamField label="Longueur filetée" value={f.length} min={1} max={Math.max(2, f.rodLen)} step={0.5} unit="mm" testId="p-thread-length" bind={{ id: f.id, key: "thread.length" }}
        onLive={(length) => upd({ ...f, length }, true)} onCommit={(length) => upd({ ...f, length })} />
      <ParamField label="Départ à (depuis l'extrémité)" value={f.offset} min={0} max={maxLen} step={0.5} unit="mm" testId="p-thread-offset" bind={{ id: f.id, key: "thread.offset" }}
        onLive={(offset) => upd({ ...f, offset }, true)} onCommit={(offset) => upd({ ...f, offset })} />
      <FitBox fit={f.fit} pitch={f.pitch} D={f.r * 2} onChange={(fit) => upd({ ...f, fit })} testId="thread-fit" />
      <Toggle label="Pas à gauche" on={!!f.left} onChange={(left) => upd({ ...f, left })} testId="thread-left" />
      <Btn onClick={flip} testId="thread-flip">Partir de l'autre extrémité</Btn>
    </>
  );
}

function ShellForm({ f, upd }: { f: ShellFeature; upd: Upd }) {
  const mesh = state.result?.mesh;
  const opposite = mesh && f.faces[0] ? oppositeFaceRef(mesh, f.faces[0]) : null;
  const both = f.faces.length > 1;
  return (
    <>
      <div class="hint">{f.faces.length} face{f.faces.length > 1 ? "s" : ""} ouverte{f.faces.length > 1 ? "s" : ""} : la pièce est évidée vers l'intérieur.</div>
      <ParamField label="Épaisseur des parois" value={f.t} min={0.4} max={10} step={0.1} unit="mm" testId="p-shell-t" bind={{ id: f.id, key: "t" }}
        onLive={(t) => upd({ ...f, t }, true)} onCommit={(t) => upd({ ...f, t })} />
      <Toggle label="Ouvrir aussi la face opposée" on={both} onChange={(on) => upd({ ...f, faces: on && opposite ? [f.faces[0], opposite] : [f.faces[0]] })} testId="shell-both" disabled={!opposite && !both} />
    </>
  );
}

function TextForm({ f, upd, note }: { f: TextFeature; upd: Upd; note?: string }) {
  const swap = f.rot === 90 || f.rot === 270;
  const zw = swap ? f.region.h : f.region.w, zh = swap ? f.region.w : f.region.h;
  const size = Number(note?.match(/Taille ([\d.]+)/)?.[1] ?? NaN);
  return (
    <>
      <label class="field-label" for="p-text">Texte (les retours à la ligne sont automatiques)</label>
      <textarea id="p-text" class="text-input" rows={3} maxLength={400} value={f.text} data-testid="p-text" aria-label="Texte à écrire"
        onInput={(e) => upd({ ...f, text: (e.target as HTMLTextAreaElement).value }, true)}
        onBlur={(e) => upd({ ...f, text: (e.target as HTMLTextAreaElement).value })} />
      <div class="hint" data-testid="text-zone">Zone : {Math.round((zw - 2 * f.margin) * 10) / 10} × {Math.round((zh - 2 * f.margin) * 10) / 10} mm{note ? ` · ${note}` : ""}</div>
      {Number.isFinite(size) && size * 0.15 < 0.8 && <div class="hint warn" data-testid="text-thin">Traits d'environ {Math.round(size * 0.15 * 100) / 100} mm : trop fins pour une buse de 0,4 mm. Agrandissez la zone ou raccourcissez le texte.</div>}
      {f.mode === "raised" && f.region.n[2] > 0.99 && <div class="hint" data-testid="text-fil">Pour imprimer le texte d'une autre couleur : changez de filament à Z = {Math.round(f.region.o[2] * 100) / 100} mm (début des lettres).</div>}
      <Segmented label="Mode" value={f.mode} options={[{ value: "raised", label: "En relief" }, { value: "engraved", label: "Gravé" }]} onChange={(mode) => upd({ ...f, mode })} testId="text-mode" />
      <ParamField label={f.mode === "raised" ? "Hauteur des lettres" : "Profondeur de gravure"} value={f.depth} min={0.2} max={10} step={0.1} unit="mm" testId="p-text-depth" bind={{ id: f.id, key: "text.depth" }}
        onLive={(depth) => upd({ ...f, depth }, true)} onCommit={(depth) => upd({ ...f, depth })} />
      <Segmented label="Taille de la police" value={f.auto ? "auto" : "fixed"} options={[{ value: "auto", label: "Automatique" }, { value: "fixed", label: "Fixe" }]} onChange={(v) => upd({ ...f, auto: v === "auto", size: v === "fixed" && Number.isFinite(size) ? size : f.size })} testId="text-auto" />
      {!f.auto && <ParamField label="Taille" value={f.size} min={1} max={100} step={0.5} unit="mm" testId="p-text-size" bind={{ id: f.id, key: "text.size" }}
        onLive={(size) => upd({ ...f, size }, true)} onCommit={(size) => upd({ ...f, size })} />}
      <ParamField label="Marge autour du texte" value={f.margin} min={0} max={20} step={0.5} unit="mm" testId="p-text-margin" bind={{ id: f.id, key: "text.margin" }}
        onLive={(margin) => upd({ ...f, margin }, true)} onCommit={(margin) => upd({ ...f, margin })} />
      <Segmented label="Alignement" value={f.align} options={[{ value: "left", label: "Gauche" }, { value: "center", label: "Centre" }, { value: "right", label: "Droite" }]} onChange={(align) => upd({ ...f, align })} testId="text-align" />
      <Segmented label="Position verticale" value={f.valign} options={[{ value: "top", label: "Haut" }, { value: "middle", label: "Milieu" }, { value: "bottom", label: "Bas" }]} onChange={(valign) => upd({ ...f, valign })} testId="text-valign" />
      <Segmented label="Rotation" value={String(f.rot) as "0" | "90" | "180" | "270"} options={[{ value: "0", label: "0°" }, { value: "90", label: "90°" }, { value: "180", label: "180°" }, { value: "270", label: "270°" }]} onChange={(r) => upd({ ...f, rot: Number(r) as TextFeature["rot"] })} testId="text-rot" />
      <ParamField label="Interligne (× taille)" value={f.lineSpacing} min={0.9} max={2} step={0.05} unit="" testId="p-text-ls"
        onLive={(lineSpacing) => upd({ ...f, lineSpacing }, true)} onCommit={(lineSpacing) => upd({ ...f, lineSpacing })} />
      <ParamField label="Espacement des lettres (× taille)" value={f.letterSpacing} min={0} max={0.5} step={0.01} unit="" testId="p-text-lsp"
        onLive={(letterSpacing) => upd({ ...f, letterSpacing }, true)} onCommit={(letterSpacing) => upd({ ...f, letterSpacing })} />
    </>
  );
}

const thumbs = new Map<string, string>();
/** Small shaded picture of a texture (relief lit from the upper left), drawn from the same height map as the part. */
function thumbOf(id: string): string {
  const hit = thumbs.get(id);
  if (hit) return hit;
  const def = textureById(id);
  const N = 56;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d");
  if (!def || !g) return "";
  const img = g.createImageData(N, N);
  const H = (i: number, j: number) => textureHeight(def, (i / N) * 1.5, (1 - j / N) * 1.5);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const gx = H(i + 1, j) - H(i - 1, j), gy = H(i, j + 1) - H(i, j - 1);
    const v = Math.max(0, Math.min(1, 0.62 + (-gx + gy) * 2.2 + (H(i, j) - 0.5) * 0.3));
    const k = 4 * (j * N + i);
    img.data[k] = 30 + v * 200; img.data[k + 1] = 40 + v * 205; img.data[k + 2] = 55 + v * 200; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const url = c.toDataURL();
  thumbs.set(id, url);
  return url;
}

function TextureForm({ f, upd, note }: { f: TextureFeature; upd: Upd; note?: string }) {
  const def = textureById(f.tex);
  const flatOnly = f.faces.every((r) => r.type === "PLANE");
  const pick = (id: string) => { const d = textureById(id); if (d) upd({ ...f, tex: id, pitch: d.pitch, depth: d.depth }); };
  const round = f.faces.some((r) => /SPHER/i.test(r.type));
  return (
    <>
      <div class="hint">{f.faces.length} face{f.faces.length > 1 ? "s" : ""} choisie{f.faces.length > 1 ? "s" : ""}. Le relief est appliqué en dernier : faites d'abord vos congés, trous et filets.</div>
      {TEXTURE_FAMILIES.map((fam) => (
        <div key={fam} class="tex-family">
          <div class="seg-label">{fam}</div>
          <div class="tex-grid">
            {TEXTURES.filter((t) => t.family === fam).map((t) => (
              <button key={t.id} type="button" class={`tex-tile${t.id === f.tex ? " on" : ""}`} onClick={() => pick(t.id)} aria-pressed={t.id === f.tex} data-testid={`tex-${t.id}`} title={t.info}>
                <img src={thumbOf(t.id)} alt="" width={56} height={56} />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {def && <div class="hint" data-testid="tex-info">{def.info}{note ? ` · ${note}` : ""}</div>}
      {round && def && def.sphere !== "bon" && <div class="hint warn">Sur une sphère, ce motif régulier se déforme et se resserre aux pôles.</div>}
      <Segmented label="Sens du relief" value={f.mode} options={[{ value: "relief", label: "En relief" }, { value: "hollow", label: "En creux" }]} onChange={(mode) => upd({ ...f, mode })} testId="tex-mode" />
      <ParamField label="Taille du motif" value={f.pitch} min={2} max={80} step={1} unit="mm" testId="p-tex-pitch" bind={{ id: f.id, key: "texture.pitch" }}
        onLive={(pitch) => upd({ ...f, pitch }, true)} onCommit={(pitch) => upd({ ...f, pitch })} />
      <ParamField label="Hauteur du relief" value={f.depth} min={0} max={5} step={0.1} unit="mm" testId="p-tex-depth" bind={{ id: f.id, key: "texture.depth" }}
        onLive={(depth) => upd({ ...f, depth }, true)} onCommit={(depth) => upd({ ...f, depth })} />
      {f.depth > 0 && f.depth < 0.2 && <div class="hint warn" data-testid="tex-thin">Relief de moins de 0,2 mm : il disparaîtra à l'impression (une couche fait environ 0,2 mm).</div>}
      {flatOnly
        ? <ParamField label="Rotation du motif" value={f.rot} min={0} max={180} step={5} unit="°" testId="p-tex-rot" onLive={(rot) => upd({ ...f, rot }, true)} onCommit={(rot) => upd({ ...f, rot })} />
        : <div class="hint">La rotation du motif n'est disponible que sur les faces planes.</div>}
    </>
  );
}

/** Warning shown when a thread will probably need supports (or cannot be formed) once printed. */
function PrintHint({ profile, pitch }: { profile: ThreadProfile | undefined; pitch: number | undefined }) {
  const a = pitch ? threadPrintAdvice(profile, pitch) : null;
  if (!a) return null;
  return <div class={`hint print-${a.level}`} role="note" data-testid="thread-print-warn" data-level={a.level}><IWarn size={16} /> <span>{a.text}</span></div>;
}
