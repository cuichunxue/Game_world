// expr.js — 「列の計算」の式を安全に評価する（eval を使わない自前の構文解析）
// 例： [売上] / [客数]　　if([気温] >= 25, "暑い", "普通")　　ym([日付])　　round(log([価格]), 2)
// 列名は [列名] で囲む（記号を含まない列名はそのままでも可）。欠損（空）を含む計算の結果は欠損。

export class ExprError extends Error { name = "UserError"; }

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const nul = (v) => v == null || (typeof v === "number" && Number.isNaN(v));
const toDate = (v) => {
  if (nul(v)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
};
const num1 = (f) => (x) => (isNum(x) ? f(x) : null);
/** 四捨五入（0 から遠い方へ）。1.005 のような 2 進数で表せない値も、15 桁に丸めてから判定して Excel と同じ結果にする */
function roundHalfAway(x, d) {
  const k = 10 ** Math.trunc(d), v = Number((Math.abs(x) * k).toPrecision(15));
  return (Math.sign(x) * Math.round(v)) / k || 0;
}
const WD = ["日", "月", "火", "水", "木", "金", "土"];

/** 使える関数（引数の数・説明つき。画面のヘルプにも使う） */
export const FUNCS = Object.assign(Object.create(null), {
  abs: { n: 1, f: num1(Math.abs), doc: "絶対値" },
  sqrt: { n: 1, f: num1((x) => (x >= 0 ? Math.sqrt(x) : null)), doc: "平方根" },
  log: { n: 1, f: num1((x) => (x > 0 ? Math.log(x) : null)), doc: "自然対数" },
  log10: { n: 1, f: num1((x) => (x > 0 ? Math.log10(x) : null)), doc: "常用対数" },
  exp: { n: 1, f: num1(Math.exp), doc: "e の累乗" },
  round: { n: [1, 2], f: (x, d = 0) => (isNum(x) && isNum(d) ? roundHalfAway(x, d) : null), doc: "四捨五入（桁数）。Excel の ROUND と同じく 0 から遠い方へ" },
  floor: { n: 1, f: num1(Math.floor), doc: "切り捨て" },
  ceil: { n: 1, f: num1(Math.ceil), doc: "切り上げ" },
  min: { n: [1, 99], f: (...a) => { const v = a.filter(isNum); return v.length ? Math.min(...v) : null; }, doc: "最小値" },
  max: { n: [1, 99], f: (...a) => { const v = a.filter(isNum); return v.length ? Math.max(...v) : null; }, doc: "最大値" },
  if: { n: [2, 3], lazy: true, doc: "if(条件, 真のとき, 偽のとき)" },
  ifnull: { n: 2, f: (x, d) => (nul(x) ? d : x), doc: "欠損なら代わりの値" },
  isnull: { n: 1, f: (x) => nul(x), doc: "欠損かどうか" },
  num: { n: 1, f: (x) => { if (nul(x)) return null; const v = Number(String(x).replace(/,/g, "")); return Number.isFinite(v) ? v : null; }, doc: "数値に変換" },
  str: { n: 1, f: (x) => (nul(x) ? null : String(x)), doc: "文字に変換" },
  concat: { n: [1, 99], f: (...a) => a.map((x) => (nul(x) ? "" : String(x))).join(""), doc: "文字をつなぐ" },
  len: { n: 1, f: (x) => (nul(x) ? null : String(x).length), doc: "文字数" },
  left: { n: 2, f: (x, n) => (nul(x) ? null : String(x).slice(0, n)), doc: "左から n 文字" },
  right: { n: 2, f: (x, n) => (nul(x) ? null : String(x).slice(-n)), doc: "右から n 文字" },
  contains: { n: 2, f: (x, s) => (nul(x) ? null : String(x).includes(String(s))), doc: "文字を含むか" },
  year: { n: 1, f: (x) => toDate(x)?.getUTCFullYear() ?? null, doc: "日付の年" },
  month: { n: 1, f: (x) => (toDate(x) ? toDate(x).getUTCMonth() + 1 : null), doc: "日付の月" },
  day: { n: 1, f: (x) => toDate(x)?.getUTCDate() ?? null, doc: "日付の日" },
  weekday: { n: 1, f: (x) => (toDate(x) ? WD[toDate(x).getUTCDay()] : null), doc: "曜日（日〜土）" },
  ym: { n: 1, f: (x) => (nul(x) ? null : String(x).slice(0, 7) || null), doc: "年月（2024-05）" },
  days: { n: 2, f: (a, b) => { const x = toDate(a), y = toDate(b); return x && y ? Math.round((x - y) / 864e5) : null; }, doc: "日数の差 days(後, 前)" },
  bin: { n: 2, f: (x, w) => (isNum(x) && w > 0 ? Math.floor(x / w) * w : null), doc: "幅 w で区切る（年代など）" },
});

/* ---------- 字句解析 ---------- */
function tokenize(src) {
  const t = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "[") {
      const j = src.indexOf("]", i);
      if (j < 0) throw new ExprError("「[」に対応する「]」がありません。");
      t.push({ k: "col", v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    if (c === '"' || c === "'" || c === "「") {
      const close = c === "「" ? "」" : c, j = src.indexOf(close, i + 1);
      if (j < 0) throw new ExprError("文字列の終わりの引用符がありません。");
      t.push({ k: "str", v: src.slice(i + 1, j) }); i = j + 1; continue;
    }
    const n = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (n) { t.push({ k: "num", v: Number(n[0]) }); i += n[0].length; continue; }
    const op = /^(<=|>=|<>|!=|==|&&|\|\||[-+*/%^(),<>=!])/.exec(src.slice(i));
    if (op) { t.push({ k: "op", v: op[0] }); i += op[0].length; continue; }
    const id = /^[\p{L}\p{N}_]+/u.exec(src.slice(i));
    if (id) { t.push({ k: "id", v: id[0] }); i += id[0].length; continue; }
    throw new ExprError(`使えない文字「${c}」があります。`);
  }
  return t;
}

/* ---------- 構文解析（優先順位つき再帰下降） → 評価関数 ---------- */
export function compile(src, columns) {
  const names = new Set(columns.map((c) => (typeof c === "string" ? c : c.name)));
  const toks = tokenize(String(src));
  if (!toks.length) throw new ExprError("式が空です。");
  let p = 0;
  const peek = () => toks[p], next = () => toks[p++];
  const isOp = (v) => peek()?.k === "op" && peek().v === v;
  const isWord = (w) => peek()?.k === "id" && peek().v.toLowerCase() === w;
  const used = new Set();

  const col = (name) => {
    if (!names.has(name)) throw new ExprError(`列「${name}」が見つかりません。`);
    used.add(name);
    return (r) => r[name];
  };
  function primary() {
    const t = next();
    if (!t) throw new ExprError("式が途中で終わっています。");
    if (t.k === "num") return () => t.v;
    if (t.k === "str") return () => t.v;
    if (t.k === "col") return col(t.v);
    if (t.k === "op" && t.v === "(") { const e = or(); expect(")"); return e; }
    if (t.k === "op" && (t.v === "-" || t.v === "+")) { const e = power(); return t.v === "-" ? (r) => { const v = e(r); return isNum(v) ? -v : null; } : e; }
    if (t.k === "id") {
      const w = t.v.toLowerCase();
      if (w === "true") return () => true;
      if (w === "false") return () => false;
      if (w === "null") return () => null;
      if (isOp("(") && Object.hasOwn(FUNCS, w)) {
        next();
        const args = [];
        if (!isOp(")")) { do args.push(or()); while (isOp(",") && next()); }
        expect(")");
        const F = FUNCS[w], [lo, hi] = Array.isArray(F.n) ? F.n : [F.n, F.n];
        if (args.length < lo || args.length > hi) throw new ExprError(`${w}() の引数の数が違います（${F.doc}）。`);
        if (w === "if") return (r) => { const c = args[0](r); return c && !nul(c) ? args[1](r) : args[2] ? args[2](r) : null; };
        return (r) => F.f(...args.map((a) => a(r)));
      }
      if (isOp("(")) throw new ExprError(`関数「${t.v}」はありません。`);
      return col(t.v);
    }
    throw new ExprError(`「${t.v}」の位置が正しくありません。`);
  }
  function expect(v) { const t = next(); if (!t || t.v !== v) throw new ExprError(`「${v}」が必要です。`); }
  function power() {
    const a = primary();
    if (isOp("^")) { next(); const b = unary(); return (r) => { const x = a(r), y = b(r); return isNum(x) && isNum(y) ? x ** y : null; }; }
    return a;
  }
  function unary() {
    if (isOp("!") || isWord("not")) { next(); const e = unary(); return (r) => { const v = e(r); return nul(v) ? null : !v; }; }
    return power();
  }
  const arith = (a, op, b) => (r) => {
    const x = a(r), y = b(r);
    if (op === "+" && (typeof x === "string" || typeof y === "string")) return nul(x) || nul(y) ? null : String(x) + String(y);
    if (!isNum(x) || !isNum(y)) return null;
    if (op === "+") return x + y;
    if (op === "-") return x - y;
    if (op === "*") return x * y;
    if (op === "/") return y === 0 ? null : x / y;
    return y === 0 ? null : x - y * Math.floor(x / y); // Excel の MOD と同じ（結果は割る数と同じ符号）
  };
  function term() {
    let a = unary();
    while (isOp("*") || isOp("/") || isOp("%")) { const op = next().v, b = unary(); a = arith(a, op, b); }
    return a;
  }
  function sum() {
    let a = term();
    while (isOp("+") || isOp("-")) { const op = next().v, b = term(); a = arith(a, op, b); }
    return a;
  }
  function cmp() {
    let a = sum();
    while (peek()?.k === "op" && ["=", "==", "!=", "<>", "<", "<=", ">", ">="].includes(peek().v)) {
      const op = next().v, b = sum(), A = a;
      a = (r) => {
        const x = A(r), y = b(r);
        if (nul(x) || nul(y)) return null;
        if (op === "=" || op === "==") return x == y; // eslint-disable-line eqeqeq
        if (op === "!=" || op === "<>") return x != y; // eslint-disable-line eqeqeq
        if (op === "<") return x < y;
        if (op === "<=") return x <= y;
        if (op === ">") return x > y;
        return x >= y;
      };
    }
    return a;
  }
  function and() {
    let a = cmp();
    while (isOp("&&") || isWord("and")) { next(); const b = cmp(), A = a; a = (r) => { const x = A(r); if (x === false) return false; const y = b(r); if (y === false) return false; return nul(x) || nul(y) ? null : !!(x && y); }; }
    return a;
  }
  function or() {
    let a = and();
    while (isOp("||") || isWord("or")) { next(); const b = and(), A = a; a = (r) => { const x = A(r); if (x === true) return true; const y = b(r); if (y === true) return true; return nul(x) || nul(y) ? null : !!(x || y); }; }
    return a;
  }
  const fn = or();
  if (p < toks.length) throw new ExprError(`「${toks[p].v}」の位置が正しくありません。`);
  return { fn, used: [...used] };
}

/** 式を全行に適用して新しい列を作る。真偽値は「はい／いいえ」のカテゴリにする */
export function evalColumn(src, columns, rows) {
  const { fn } = compile(src, columns);
  const vals = rows.map((r) => {
    const v = fn(r);
    if (typeof v === "boolean") return v ? "はい" : "いいえ";
    if (typeof v === "number" && !Number.isFinite(v)) return null;
    return v ?? null;
  });
  const present = vals.filter((v) => v != null);
  const type = present.length && present.every((v) => typeof v === "number") ? "num" : "cat";
  const out = type === "num" ? vals : vals.map((v) => (v == null ? null : String(v)));
  const col = { type };
  if (type === "cat") col.values = [...new Set(out.filter((v) => v != null))].sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));
  return { values: out, column: col };
}
