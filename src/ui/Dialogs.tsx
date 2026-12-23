// Sheets and dialogs: shapes, planes, views, menu, projects, export, filament/settings, help.
import { TutoDialog } from "./Tuto";
import { EXTERNAL_POSITIONS, INTERNAL_POSITIONS } from "../model/threads";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  closeProject, duplicateProject, engine, openIds, installApp, exportProjectText, importProjectText, newProject, openProject, openSketch, removeProject, requestView,
  set, setFilament, addLibraryPart, listBackups, restoreBackup, restoreDraft, discardDraft, saveNow, linkProjects, planLink, applyLink, type LinkPlan, type LinkProject, importReference, openStl, updateApp, type UpdateStatus, clearReference, setVariables, variableUses, startPrimitive, state, toast, useApp, type ViewName, refreshProjects,
} from "../app";
import { PLANES } from "../model/doc";
import { LIBRARY, categoryOf, type PartCategory } from "../model/library";
import { anchorsOf } from "../model/anchors";
import { linkById } from "../model/links";
import { evaluate } from "../model/expr";
import type { Variable } from "../model/types";
import { DEFAULT_FILAMENTS, PRINTERS, type FilamentProfile } from "../model/profiles";
import { DEFAULT_THREAD_PCT, saveSettings, storageInfo, type BackupInfo, type StorageInfo } from "../storage";
import { Btn, Sheet } from "./components";
import { DECO_SHAPES, decoOutline, loopPoints, type DecoShape } from "../model/deco";
import { SHAPE_LABEL } from "../model/doc";
import {
  IVar, ILink, IClose, ICamera, ICone, ICopy, ICube, ICylinder, IDownload, IFolder, IHelp, IPlus, ISettings, ISphere, IStar, ITrash, IUpload, IWarn, ICheck, IRefresh,
} from "./icons";
import { viewerInstance } from "./ViewerPane";

const close = () => set({ dialog: null });
const fmt = (v: number, d = 1) => String(Math.round(v * 10 ** d) / 10 ** d).replace(".", ",");

export function Dialogs() {
  const app = useApp();
  switch (app.dialog) {
    case "shapes": return <ShapesSheet />;
    case "planes": return <PlanesSheet />;
    case "views": return <ViewsSheet />;
    case "menu": return <MenuSheet />;
    case "projects": return <ProjectsDialog />;
    case "export": return <ExportDialog />;
    case "settings": return <SettingsDialog />;
    case "help": return <HelpDialog />;
    case "variables": return <VariablesDialog />;
    case "library": return <LibraryDialog />;
    case "tuto": return <TutoDialog />;
    case "backups": return <BackupsDialog />;
    case "links": return <LinksDialog />;
    default: return null;
  }
}

/** The real outline of a decoration, as its own icon. */
function DecoIcon({ shape }: { shape: DecoShape }) {
  const o = decoOutline(shape, 40);
  return (
    <svg width="34" height="34" viewBox="0 0 44 44" fill="currentColor" aria-hidden="true">
      {o.add.map((l, i) => <polygon key={i} points={loopPoints(l).map((p) => `${(p[0] + 22).toFixed(2)},${(22 - p[1]).toFixed(2)}`).join(" ")} />)}
    </svg>
  );
}

function ShapesSheet() {
  const pick = (s: Parameters<typeof startPrimitive>[0]) => { close(); startPrimitive(s); };
  return (
    <Sheet title="Ajouter une forme" onClose={close} testId="shapes-sheet">
      <div class="tiles">
        <button class="tile" onClick={() => pick("box")} data-testid="shape-box"><ICube size={34} />Cube / pavé</button>
        <button class="tile" onClick={() => pick("cylinder")} data-testid="shape-cylinder"><ICylinder size={34} />Cylindre</button>
        <button class="tile" onClick={() => pick("sphere")} data-testid="shape-sphere"><ISphere size={34} />Sphère</button>
        <button class="tile" onClick={() => pick("cone")} data-testid="shape-cone"><ICone size={34} />Cône</button>
        <button class="tile" onClick={() => pick("prism")} data-testid="shape-prism"><ICube size={34} />Prisme (hexagone…)</button>
        <button class="tile" onClick={() => pick("trapezoid")} data-testid="shape-trapezoid"><ICube size={34} />Trapèze / queue d'aronde</button>
        <button class="tile" onClick={() => pick("screw")} data-testid="shape-screw"><ICylinder size={34} />Tige filetée</button>
      </div>
      <h4>Décorations de Noël</h4>
      <div class="tiles">
        {DECO_SHAPES.map((s) => <button key={s} class="tile" onClick={() => pick(s)} data-testid={`shape-${s}`}><DecoIcon shape={s} />{SHAPE_LABEL[s]}</button>)}
      </div>
      <p class="hint">Les dimensions se règlent ensuite avec des curseurs ou en tapant la valeur.</p>
    </Sheet>
  );
}

function PlanesSheet() {
  const go = (i: number) => { close(); openSketch(PLANES[i].plane); };
  const sub = ["Plan horizontal : pour une pièce vue de dessus.", "Plan vertical, vu de face.", "Plan vertical, vu de côté."];
  return (
    <Sheet title="Dessiner sur quel plan ?" onClose={close} testId="planes-sheet">
      <div class="list">
        {PLANES.map((p, i) => (
          <button key={p.id} class="list-item" onClick={() => go(i)} data-testid={`plane-${p.id}`}>
            <b>{p.label}</b><span>{sub[i]}</span>
          </button>
        ))}
      </div>
      <p class="hint">Pour dessiner sur une face existante : touchez la face de la pièce, puis « Esquisse sur la face ».</p>
    </Sheet>
  );
}

const VIEWS: { id: ViewName; label: string }[] = [
  { id: "iso", label: "Isométrique" }, { id: "top", label: "Dessus" }, { id: "bottom", label: "Dessous" },
  { id: "front", label: "Face" }, { id: "back", label: "Arrière" }, { id: "left", label: "Gauche" }, { id: "right", label: "Droite" },
];

function ViewsSheet() {
  return (
    <Sheet title="Vues" onClose={close} testId="views-sheet">
      <div class="tiles small">
        {VIEWS.map((v) => (
          <button key={v.id} class="tile" onClick={() => { close(); requestView(v.id); }} data-testid={`view-${v.id}`}>{v.label}</button>
        ))}
      </div>
    </Sheet>
  );
}

const BUILD = new Date(__BUILD_DATE__).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const UPDATE_TEXT: Record<UpdateStatus, string> = {
  idle: `Version du ${BUILD} · toucher pour chercher une nouvelle version`,
  checking: "Recherche d'une nouvelle version…",
  downloading: "Nouvelle version trouvée, téléchargement…",
  reloading: "Redémarrage sur la nouvelle version…",
  current: `Vous avez la dernière version (${BUILD}).`,
  offline: "Impossible de joindre le serveur : vérifiez la connexion, puis réessayez.",
  failed: "Le téléchargement a échoué : réessayez avec une meilleure connexion.",
};

function MenuSheet() {
  const app = useApp();
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => { void refreshProjects(); }, []);
  const [update, setUpdate] = useState<UpdateStatus>("idle");
  const go = (d: "projects" | "export" | "settings" | "help" | "variables" | "library" | "links") => set({ dialog: d });
  const stlRef = useRef<HTMLInputElement>(null);
  const onStl = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) await openStl(await file.arrayBuffer(), file.name);
  };
  return (
    <Sheet title="Menu" onClose={close} testId="menu-sheet">
      <div class="seg-label">Projets ouverts</div>
      <div class="list" data-testid="open-projects">
        {openIds().map((id) => {
          const name = id === app.doc.id ? app.doc.name : app.projects.find((p) => p.id === id)?.name ?? "Projet";
          return (
            <button key={id} class={`list-item row-i${id === app.doc.id ? " current" : ""}`} onClick={() => { close(); void openProject(id); }} data-testid="open-project" aria-current={id === app.doc.id ? "true" : undefined}>
              <IFolder /><span><b>{name}</b><small>{id === app.doc.id ? "Projet en cours" : "Ouvert en parallèle : toucher pour y passer"}</small></span>
            </button>
          );
        })}
      </div>
      <div class="row wrap">
        <Btn primary onClick={() => { close(); void newProject(); }} testId="menu-new-project"><IPlus size={18} />Nouveau projet</Btn>
        <Btn onClick={() => { close(); void closeProject(); }} testId="menu-close-project"><IClose size={18} />Fermer ce projet</Btn>
        {confirmDelete ? (
          <>
            <Btn danger onClick={() => { close(); void removeProject(app.doc.id); }} testId="menu-delete-project-confirm">Supprimer « {app.doc.name} » définitivement</Btn>
            <Btn onClick={() => setConfirmDelete(false)}>Non</Btn>
          </>
        ) : (
          <Btn danger onClick={() => setConfirmDelete(true)} testId="menu-delete-project"><ITrash size={18} />Supprimer ce projet</Btn>
        )}
      </div>
      <div class="list">
        <button class="list-item row-i" onClick={() => stlRef.current?.click()} data-testid="menu-open-stl"><IUpload /><span><b>Ouvrir un fichier STL</b><small>Dans un nouveau projet, pour le modifier et l'exporter</small></span></button>
        <input ref={stlRef} type="file" accept=".stl,model/stl,application/sla" hidden onChange={onStl} data-testid="menu-open-stl-file" />
        <button class="list-item row-i" onClick={() => go("projects")} data-testid="menu-projects"><IFolder /><span><b>Projets</b><small>Tous les projets enregistrés : ouvrir, dupliquer, importer</small></span></button>
        <button class="list-item row-i" onClick={() => go("export")} data-testid="menu-export"><IDownload /><span><b>Exporter</b><small>Fichier STL pour l'impression, image, projet</small></span></button>
        <button class="list-item row-i" onClick={() => go("variables")} data-testid="menu-variables"><IVar /><span><b>Variables</b><small>Noms et formules pour piloter les cotes{(state.doc.variables ?? []).length ? ` · ${(state.doc.variables ?? []).length}` : ""}</small></span></button>
        <button class="list-item row-i" onClick={() => go("links")} data-testid="menu-links"><ILink /><span><b>Liaisons entre projets</b><small>Fixer deux pièces entre elles à partir des aides fixation</small></span></button>
        <button class="list-item row-i" onClick={() => go("library")} data-testid="menu-library"><IPlus /><span><b>Bibliothèque et STL</b><small>Pièces paramétriques, STL à ajouter ou en référence{state.reference ? ` · ${state.reference.name}` : ""}</small></span></button>
        <button class="list-item row-i" onClick={() => go("settings")} data-testid="menu-settings"><ISettings /><span><b>Filament et imprimante</b><small>{filamentName(state.doc.settings.filamentId)} · {PRINTERS[0].name}</small></span></button>
        {app.canInstall && (
          <button class="list-item row-i" onClick={() => { close(); void installApp(); }} data-testid="menu-install"><IDownload /><span><b>Installer l'application</b><small>Icône sur l'écran d'accueil, fonctionne hors ligne</small></span></button>
        )}
        <button class="list-item row-i" onClick={() => set({ dialog: "tuto", tutoPage: null })} data-testid="menu-tuto"><IHelp /><span><b>Tutoriels et glossaire</b><small>Une page avec captures d'écran pour chaque fonction</small></span></button>
        <button class="list-item row-i" onClick={() => go("help")} data-testid="menu-help"><IHelp /><span><b>Aide</b><small>Gestes et raccourcis</small></span></button>
        {location.protocol !== "file:" && (
          <button class="list-item row-i" onClick={() => void updateApp(setUpdate)} disabled={update === "checking" || update === "downloading" || update === "reloading"} data-testid="menu-update" data-status={update}>
            <IRefresh /><span><b>Mise à jour</b><small data-testid="update-status">{UPDATE_TEXT[update]}</small></span>
          </button>
        )}
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------- projects --

function ProjectsDialog() {
  const app = useApp();
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => { void refreshProjects(); }, []);
  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await importProjectText(await file.text());
  };
  return (
    <Sheet title="Projets" onClose={close} wide testId="projects-dialog">
      <div class="row wrap">
        <Btn primary onClick={() => void newProject()} testId="project-new"><IPlus size={18} />Nouveau</Btn>
        <Btn onClick={() => void duplicateProject()} testId="project-dup"><ICopy size={18} />Dupliquer</Btn>
        <Btn onClick={() => fileRef.current?.click()} testId="project-import"><IUpload size={18} />Importer</Btn>
        <input ref={fileRef} type="file" accept=".json,.dao3d,application/json" hidden onChange={onFile} data-testid="project-import-file" />
      </div>
      <div class="list" data-testid="project-list">
        {app.projects.map((p) => (
          <div key={p.id} class={`list-item project${p.id === app.doc.id ? " current" : ""}`} data-testid="project-item">
            <button class="grow" onClick={() => void openProject(p.id)}>
              <b>{p.name}</b>
              <span>{p.featureCount} opération{p.featureCount > 1 ? "s" : ""} · {new Date(p.updatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}{p.id === app.doc.id ? " · ouvert" : ""}</span>
            </button>
            {confirmDel === p.id ? (
              <span class="row">
                <Btn danger onClick={() => { setConfirmDel(null); void removeProject(p.id); }} testId="project-del-confirm">Supprimer</Btn>
                <Btn onClick={() => setConfirmDel(null)}>Non</Btn>
              </span>
            ) : (
              <button class="icon-btn" aria-label={`Supprimer ${p.name}`} onClick={() => setConfirmDel(p.id)} data-testid="project-del"><ITrash size={18} /></button>
            )}
          </div>
        ))}
        {!app.projects.length && <p class="hint">Aucun projet enregistré.</p>}
      </div>
      <div class="row wrap">
        <Btn onClick={() => set({ dialog: "backups" })} testId="project-backups"><IFolder size={18} />Sauvegardes automatiques</Btn>
      </div>
      <p class="hint">Les projets sont enregistrés automatiquement sur cet appareil. Pour les sauvegarder ou les transférer, utilisez Exporter → Projet.</p>
    </Sheet>
  );
}

const fmtBytes = (b: number) => (b >= 1e9 ? `${fmt(b / 1e9, 1)} Go` : b >= 1e6 ? `${fmt(b / 1e6, 1)} Mo` : `${Math.max(1, Math.round(b / 1e3))} ko`);
const fmtDate = (t: number) => new Date(t).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
const REASON = { interval: "automatique", conflict: "autre fenêtre", manual: "avant restauration" } as const;

/** Safety copies of the open project, the unfinished work found at start-up, and the state of the device storage. */
function BackupsDialog() {
  const app = useApp();
  const [list, setList] = useState<BackupInfo[] | null>(null);
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  useEffect(() => { void listBackups().then(setList); void storageInfo().then(setInfo); }, []);
  const d = app.draft;
  return (
    <Sheet title="Sauvegardes automatiques" onClose={() => { set({ dialog: null }); }} wide testId="backups-dialog">
      {d && (
        <div class="list-item" data-testid="draft-found">
          <span class="grow"><b>Travail interrompu retrouvé</b><span>Une opération était ouverte quand la page s'est fermée ({d.features.length} opération{d.features.length > 1 ? "s" : ""}, {fmtDate(d.updatedAt)}). La reprendre ?</span></span>
          <span class="row"><Btn primary onClick={() => void restoreDraft()} testId="draft-restore">Reprendre</Btn><Btn onClick={() => void discardDraft()} testId="draft-discard">Ignorer</Btn></span>
        </div>
      )}
      <p class="hint">Projet « {app.doc.name} » : la version précédente est gardée toutes les 5 minutes de travail (8 copies au plus), et quand une autre fenêtre a modifié le projet.</p>
      <div class="list" data-testid="backup-list">
        {(list ?? []).map((b) => (
          <div key={b.key} class="list-item project" data-testid="backup-item">
            <span class="grow"><b>{fmtDate(b.ts)}</b><span>{b.featureCount} opération{b.featureCount > 1 ? "s" : ""} · {REASON[b.reason] ?? b.reason}</span></span>
            {confirm === b.key
              ? <span class="row"><Btn primary onClick={() => void restoreBackup(b.key)} testId="backup-restore-confirm">Restaurer</Btn><Btn onClick={() => setConfirm(null)}>Non</Btn></span>
              : <Btn onClick={() => setConfirm(b.key)} testId="backup-restore">Restaurer</Btn>}
          </div>
        ))}
        {list && !list.length && <p class="hint" data-testid="backup-empty">Aucune copie pour l'instant : la première est créée après 5 minutes de travail.</p>}
      </div>
      <div class="row wrap">
        <Btn onClick={() => void saveNow(true).then(() => listBackups().then(setList))} testId="backup-now">Garder une copie maintenant</Btn>
      </div>
      {info && (
        <p class="hint" data-testid="storage-info">
          {info.durable ? "Enregistrement sur l'appareil actif." : "Enregistrement sur l'appareil indisponible : les projets ne survivront pas à la fermeture (navigation privée ?). Exportez-les."}
          {" "}{info.persisted === true ? "Stockage protégé : le navigateur ne l'effacera pas de lui-même." : info.persisted === false ? "Stockage non protégé : le navigateur peut l'effacer si l'appareil manque de place. Exportez vos projets importants." : ""}
          {info.usage !== null && info.quota ? ` Espace utilisé : ${fmtBytes(info.usage)} sur ${fmtBytes(info.quota)}.` : ""}
        </p>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------- export --

const PRECISIONS = [
  { tol: 0.1, label: "Standard", sub: "0,1 mm — rapide" },
  { tol: 0.05, label: "Fin", sub: "0,05 mm — recommandé" },
  { tol: 0.02, label: "Très fin", sub: "0,02 mm" },
  { tol: 0.01, label: "Maximum", sub: "0,01 mm — gros fichier" },
];

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const safeName = (n: string) => n.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "") || "piece";

function ExportDialog() {
  const app = useApp();
  const mesh = app.result?.mesh;
  const [tol, setTol] = useState(app.settings.stlTolerance);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const printer = PRINTERS.find((p) => p.id === app.doc.settings.printerId) ?? PRINTERS[0];
  const size = mesh?.bbox ? mesh.bbox.max.map((v, i) => v - mesh.bbox!.min[i]) : null;
  const tooBig = size ? size.map((v, i) => v > printer.volume[i] + 1e-6) : [false, false, false];
  const blocked = !mesh || busy || !!app.edit || !!app.sketch;

  const pickTol = (t: number) => { setTol(t); void saveSettings({ stlTolerance: t }).then((s) => set({ settings: s })); };

  const exportMesh = async (format: "stl" | "3mf" | "obj") => {
    setBusy(true);
    setInfo(null);
    try {
      const r = await engine.exportStl(tol, format, app.doc.name);
      const warn = !r.watertight;
      const mime = format === "stl" ? "model/stl" : format === "3mf" ? "model/3mf" : "text/plain";
      download(`${safeName(app.doc.name)}.${format}`, r.bytes, mime);
      setInfo(`${format.toUpperCase()} enregistré : ${r.triangles.toLocaleString("fr-FR")} triangles, ${fmt(r.bytes.byteLength / 1048576, 2)} Mo${warn ? " — attention : maillage non étanche" : ""}.`);
      toast(`Fichier ${format.toUpperCase()} prêt (unité : millimètre).`, "ok");
    } catch (e) {
      toast(`Export impossible : ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };

  const exportPng = async () => {
    const blob = await viewerInstance?.capturePng();
    if (!blob) return toast("Capture impossible sur cet appareil.", "error");
    download(`${safeName(app.doc.name)}.png`, blob, "image/png");
  };

  const exportProject = () => { const p = exportProjectText(); download(p.name, p.text, "application/json"); };

  return (
    <Sheet title="Exporter" onClose={close} wide testId="export-dialog">
      <section>
        <h3>Fichier STL pour l'impression</h3>
        {!mesh && <p class="hint">Rien à exporter pour le moment : créez d'abord une pièce.</p>}
        {mesh && (
          <div class="facts" data-testid="export-facts">
            <div><span>Dimensions</span><b data-testid="export-size">{size!.map((v) => fmt(v, 2)).join(" × ")} mm</b></div>
            <div><span>Volume</span><b>{fmt(mesh.volume / 1000, 2)} cm³</b></div>
            <div><span>Étanchéité</span><b class={mesh.watertight ? "ok" : "bad"} data-testid="export-watertight">{mesh.watertight ? "Étanche (prêt à imprimer)" : `Non étanche (${mesh.openEdges} arêtes ouvertes)`}</b></div>
          </div>
        )}
        {mesh && tooBig.some(Boolean) && (
          <div class="alert warn" data-testid="export-toobig"><IWarn size={18} />La pièce dépasse le plateau de la {printer.name} ({printer.volume.join("×")} mm) sur {tooBig.map((b, i) => (b ? "XYZ"[i] : "")).join("")}. Réduisez-la ou découpez-la.</div>
        )}
        <div class="seg-label">Précision</div>
        <div class="tiles small">
          {PRECISIONS.map((p) => (
            <button key={p.tol} class={`tile${tol === p.tol ? " on" : ""}`} onClick={() => pickTol(p.tol)} aria-pressed={tol === p.tol} data-testid={`prec-${p.tol}`}><b>{p.label}</b><small>{p.sub}</small></button>
          ))}
        </div>
        <Btn primary onClick={() => void exportMesh("stl")} disabled={blocked} testId="export-stl"><IDownload size={18} />{busy ? "Export en cours…" : "Exporter en STL"}</Btn>
        <div class="row wrap">
          <Btn onClick={() => void exportMesh("3mf")} disabled={blocked} testId="export-3mf"><IDownload size={18} />3MF</Btn>
          <Btn onClick={() => void exportMesh("obj")} disabled={blocked} testId="export-obj"><IDownload size={18} />OBJ</Btn>
        </div>
        {info && <p class="hint" data-testid="export-info">{info}</p>}
      </section>
      <section>
        <h3>Autres</h3>
        <div class="row wrap">
          <Btn onClick={exportPng} testId="export-png"><ICamera size={18} />Image PNG de la vue</Btn>
          <Btn onClick={exportProject} testId="export-project"><IDownload size={18} />Projet (.json)</Btn>
        </div>
      </section>
    </Sheet>
  );
}

// -------------------------------------------------------------------- settings --

const filamentName = (id: string) => [...DEFAULT_FILAMENTS, ...state.settings.customFilaments].find((f) => f.id === id)?.name ?? id;

function SettingsDialog() {
  const app = useApp();
  const [q, setQ] = useState("");
  const [customName, setCustomName] = useState("");
  const printer = PRINTERS.find((p) => p.id === app.doc.settings.printerId) ?? PRINTERS[0];
  const all: FilamentProfile[] = [...DEFAULT_FILAMENTS, ...app.settings.customFilaments];
  const fav = new Set(app.settings.favorites);
  const needle = q.trim().toLowerCase();
  const shown = all
    .filter((f) => !needle || f.name.toLowerCase().includes(needle))
    .sort((a, b) => Number(fav.has(b.id)) - Number(fav.has(a.id)));
  const current = app.doc.settings.filamentId;

  const toggleFav = (id: string) => {
    const favorites = fav.has(id) ? app.settings.favorites.filter((x) => x !== id) : [...app.settings.favorites, id];
    void saveSettings({ favorites }).then((s) => set({ settings: s }));
  };
  const addCustom = () => {
    const name = customName.trim().slice(0, 40);
    if (!name) return;
    if (all.some((f) => f.name.toLowerCase() === name.toLowerCase())) return toast("Ce filament existe déjà.", "error");
    const f: FilamentProfile = { id: `custom-${Date.now().toString(36)}`, name, family: name, custom: true, clearances: {} };
    void saveSettings({ customFilaments: [...app.settings.customFilaments, f] }).then((s) => { set({ settings: s }); setCustomName(""); setFilament(f.id); });
  };

  return (
    <Sheet title="Filament et imprimante" onClose={close} wide testId="settings-dialog">
      <section>
        <h3>Imprimante</h3>
        <div class="facts" data-testid="printer-facts">
          <div><span>Modèle</span><b>{printer.name}</b></div>
          <div><span>Volume</span><b>{printer.volume.join(" × ")} mm</b></div>
          <div><span>Buse</span><b>trempée, jusqu'à {printer.nozzleMaxC} °C</b></div>
          <div><span>Enceinte</span><b>{printer.enclosed ? "fermée" : "ouverte"}</b></div>
        </div>
        <p class="hint">Ces caractéristiques sont à vérifier auprès du constructeur ({printer.source}).</p>
      </section>
      <section>
        <h3>Filament du projet</h3>
        <input class="search" type="search" placeholder="Rechercher un filament…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} data-testid="filament-search" aria-label="Rechercher un filament" />
        <div class="list" data-testid="filament-list">
          {shown.map((f) => (
            <div key={f.id} class={`list-item project${f.id === current ? " current" : ""}`} data-testid={`filament-${f.id}`}>
              <button class="grow" onClick={() => setFilament(f.id)} aria-pressed={f.id === current}>
                <b>{f.name}</b>{f.id === current && <span>choisi pour ce projet</span>}
              </button>
              <button class={`icon-btn star${fav.has(f.id) ? " on" : ""}`} onClick={() => toggleFav(f.id)} aria-pressed={fav.has(f.id)} aria-label={`Favori : ${f.name}`} data-testid={`fav-${f.id}`}><IStar size={20} /></button>
            </div>
          ))}
          {!shown.length && <p class="hint">Aucun filament ne correspond.</p>}
        </div>
        <div class="row">
          <input class="search grow" placeholder="Autre filament (nom)" value={customName} onInput={(e) => setCustomName((e.target as HTMLInputElement).value)} data-testid="filament-custom-name" aria-label="Nom d'un filament personnalisé" />
          <Btn onClick={addCustom} testId="filament-add"><IPlus size={18} />Ajouter</Btn>
        </div>
        <h3>Jeux pour ce filament</h3>
        <p class="hint" data-testid="clearance-note">
          Aucune valeur n'est inventée : les jeux restent à 0 tant que vous n'avez pas imprimé une pièce d'essai. Saisissez ici ce que votre test donne ; ils s'ajoutent au diamètre quand vous choisissez une vis M3…M12 dans un trou.
        </p>
        <div class="row wrap">
          {([["pass", "Jeu de passage (mm)"], ["tap", "Correction taraudage (mm)"], ["thread", "Jeu en plus des filets (mm, sur le diamètre)"]] as const).map(([k, label]) => (
            <label class="clearance" key={k}>
              <span>{label}</span>
              <input type="text" inputMode="decimal" placeholder="0" data-testid={`clearance-${k}`} aria-label={label}
                defaultValue={app.settings.clearances[current]?.[k] ? String(app.settings.clearances[current][k]).replace(".", ",") : ""}
                onBlur={(e) => {
                  const t = (e.target as HTMLInputElement).value.trim().replace(",", ".");
                  const v = t === "" ? 0 : Number(t);
                  if (!Number.isFinite(v) || v < -1 || v > 2) { toast("Valeur entre −1 et 2 mm.", "error"); return; }
                  const clearances = { ...app.settings.clearances, [current]: { ...(app.settings.clearances[current] ?? {}), [k]: v } };
                  void saveSettings({ clearances }).then((s) => set({ settings: s }));
                }} />
            </label>
          ))}
        </div>
        <h3>Filets : jeu selon ISO 965</h3>
        <p class="hint" data-testid="threadfit-note">
          Le jeu de base d'un filet vient de l'écart fondamental de la norme ISO 965-1 : filet extérieur h (aucun), g, f ou e ; filet intérieur H (aucun) ou G. Position g au pas P : 15 + 11 P µm sur le diamètre (au pas 1 : 0,026 mm). Les positions f et e sont des approximations de la norme. Ces écarts sont bien plus petits que la précision d'une imprimante : ajoutez le jeu mesuré sur votre pièce d'essai avec « Jeu en plus des filets » (en mm sur le diamètre) ou en pourcentage du diamètre, 0,2 % par défaut (position h) : il s'ajoute au filet extérieur, la tige.
        </p>
        <label class="clearance">
          <span>Jeu en plus des filets extérieurs (% du diamètre)</span>
          <input type="text" inputMode="decimal" placeholder="0,4" data-testid="threadpct" aria-label="Jeu des filets en pourcentage du diamètre"
            defaultValue={String(app.settings.threadPct ?? DEFAULT_THREAD_PCT).replace(".", ",")}
            onBlur={(e) => {
              const t = (e.target as HTMLInputElement).value.trim().replace(",", ".");
              const v = t === "" ? 0 : Number(t);
              if (!Number.isFinite(v) || v < 0 || v > 5) { toast("Valeur entre 0 et 5 %.", "error"); return; }
              void saveSettings({ threadPct: v }).then((s) => set({ settings: s }));
            }} />
        </label>
        <div class="seg-label">Filet extérieur (tige, vis)</div>
        <div class="chips" data-testid="threadfit-ext">
          {EXTERNAL_POSITIONS.map((pos) => (
            <button key={pos} type="button" class={`chip${(app.settings.threadFit?.ext ?? "h") === pos ? " on" : ""}`} data-testid={`threadfit-ext-${pos}`}
              onClick={() => void saveSettings({ threadFit: { ext: pos, int: app.settings.threadFit?.int ?? "H" } }).then((s) => set({ settings: s }))}>{pos}</button>
          ))}
        </div>
        <div class="seg-label">Filet intérieur (trou taraudé)</div>
        <div class="chips" data-testid="threadfit-int">
          {INTERNAL_POSITIONS.map((pos) => (
            <button key={pos} type="button" class={`chip${(app.settings.threadFit?.int ?? "H") === pos ? " on" : ""}`} data-testid={`threadfit-int-${pos}`}
              onClick={() => void saveSettings({ threadFit: { ext: app.settings.threadFit?.ext ?? "h", int: pos } }).then((s) => set({ settings: s }))}>{pos}</button>
          ))}
        </div>
      </section>
    </Sheet>
  );
}

// ------------------------------------------------------------------------ help --

function HelpDialog() {
  return (
    <Sheet title="Aide" onClose={close} wide testId="help-dialog">
      <section>
        <h3>Démarrer</h3>
        <ol class="steps">
          <li><b>Formes</b> : ajoutez un cube, un cylindre, une sphère ou un cône, puis réglez ses dimensions.</li>
          <li><b>Esquisse</b> : dessinez un contour 2D, puis extrudez ou faites-le tourner (révolution).</li>
          <li>Touchez une <b>arête</b> pour un congé ou un chanfrein, une <b>face plane</b> pour un trou ou une esquisse.</li>
          <li><b>Exporter</b> en STL (millimètres) pour votre imprimante.</li>
        </ol>
      </section>
      <section>
        <h3>Gestes 3D</h3>
        <ul class="steps">
          <li>1 doigt / clic gauche : tourner · 2 doigts / clic droit : déplacer et zoomer · molette : zoom</li>
          <li>Touchez une forme pour la sélectionner ; touchez dans le vide pour désélectionner.</li>
        </ul>
        <h3>Raccourcis (PC)</h3>
        <ul class="steps">
          <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> : annuler / rétablir · <kbd>Échap</kbd> : annuler la saisie en cours</li>
          <li><kbd>F</kbd> : ajuster la vue · <kbd>O</kbd> : perspective / orthographique · <kbd>1</kbd>–<kbd>7</kbd> : vues</li>
          <li>Esquisse : <kbd>V</kbd> sélection, <kbd>L</kbd> ligne, <kbd>R</kbd> rectangle, <kbd>C</kbd> cercle, <kbd>A</kbd> arc, <kbd>P</kbd> polygone, <kbd>E</kbd> ellipse, <kbd>F</kbd> congé</li>
        </ul>
      </section>
      <section>
        <h3>Bon à savoir</h3>
        <ul class="steps">
          <li>Tout est enregistré automatiquement sur l'appareil et fonctionne hors ligne.</li>
          <li>Installation : dans Chrome, menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »). Sur PC (Chrome/Edge), icône d'installation dans la barre d'adresse.</li>
          <li>Moteur géométrique : OpenCascade (licence LGPL-2.1) via Replicad.</li>
        </ul>
      </section>
      <p class="hint"><ICheck size={14} /> Phase 2 en cours · version du {new Date(__BUILD_DATE__).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.</p>
    </Sheet>
  );
}


// ------------------------------------------------------------------ variables --

function LibraryDialog() {
  const app = useApp();
  const [cat, setCat] = useState<PartCategory>("pieces");
  const [sel, setSel] = useState(LIBRARY[0].id);
  const part = LIBRARY.find((p) => p.id === sel)!;
  const bb = app.result?.mesh?.bbox;
  // fixings default to the middle of the top of the current part
  const placeDefault = (k: string) => (!bb ? 0 : k === "X" ? Math.round((bb.min[0] + bb.max[0]) / 2) : k === "Y" ? Math.round((bb.min[1] + bb.max[1]) / 2) : k === "Z" ? Math.round(bb.max[2] * 100) / 100 : 0);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const val = (k: string, d: number) => vals[k] ?? String(["X", "Y", "Z"].includes(k) ? placeDefault(k) : d);
  const add = () => {
    const v: Record<string, number> = {};
    for (const p of part.params) v[p.key] = Number(val(p.key, p.value).replace(",", "."));
    const err = addLibraryPart(sel, v);
    if (err) setError(err);
  };
  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const err = importReference(await file.arrayBuffer(), file.name);
    if (err) setError(err);
  };
  const addRef = useRef<HTMLInputElement>(null);
  const onAdd = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) await openStl(await file.arrayBuffer(), file.name, "current");
  };
  const ref = app.reference;
  const r = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");
  return (
    <Sheet title="Bibliothèque et STL" onClose={close} wide testId="library-dialog">
      <h4>Pièces, fixations et charnières paramétriques</h4>
      <div class="chip-group" data-testid="lib-cats">
        {([["pieces", "Pièces"], ["fixations", "Fixations"], ["charnieres", "Charnières"]] as const).map(([c, label]) => (
          <button key={c} class={`chip${c === cat ? " on" : ""}`} data-testid={`lib-cat-${c}`}
            onClick={() => { setCat(c); setSel(categoryOf(c)[0].id); setVals({}); setError(""); }}>{label}</button>
        ))}
      </div>
      <div class="chip-group">
        {categoryOf(cat).map((p) => <button key={p.id} class={`chip${p.id === sel ? " on" : ""}`} onClick={() => { setSel(p.id); setVals({}); setError(""); }} data-testid={`lib-${p.id}`}>{p.label}</button>)}
      </div>
      <p class="hint">{part.note} Les cotes, les jeux et la position deviennent des variables, modifiables ensuite dans le menu Variables. Aucun jeu n'est inventé : saisissez celui que vous avez mesuré.</p>
      {part.params.map((p) => (
        <label class="row" key={p.key}>
          <span class="grow">{p.label} (mm)</span>
          <input type="text" inputMode="decimal" value={val(p.key, p.value)} onInput={(e) => { setVals({ ...vals, [p.key]: (e.target as HTMLInputElement).value }); setError(""); }} data-testid={`lib-param-${p.key}`} />
        </label>
      ))}
      {error && <p class="error" data-testid="lib-error">{error}</p>}
      <Btn primary onClick={add} testId="lib-add"><IPlus size={18} />Ajouter au projet</Btn>
      <h4>Ajouter un STL à ce projet</h4>
      <p class="hint">La pièce du STL est posée sur le dessus de la pièce actuelle. Vous pouvez ensuite la déplacer, l'ajouter, l'enlever ou faire l'intersection.</p>
      <div class="row wrap">
        <Btn onClick={() => addRef.current?.click()} testId="stl-add"><IUpload size={18} />Ajouter un STL</Btn>
        <input ref={addRef} type="file" accept=".stl,model/stl,application/sla" hidden onChange={onAdd} data-testid="stl-add-file" />
      </div>
      <h4>STL de référence</h4>
      <p class="hint">Un STL importé s'affiche en fantôme pour vous aider à dessiner autour (par exemple une carte électronique). Il ne fait pas partie de la pièce, n'est pas exporté et n'est pas conservé après la fermeture du projet.</p>
      <div class="row wrap">
        <Btn onClick={() => fileRef.current?.click()} testId="stl-import"><IUpload size={18} />Importer un STL</Btn>
        <input ref={fileRef} type="file" accept=".stl,model/stl,application/sla" hidden onChange={onFile} data-testid="stl-import-file" />
        {ref && <Btn onClick={clearReference} testId="stl-clear">Retirer</Btn>}
      </div>
      {ref && (
        <p class="hint" data-testid="stl-info">
          {ref.name} · {ref.mesh.triangles} triangles · {r(ref.mesh.bbox.max[0] - ref.mesh.bbox.min[0])} × {r(ref.mesh.bbox.max[1] - ref.mesh.bbox.min[1])} × {r(ref.mesh.bbox.max[2] - ref.mesh.bbox.min[2])} mm · volume {r(ref.mesh.volume / 1000)} cm³ (fiable si le maillage est fermé)
        </p>
      )}
    </Sheet>
  );
}

/** Links between the open project and another saved one, from the fixing helpers ("aides fixation") drawn in both. */
function LinksDialog() {
  const app = useApp();
  const [projects, setProjects] = useState<LinkProject[] | null>(null);
  const [otherId, setOtherId] = useState<string | null>(null);
  const [plan, setPlan] = useState<LinkPlan | null>(null);
  const [linkId, setLinkId] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [maleHere, setMaleHere] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const here = anchorsOf(app.doc);
  useEffect(() => { void linkProjects().then(setProjects); }, []);
  const choose = async (id: string) => {
    setOtherId(id); setError(""); setVals({});
    const p = await planLink(id);
    setPlan(p);
    setLinkId(p?.links[0]?.id ?? "");
  };
  const link = linkById(linkId);
  const val = (k: string, d: number) => vals[k] ?? String(d).replace(".", ",");
  const apply = async () => {
    if (!link || !otherId) return;
    const v: Record<string, number> = {};
    for (const p of link.params) v[p.key] = Number(val(p.key, p.value).replace(",", "."));
    setBusy(true);
    const err = await applyLink(otherId, link.id, v, maleHere);
    setBusy(false);
    if (err) setError(err);
  };
  return (
    <Sheet title="Liaisons entre projets" onClose={close} wide testId="links-dialog">
      <p class="hint">Dans chaque projet, dessinez des formes (rond, rectangle, triangle…) à la même distance les unes des autres, puis touchez <b>Fixation</b> dans l'esquisse : ce sont les aides fixation. Ici, choisissez l'autre projet : si les espacements sont les mêmes, les fixations qui conviennent à ces formes sont proposées, et ajoutées dans les deux projets.</p>
      <h4>Ce projet : {here.length} aide{here.length > 1 ? "s" : ""} fixation</h4>
      <div class="list" data-testid="link-anchors-here">
        {here.map((a) => <div key={a.id} class="list-item"><b>{a.label}</b><span>{a.problem ?? `en (${Math.round(a.center[0] * 100) / 100} ; ${Math.round(a.center[1] * 100) / 100}), niveau Z ${Math.round(a.center[2] * 100) / 100}`}</span></div>)}
        {!here.length && <p class="hint" data-testid="link-none-here">Aucune aide fixation ici. Ouvrez une esquisse sur la face du dessus, dessinez une forme, sélectionnez-la et touchez « Fixation ».</p>}
      </div>
      <h4>Autre projet</h4>
      <div class="list" data-testid="link-projects">
        {(projects ?? []).map((p) => (
          <button key={p.id} class={`list-item${p.id === otherId ? " current" : ""}`} onClick={() => void choose(p.id)} data-testid="link-project">
            <b>{p.name}</b><span>{p.anchors} aide{p.anchors > 1 ? "s" : ""} fixation</span>
          </button>
        ))}
        {projects && !projects.length && <p class="hint">Aucun autre projet enregistré. Créez-en un depuis le menu Projets.</p>}
      </div>
      {plan && (
        <>
          <p class={plan.match.ok ? "hint" : "error"} data-testid="link-match" data-ok={plan.match.ok ? "1" : "0"}>
            {plan.match.ok
              ? `Mêmes espacements dans les deux projets (écart au plus ${String(Math.round(plan.match.error * 100) / 100).replace(".", ",")} mm).`
              : plan.match.reason}
          </p>
          {plan.match.ok && !plan.links.length && <p class="error">Aucune fixation ne convient à ces formes.</p>}
          {plan.links.length > 0 && (
            <>
              <h4>Fixations possibles</h4>
              <div class="list">
                {plan.links.map((l) => (
                  <button key={l.id} class={`list-item${l.id === linkId ? " current" : ""}`} onClick={() => { setLinkId(l.id); setVals({}); setError(""); }} data-testid={`link-type-${l.id}`}>
                    <b>{l.label}</b><span>{l.note}</span>
                  </button>
                ))}
              </div>
              {link && (
                <>
                  <div class="chip-group" data-testid="link-roles">
                    <button class={`chip${maleHere ? " on" : ""}`} onClick={() => setMaleHere(true)} data-testid="link-role-here">Ici : {link.maleLabel.toLowerCase()}</button>
                    <button class={`chip${!maleHere ? " on" : ""}`} onClick={() => setMaleHere(false)} data-testid="link-role-there">Ici : {link.femaleLabel.toLowerCase()}</button>
                  </div>
                  <p class="hint">Dans « {plan.other.name} » : {(maleHere ? link.femaleLabel : link.maleLabel).toLowerCase()}. Les tailles viennent des formes dessinées dans chaque projet ; la valeur ci-dessous s'ajoute côté logement. Aucun jeu n'est inventé : saisissez celui que vous avez mesuré.</p>
                  {link.params.map((p) => (
                    <label class="row" key={p.key}>
                      <span class="grow">{p.label}</span>
                      <input type="text" inputMode="decimal" value={val(p.key, p.value)} onInput={(e) => { setVals({ ...vals, [p.key]: (e.target as HTMLInputElement).value }); setError(""); }} data-testid={`link-param-${p.key}`} />
                    </label>
                  ))}
                  {error && <p class="error" data-testid="link-error">{error}</p>}
                  <Btn primary onClick={() => void apply()} disabled={busy} testId="link-apply"><ILink size={18} />Créer la liaison dans les deux projets</Btn>
                </>
              )}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function VariablesDialog() {
  const app = useApp();
  const [rows, setRows] = useState<Variable[]>(() => (app.doc.variables ?? []).map((v) => ({ ...v })));
  const [error, setError] = useState("");
  // live preview of each row, using the rows above it
  const values: { v?: number; err?: string }[] = [];
  const acc: Record<string, number> = {};
  for (const r of rows) {
    try { const v = evaluate(r.expr, acc); acc[r.name] = v; values.push({ v }); } catch (e) { values.push({ err: (e as Error).message }); }
  }
  const edit = (i: number, patch: Partial<Variable>) => { setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r))); setError(""); };
  const apply = () => {
    const bad = values.findIndex((x) => x.err);
    if (bad >= 0) return setError(`« ${rows[bad].name || "?"} » : ${values[bad].err}`);
    const err = setVariables(rows.map((r) => ({ name: r.name.trim(), expr: r.expr.trim() })));
    if (err) setError(err);
    else close();
  };
  const remove = (i: number) => {
    const uses = variableUses(state.doc, rows[i].name);
    if (uses.length) return setError(`« ${rows[i].name} » est utilisée par : ${[...new Set(uses)].join(", ")}.`);
    setRows(rows.filter((_, k) => k !== i));
    setError("");
  };
  return (
    <Sheet title="Variables" onClose={close} wide testId="variables-dialog">
      <p class="hint">Donnez un nom à une cote (ex. <code>largeur = 40</code>), puis liez-la avec le bouton <b>ƒ</b> d'un réglage. Une formule peut utiliser les variables du dessus : <code>trou = largeur / 4</code>. Fonctions : min, max, abs, sqrt, round, sin, cos (en degrés), pi.</p>
      {rows.map((r, i) => (
        <div class="var-row" key={i}>
          <input type="text" value={r.name} placeholder="nom" aria-label="Nom de la variable" data-testid={`var-name-${i}`} onInput={(e) => edit(i, { name: (e.target as HTMLInputElement).value })} />
          <input type="text" value={r.expr} placeholder="valeur ou formule" aria-label="Valeur" inputMode="decimal" data-testid={`var-expr-${i}`} onInput={(e) => edit(i, { expr: (e.target as HTMLInputElement).value })} />
          <span class="var-val" data-testid={`var-val-${i}`}>{values[i]?.v !== undefined ? `= ${fmt(values[i].v!, 3)}` : ""}</span>
          <button class="icon-btn" onClick={() => remove(i)} aria-label={`Supprimer ${r.name}`} data-testid={`var-del-${i}`}><ITrash size={18} /></button>
          {values[i]?.err && <div class="var-bad">{values[i].err}</div>}
        </div>
      ))}
      {error && <div class="feature-err" role="alert" data-testid="var-error">{error}</div>}
      <div class="fx-actions">
        <Btn onClick={() => setRows([...rows, { name: "", expr: "" }])} testId="var-add"><IPlus size={18} />Ajouter une variable</Btn>
        <Btn primary onClick={apply} testId="var-apply"><ICheck size={18} />Appliquer</Btn>
      </div>
    </Sheet>
  );
}
