// Interactive glossary: a searchable list of every function, and one detailed page per function with screenshots.
import { useMemo, useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { openTuto, set, useApp } from "../app";
import { CATEGORIES, PAGES, pageById, type TutoPage } from "../tuto/pages";
import { Sheet } from "./components";
import { IClose } from "./icons";

const IMGS = import.meta.glob("../tuto/img/*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
export const tutoImage = (name: string): string | undefined => IMGS[`../tuto/img/${name}.jpg`];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** **bold** and `code` in the page texts. */
function rich(text: string): ComponentChildren[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((part, i) =>
    part.startsWith("**") ? <b key={i}>{part.slice(2, -2)}</b> : part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part);
}

function matches(p: TutoPage, q: string): boolean {
  if (!q) return true;
  const hay = fold([p.title, p.summary, p.where, p.words ?? "", ...p.steps, ...(p.tips ?? [])].join(" "));
  return q.split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}

export function TutoDialog() {
  const app = useApp();
  const close = () => set({ dialog: null, tutoPage: null });
  const page = app.tutoPage ? pageById(app.tutoPage) : undefined;
  return (
    <Sheet title={page ? page.title : "Tutoriels et glossaire"} onClose={close} wide testId="tuto-dialog">
      {page ? <PageView page={page} /> : <ListView />}
    </Sheet>
  );
}

function ListView() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const found = useMemo(() => PAGES.filter((p) => (!cat || p.cat === cat) && matches(p, fold(q.trim()))), [q, cat]);
  return (
    <>
      <p class="hint">Une page par fonction, avec des captures d'écran : touchez une fonction pour voir comment l'utiliser. {PAGES.length} pages.</p>
      <input class="search" type="search" placeholder="Chercher une fonction (trou, filet, export…)" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} data-testid="tuto-search" aria-label="Chercher une fonction" />
      <div class="chips" data-testid="tuto-cats">
        <button type="button" class={`chip${cat === null ? " on" : ""}`} onClick={() => setCat(null)} data-testid="tuto-cat-all">Tout</button>
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" class={`chip${cat === c.id ? " on" : ""}`} onClick={() => setCat(c.id)} data-testid={`tuto-cat-${c.id}`}>{c.label}</button>
        ))}
      </div>
      {CATEGORIES.map((c) => {
        const items = found.filter((p) => p.cat === c.id);
        if (!items.length) return null;
        return (
          <section key={c.id}>
            <h3>{c.label}</h3>
            <div class="list" data-testid="tuto-list">
              {items.map((p) => (
                <button key={p.id} class="list-item" onClick={() => openTuto(p.id)} data-testid="tuto-item" data-page={p.id}>
                  <b>{p.title}</b><span>{p.summary}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!found.length && <p class="hint" data-testid="tuto-none">Aucune fonction ne correspond à « {q} ».</p>}
    </>
  );
}

function PageView({ page }: { page: TutoPage }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const idx = PAGES.findIndex((p) => p.id === page.id);
  const prev = PAGES[idx - 1], next = PAGES[idx + 1];
  const cat = CATEGORIES.find((c) => c.id === page.cat)?.label ?? "";
  return (
    <div class="tuto-page" data-testid="tuto-page" data-page={page.id}>
      <div class="row">
        <button type="button" class="btn" onClick={() => openTuto(null)} data-testid="tuto-back">← Glossaire</button>
        <span class="hint grow">{cat}</span>
      </div>
      <p class="tuto-sum">{page.summary}</p>
      <p class="tuto-where" data-testid="tuto-where"><b>Où :</b> {rich(page.where)}</p>
      {page.shots.map((s) => {
        const src = tutoImage(s.img);
        return (
          <figure key={s.img} class="tuto-shot">
            {src ? <img src={src} alt={s.caption} loading="lazy" onClick={() => setZoom(src)} data-testid="tuto-shot" /> : <div class="tuto-noshot" data-testid="tuto-noshot">Capture à venir</div>}
            <figcaption>{s.caption}</figcaption>
          </figure>
        );
      })}
      <h3>Pas à pas</h3>
      <ol class="steps tuto-steps" data-testid="tuto-steps">{page.steps.map((s, i) => <li key={i}>{rich(s)}</li>)}</ol>
      {page.tips && page.tips.length > 0 && (
        <div class="tuto-tips" data-testid="tuto-tips">
          <h3>Bon à savoir</h3>
          <ul class="steps">{page.tips.map((s, i) => <li key={i}>{rich(s)}</li>)}</ul>
        </div>
      )}
      {page.see && page.see.length > 0 && (
        <>
          <h3>Voir aussi</h3>
          <div class="chips" data-testid="tuto-see">
            {page.see.map((id) => pageById(id)).filter((p): p is TutoPage => !!p).map((p) => (
              <button key={p.id} type="button" class="chip" onClick={() => openTuto(p.id)}>{p.title}</button>
            ))}
          </div>
        </>
      )}
      <div class="row tuto-nav">
        <button type="button" class="btn grow" disabled={!prev} onClick={() => prev && openTuto(prev.id)} data-testid="tuto-prev">{prev ? `← ${prev.title}` : ""}</button>
        <button type="button" class="btn grow" disabled={!next} onClick={() => next && openTuto(next.id)} data-testid="tuto-next">{next ? `${next.title} →` : ""}</button>
      </div>
      {zoom && (
        <div class="tuto-zoom" onClick={() => setZoom(null)} data-testid="tuto-zoom" role="dialog" aria-label="Capture agrandie">
          <img src={zoom} alt="" />
          <button type="button" class="icon-btn" aria-label="Fermer"><IClose /></button>
        </div>
      )}
    </div>
  );
}
