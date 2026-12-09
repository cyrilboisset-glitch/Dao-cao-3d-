import type { ComponentChildren, JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { IClose } from "./icons";
import { bindParam, state } from "../app";
import { getFeature } from "../model/doc";

/** Parses a number typed by a French user (accepts "," or "." as decimal separator). */
export function parseNum(text: string): number | null {
  const t = text.trim().replace(/\s/g, "").replace(",", ".");
  if (t === "" || t === "-" || t === "+") return null;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

const show = (v: number, dec: number) => String(Math.round(v * 10 ** dec) / 10 ** dec).replace(".", ",");

interface ParamProps {
  label: string;
  value: number;
  min?: number;
  /** Slider upper bound (typing may go beyond). */
  max: number;
  step?: number;
  unit?: string;
  /** Allow values below `min` when typing is rejected (default). */
  decimals?: number;
  /** While dragging: cheap preview. */
  onLive?: (v: number) => void;
  /** On release / validated typing. */
  onCommit: (v: number) => void;
  testId?: string;
  disabled?: boolean;
  hint?: string;
  /** Lets the user drive this value from a named variable ("ƒ" button). */
  bind?: { id: string; key: string };
}

/** Slider with live preview AND a numeric field (opens the numeric keypad on phones). */
export function ParamField(p: ParamProps) {
  const min = p.min ?? 0;
  const step = p.step ?? 0.1;
  const dec = p.decimals ?? (step < 0.1 ? 2 : step < 1 ? 1 : 0);
  const [text, setText] = useState(show(p.value, dec));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(show(p.value, dec));
  }, [p.value, dec]);
  const boundExpr = p.bind ? getFeature(state.doc, p.bind.id)?.bind?.[p.bind.key] : undefined;
  const [fx, setFx] = useState(false);
  const [fxText, setFxText] = useState("");
  const [fxErr, setFxErr] = useState("");
  const names = (state.doc.variables ?? []).map((v) => v.name);
  const applyFx = () => {
    const err = bindParam(p.bind!.id, p.bind!.key, fxText.trim());
    setFxErr(err ?? "");
    if (!err) setFx(false);
  };
  const locked = p.disabled || boundExpr !== undefined;
  const max = Math.max(p.max, p.value * 1.25);
  const slider = Math.min(Math.max(p.value, min), max);

  const commitText = () => {
    editing.current = false;
    const v = parseNum(text);
    if (v === null || v < min || (min >= 0 && v === 0 && min === 0 && step > 0 && false)) {
      setText(show(p.value, dec));
      return;
    }
    p.onCommit(v);
    setText(show(v, dec));
  };

  return (
    <div class="param" data-testid={p.testId}>
      <label class="param-head">
        <span>{p.label}</span>
        <span class="param-num">
          <input
            type="text"
            inputMode="decimal"
            enterKeyHint="done"
            value={text}
            disabled={locked}
            aria-label={p.label}
            onFocus={(e) => { editing.current = true; (e.target as HTMLInputElement).select(); }}
            onInput={(e) => setText((e.target as HTMLInputElement).value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") { editing.current = false; setText(show(p.value, dec)); (e.target as HTMLInputElement).blur(); }
              if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const k = (e.shiftKey ? 10 : 1) * step * (e.key === "ArrowUp" ? 1 : -1);
                const v = Math.max(min, Math.round((p.value + k) / step) * step);
                p.onCommit(v);
              }
            }}
          />
          {p.unit && <span class="unit">{p.unit}</span>}
          {p.bind && (
            <button type="button" class={`fx-btn${boundExpr !== undefined ? " on" : ""}`} data-testid={p.testId ? `${p.testId}-fx` : undefined}
              aria-label={`Variable pour ${p.label}`} aria-pressed={boundExpr !== undefined}
              onClick={() => { setFxText(boundExpr ?? ""); setFxErr(""); setFx(!fx); }}>ƒ</button>
          )}
        </span>
      </label>
      {boundExpr !== undefined && !fx && <div class="fx-expr" data-testid="fx-expr">= {boundExpr}</div>}
      {fx && p.bind && (
        <div class="fx-edit" data-testid="fx-edit">
          <input type="text" class="fx-input" value={fxText} placeholder="ex. largeur*2+3" data-testid="fx-input"
            onInput={(e) => setFxText((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => { if (e.key === "Enter") applyFx(); }} />
          {names.length > 0 && (
            <div class="chips">{names.map((n) => <button key={n} type="button" class="chip" onClick={() => setFxText(fxText + n)}>{n}</button>)}</div>
          )}
          {fxErr && <div class="feature-err" role="alert">{fxErr}</div>}
          <div class="fx-actions">
            <button type="button" class="btn primary" onClick={applyFx} data-testid="fx-ok">Lier</button>
            {boundExpr !== undefined && <button type="button" class="btn" onClick={() => { bindParam(p.bind!.id, p.bind!.key, null); setFx(false); }} data-testid="fx-free">Délier</button>}
            <button type="button" class="btn" onClick={() => setFx(false)}>Fermer</button>
          </div>
        </div>
      )}
      <input
        class="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={slider}
        disabled={locked}
        aria-label={`${p.label} (curseur)`}
        onInput={(e) => p.onLive?.(Number((e.target as HTMLInputElement).value))}
        onChange={(e) => p.onCommit(Number((e.target as HTMLInputElement).value))}
      />
      {p.hint && <div class="hint">{p.hint}</div>}
    </div>
  );
}

interface SegProps<T extends string> {
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (v: T) => void;
  testId?: string;
  label?: string;
}

export function Segmented<T extends string>({ value, options, onChange, testId, label }: SegProps<T>) {
  return (
    <div class="seg-wrap" data-testid={testId}>
      {label && <div class="seg-label">{label}</div>}
      <div class="seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            class={o.value === value ? "on" : ""}
            disabled={o.disabled}
            title={o.title}
            aria-pressed={o.value === value}
            data-value={o.value}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle({ label, on, onChange, disabled, testId }: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; testId?: string }) {
  return (
    <label class={`toggle${disabled ? " disabled" : ""}`} data-testid={testId}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange((e.target as HTMLInputElement).checked)} />
      <span class="knob" />
      <span>{label}</span>
    </label>
  );
}

/** Modal sheet: bottom sheet on phones, centered card on larger screens. */
export function Sheet({ title, onClose, children, wide, testId }: { title: string; onClose: () => void; children: ComponentChildren; wide?: boolean; testId?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div class="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()} data-testid={testId}>
      <div class={`sheet${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div class="sheet-head">
          <h2>{title}</h2>
          <button class="icon-btn" onClick={onClose} aria-label="Fermer"><IClose /></button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Btn(p: JSX.IntrinsicElements["button"] & { primary?: boolean; danger?: boolean; testId?: string }) {
  const { primary, danger, testId, class: c, ...rest } = p;
  return <button type="button" {...rest} data-testid={testId} class={`btn${primary ? " primary" : ""}${danger ? " danger" : ""} ${c ?? ""}`} />;
}
