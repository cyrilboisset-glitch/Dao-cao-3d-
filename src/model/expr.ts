// Tiny expression evaluator for named variables: numbers, variables, + - * / ^, parentheses, a few functions.
// Hand-written recursive descent: no eval, no Function.

export type VarMap = Record<string, number>;

const FUNCS: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: (x) => Math.sin((x * Math.PI) / 180), cos: (x) => Math.cos((x * Math.PI) / 180), tan: (x) => Math.tan((x * Math.PI) / 180),
};
const CONSTS: VarMap = { pi: Math.PI };

export const isIdentifier = (s: string): boolean => /^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ_0-9]*$/.test(s);
export const RESERVED = new Set([...Object.keys(FUNCS), ...Object.keys(CONSTS)]);

/** Names used by an expression (to refuse deleting a variable that is still in use). */
export function usedNames(expr: string): string[] {
  return [...expr.matchAll(/[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ_0-9]*/g)].map((m) => m[0]).filter((n) => !RESERVED.has(n));
}

/** Evaluates `expr`. Decimal comma accepted. Throws an Error with a French message. */
export function evaluate(expr: string, vars: VarMap): number {
  const src = expr.replace(/,/g, ".");
  let i = 0;
  const ws = () => { while (src[i] === " ") i++; };
  const fail = (m: string): never => { throw new Error(m); };

  function primary(): number {
    ws();
    const c = src[i];
    if (c === "(") {
      i++;
      const v = sum();
      ws();
      if (src[i] !== ")") fail("Parenthèse fermante manquante.");
      i++;
      return v;
    }
    const num = /^\d+(\.\d+)?|^\.\d+/.exec(src.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    const id = /^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ_0-9]*/.exec(src.slice(i));
    if (id) {
      i += id[0].length;
      const name = id[0];
      ws();
      if (src[i] === "(") {
        const fn = FUNCS[name];
        if (!fn) return fail(`Fonction inconnue : ${name}.`);
        i++;
        const args: number[] = [];
        ws();
        if (src[i] !== ")") {
          for (;;) {
            args.push(sum());
            ws();
            // decimal commas were turned into dots, so ";" separates arguments
            if (src[i] === ";") { i++; continue; }
            break;
          }
        }
        if (src[i] !== ")") fail("Parenthèse fermante manquante.");
        i++;
        if (!args.length) fail(`${name}() attend au moins un nombre.`);
        return fn(...args);
      }
      if (name in vars) return vars[name];
      if (name in CONSTS) return CONSTS[name];
      return fail(`Variable inconnue : ${name}.`);
    }
    return fail(c === undefined ? "Expression incomplète." : `Caractère inattendu : « ${c} ».`);
  }
  function unary(): number {
    ws();
    if (src[i] === "-") { i++; return -unary(); }
    if (src[i] === "+") { i++; return unary(); }
    return power();
  }
  function power(): number {
    const b = primary();
    ws();
    if (src[i] === "^") { i++; return Math.pow(b, unary()); }
    return b;
  }
  function product(): number {
    let v = unary();
    for (;;) {
      ws();
      if (src[i] === "*") { i++; v *= unary(); }
      else if (src[i] === "/") { i++; const d = unary(); if (d === 0) fail("Division par zéro."); v /= d; }
      else return v;
    }
  }
  function sum(): number {
    let v = product();
    for (;;) {
      ws();
      if (src[i] === "+") { i++; v += product(); }
      else if (src[i] === "-") { i++; v -= product(); }
      else return v;
    }
  }
  const out = sum();
  ws();
  if (i < src.length) fail(`Caractère inattendu : « ${src[i]} ».`);
  if (!Number.isFinite(out)) fail("Le résultat n'est pas un nombre.");
  return out;
}
