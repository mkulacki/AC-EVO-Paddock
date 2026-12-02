// Math channels (TL4): a small, safe formula language for the workbench. No eval: formulas are parsed into a tree and
// worked out over whole channels (arrays), one value per sample. Shared by the page and the tests.
//
//   numbers, channel names (spd, thr, brk, str, gear, rpm, glatC, …, other math channels), pi, g
//   + - * / % ^   < <= > >= == !=   && || !   cond ? a : b   ( )
//   abs min max sqrt clamp(x, lo, hi) round floor ceil sin cos atan2 log exp sign  if(cond, a, b)
//   d(x)          rate of change per second
//   integral(x)   running sum over time (x × seconds)
//   smooth(x, n)  moving average over ±n samples
//   lag(x, n)     the value n samples earlier (negative: later)
// Comparisons and && || ! give 1 or 0. A value that cannot be worked out is NaN (shown as a gap).

export const FUNCS = { abs: 1, min: -2, max: -2, sqrt: 1, clamp: 3, round: 1, floor: 1, ceil: 1, sin: 1, cos: 1, atan2: 2, log: 1, exp: 1, sign: 1, if: 3, d: 1, integral: 1, smooth: 2, lag: 2 };
const CONST = { pi: Math.PI, g: 9.81 };
export const MAX_LEN = 400;

export class FormulaError extends Error { constructor(message, pos) { super(message); this.pos = pos; } }

function tokens(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const at = i;
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
      if (!m) throw new FormulaError(`Not a number at ${i + 1}`, i);
      out.push({ t: 'num', v: Number(m[0]), at }); i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)) { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i)); out.push({ t: 'id', v: m[0], at }); i += m[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two, at }); i += 2; continue; }
    if ('+-*/%^<>!?:(),'.includes(c)) { out.push({ t: 'op', v: c, at }); i++; continue; }
    throw new FormulaError(`Unexpected "${c}" at ${i + 1}`, i);
  }
  out.push({ t: 'end', at: src.length });
  return out;
}

/** Parses a formula: {ast, uses: [channel ids]}; throws FormulaError with the position of the problem. */
export function compile(src, known = () => true) {
  if (typeof src !== 'string' || !src.trim()) throw new FormulaError('Empty formula', 0);
  if (src.length > MAX_LEN) throw new FormulaError(`At most ${MAX_LEN} characters`, MAX_LEN);
  const tk = tokens(src); let k = 0;
  const uses = new Set();
  const peek = () => tk[k], next = () => tk[k++];
  const isOp = (v) => peek().t === 'op' && peek().v === v;
  const expect = (v) => { if (!isOp(v)) throw new FormulaError(`Expected "${v}" at ${peek().at + 1}`, peek().at); next(); };
  const bin = (sub, ops) => () => { let a = sub(); while (peek().t === 'op' && ops.includes(peek().v)) { const op = next().v; a = { k: 'bin', op, a, b: sub() }; } return a; };
  function primary() {
    const t = next();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'op' && t.v === '(') { const e = ternary(); expect(')'); return e; }
    if (t.t === 'id') {
      if (isOp('(')) {
        const arity = Object.hasOwn(FUNCS, t.v) ? FUNCS[t.v] : null;
        if (arity == null) throw new FormulaError(`Unknown function "${t.v}" at ${t.at + 1}`, t.at);
        next(); const args = [];
        if (!isOp(')')) { args.push(ternary()); while (isOp(',')) { next(); args.push(ternary()); } }
        expect(')');
        if (arity > 0 ? args.length !== arity : args.length < -arity) throw new FormulaError(`${t.v}() takes ${arity > 0 ? arity : `at least ${-arity}`} argument${Math.abs(arity) === 1 ? '' : 's'}`, t.at);
        return { k: 'call', f: t.v, args };
      }
      if (Object.hasOwn(CONST, t.v)) return { k: 'num', v: CONST[t.v] };
      if (!known(t.v)) throw new FormulaError(`Unknown channel "${t.v}" at ${t.at + 1}`, t.at);
      uses.add(t.v);
      return { k: 'ch', id: t.v };
    }
    throw new FormulaError(t.t === 'end' ? 'The formula ends too early' : `Unexpected "${t.v}" at ${t.at + 1}`, t.at);
  }
  function power() { const a = primary(); if (isOp('^')) { next(); return { k: 'bin', op: '^', a, b: unary() }; } return a; }
  function unary() { if (isOp('-') || isOp('+') || isOp('!')) { const op = next().v; return { k: 'un', op, a: unary() }; } return power(); }
  const mul = bin(unary, ['*', '/', '%']);
  const add = bin(mul, ['+', '-']);
  const cmp = bin(add, ['<', '<=', '>', '>=', '==', '!=']);
  const and = bin(cmp, ['&&']);
  const or = bin(and, ['||']);
  function ternary() { const c = or(); if (isOp('?')) { next(); const a = ternary(); expect(':'); return { k: 'call', f: 'if', args: [c, a, ternary()] }; } return c; }
  const ast = ternary();
  if (peek().t !== 'end') throw new FormulaError(`Unexpected "${peek().v}" at ${peek().at + 1}`, peek().at);
  return { ast, uses: [...uses] };
}

const B = (x) => (x ? 1 : 0);
const OPS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => (b === 0 ? NaN : a / b), '%': (a, b) => (b === 0 ? NaN : a % b), '^': (a, b) => a ** b,
  '<': (a, b) => B(a < b), '<=': (a, b) => B(a <= b), '>': (a, b) => B(a > b), '>=': (a, b) => B(a >= b), '==': (a, b) => B(a === b), '!=': (a, b) => B(a !== b),
  '&&': (a, b) => B(a && b), '||': (a, b) => B(a || b) };
const EL = { abs: Math.abs, sqrt: (x) => (x < 0 ? NaN : Math.sqrt(x)), round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, log: (x) => (x <= 0 ? NaN : Math.log(x)), exp: Math.exp, sign: Math.sign,
  atan2: Math.atan2, clamp: (x, lo, hi) => Math.min(hi, Math.max(lo, x)), if: (c, a, b) => (c ? a : b), min: Math.min, max: Math.max };

/**
 * Works out a compiled formula over n samples. env: {n, get(id) -> array of n numbers, t: seconds per sample (array)}.
 * Returns an array of n numbers (NaN where not defined).
 */
export function evaluate(ast, env) {
  const n = env.n;
  const arr = (v) => (Array.isArray(v) ? v : new Array(n).fill(v));
  const map = (f, ...xs) => { const a = xs.map(arr); const out = new Array(n); for (let i = 0; i < n; i++) { const v = f(...a.map((x) => x[i])); out[i] = Number.isFinite(v) ? v : NaN; } return out; };
  function ev(x) {
    if (x.k === 'num') return x.v;
    if (x.k === 'ch') { const a = env.get(x.id); return a ? a.map((v) => (v == null ? NaN : v)) : new Array(n).fill(NaN); }
    if (x.k === 'un') { const a = ev(x.a); return map(x.op === '-' ? (v) => -v : x.op === '!' ? (v) => B(!v) : (v) => v, a); }
    if (x.k === 'bin') return map(OPS[x.op], ev(x.a), ev(x.b));
    const args = x.args.map(ev);
    const t = env.t;
    if (x.f === 'd') {
      const a = arr(args[0]), out = new Array(n).fill(NaN);
      for (let i = 1; i < n - 1; i++) { const dt = t[i + 1] - t[i - 1]; if (dt > 0) out[i] = (a[i + 1] - a[i - 1]) / dt; }
      if (n > 1) { out[0] = out[1]; out[n - 1] = out[n - 2]; }
      return out;
    }
    if (x.f === 'integral') {
      const a = arr(args[0]), out = new Array(n); let s = 0; out[0] = 0;
      for (let i = 1; i < n; i++) { const v = (a[i] + a[i - 1]) / 2 * (t[i] - t[i - 1]); if (Number.isFinite(v)) s += v; out[i] = s; }
      return out;
    }
    if (x.f === 'smooth' || x.f === 'lag') {
      const a = arr(args[0]); const w = Math.round(Array.isArray(args[1]) ? args[1][0] : args[1]);
      if (!Number.isFinite(w) || Math.abs(w) > 5000) return new Array(n).fill(NaN);
      if (x.f === 'lag') return a.map((_, i) => (i - w >= 0 && i - w < n ? a[i - w] : NaN));
      const W = Math.abs(w), out = new Array(n);
      let s = 0, c = 0, lo = 0, hi = -1;
      for (let i = 0; i < n; i++) {
        while (hi < Math.min(n - 1, i + W)) { hi++; if (Number.isFinite(a[hi])) { s += a[hi]; c++; } }
        while (lo < i - W) { if (Number.isFinite(a[lo])) { s -= a[lo]; c--; } lo++; }
        out[i] = c ? s / c : NaN;
      }
      return out;
    }
    return map(EL[x.f], ...args);
  }
  const out = ev(ast);
  return Array.isArray(out) ? out : new Array(n).fill(Number.isFinite(out) ? out : NaN);
}

/** Order math channels so each comes after the ones it uses; a loop is an error on the channels in it. */
export function order(defs, known) {
  const byId = new Map(defs.map((m) => [m.id, m]));
  const out = [], state = new Map(), errors = new Map();
  const visit = (id, path) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { for (const p of path) errors.set(p, 'uses itself through other math channels'); return; }
    state.set(id, 1);
    const m = byId.get(id);
    let c;
    try { c = compile(m.expr, (x) => known(x) || byId.has(x)); } catch (e) { errors.set(id, e.message); state.set(id, 2); return; }
    for (const u of c.uses) if (byId.has(u)) visit(u, [...path, id]);
    state.set(id, 2);
    if (!errors.has(id)) out.push({ ...m, ast: c.ast, uses: c.uses });
  };
  for (const m of defs) visit(m.id, []);
  return { list: out.filter((m) => !errors.has(m.id)), errors };
}
