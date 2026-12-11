// agg.js — 集計（グループ集計・ピボット）と行の絞り込み。DOM に依存しない（テスト・Worker からも使える）
import { parseNum } from "./csv.js";

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const NA_KEY = "（欠損）";

/** 集計関数（数値以外の列で使えるのは件数・ユニーク数・最頻値） */
export const AGGS = {
  count: { ja: "件数", any: true, f: (v) => v.length },
  nonnull: { ja: "件数（欠損除く）", any: true, f: (v) => v.filter((x) => x != null).length },
  nunique: { ja: "ユニーク数", any: true, f: (v) => new Set(v.filter((x) => x != null)).size },
  mode: { ja: "最頻値", any: true, f: (v) => { const m = new Map(); let best = null, bc = 0; for (const x of v) { if (x == null) continue; const c = (m.get(x) || 0) + 1; m.set(x, c); if (c > bc) { bc = c; best = x; } } return best; } },
  sum: { ja: "合計", f: (v) => { let s = 0, n = 0; for (const x of v) if (isNum(x)) { s += x; n++; } return n ? s : null; } },
  mean: { ja: "平均", f: (v) => { let s = 0, n = 0; for (const x of v) if (isNum(x)) { s += x; n++; } return n ? s / n : null; } },
  median: { ja: "中央値", f: (v) => quant(v, 0.5) },
  min: { ja: "最小", f: (v) => { let m = null; for (const x of v) if (isNum(x) && (m == null || x < m)) m = x; return m; } },
  max: { ja: "最大", f: (v) => { let m = null; for (const x of v) if (isNum(x) && (m == null || x > m)) m = x; return m; } },
  std: { ja: "標準偏差", f: (v) => { const a = v.filter(isNum); if (a.length < 2) return null; const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); } },
  p25: { ja: "第1四分位", f: (v) => quant(v, 0.25) },
  p75: { ja: "第3四分位", f: (v) => quant(v, 0.75) },
};
function quant(v, q) {
  const a = v.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
export const aggLabel = (spec) => (spec.fn === "count" ? "件数" : `${spec.col}の${AGGS[spec.fn].ja}`);

const keyOf = (v) => (v == null ? NA_KEY : v);
const cmpKey = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "ja", { numeric: true }));

/**
 * グループ集計
 * @param rows 行
 * @param keys グループにする列名の配列（空なら全体で1行）
 * @param specs [{ col, fn }]（fn は AGGS のキー）
 * @returns { columns:[{name,type}], rows:[{...キー, ...集計値, _src:[行ID]}] }
 */
export function groupBy(rows, keys, specs, srcColumns = []) {
  const groups = new Map();
  for (const r of rows) {
    const kv = keys.map((k) => keyOf(r[k]));
    const key = JSON.stringify(kv);
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { kv, rows: [] }));
    g.rows.push(r);
  }
  const out = [];
  for (const g of groups.values()) {
    const o = { _src: g.rows.map((r) => r._id) };
    keys.forEach((k, i) => (o[k] = g.kv[i]));
    for (const s of specs) o[aggLabel(s)] = AGGS[s.fn].f(g.rows.map((r) => (s.fn === "count" ? 1 : r[s.col])));
    out.push(o);
  }
  // 並び順：カテゴリ列に決まった順番（values）があればそれに従い、なければ自然な順。欠損は最後
  const orders = keys.map((k) => { const sc = srcColumns.find((c) => c.name === k); return sc?.values && !sc.date ? new Map(sc.values.map((v, i) => [v, i])) : null; });
  const cmpBy = (o, a, b) => (a === NA_KEY ? (b === NA_KEY ? 0 : 1) : b === NA_KEY ? -1 : o && o.has(a) && o.has(b) ? o.get(a) - o.get(b) : cmpKey(a, b));
  out.sort((a, b) => { for (let i = 0; i < keys.length; i++) { const c = cmpBy(orders[i], a[keys[i]], b[keys[i]]); if (c) return c; } return 0; });
  const columns = [
    ...keys.map((k) => { const sc = srcColumns.find((c) => c.name === k); return sc?.type === "num" ? { name: k, type: "num" } : { name: k, type: "cat", values: [...new Set(out.map((o) => String(o[k])))] }; }),
    ...specs.map((s) => {
      const name = aggLabel(s), vals = out.map((o) => o[name]);
      return vals.every((v) => v == null || isNum(v)) ? { name, type: "num" } : { name, type: "cat", values: [...new Set(vals.filter((v) => v != null).map(String))] };
    }),
  ];
  for (const c of columns) if (c.type === "cat") for (const o of out) if (o[c.name] != null) o[c.name] = String(o[c.name]);
  return { columns, rows: out };
}

/**
 * ピボット（クロス集計）：行キー × 列キー → 集計値。合計の行・列も付ける（合計は元データから集計し直すので平均でも正しい）
 */
export function pivot(rows, rowKey, colKey, spec, { totals = true, maxCols = 50 } = {}) {
  const colVals = [...new Set(rows.map((r) => keyOf(r[colKey])))].sort(cmpKey);
  if (colVals.length > maxCols) throw Object.assign(new Error(`列にする「${colKey}」の種類が多すぎます（${colVals.length}種類。${maxCols}まで）。`), { name: "UserError" });
  const f = AGGS[spec.fn].f, pick = (rs) => rs.map((r) => (spec.fn === "count" ? 1 : r[spec.col]));
  const byRow = new Map();
  for (const r of rows) {
    const rk = keyOf(r[rowKey]);
    if (!byRow.has(rk)) byRow.set(rk, new Map());
    const m = byRow.get(rk), ck = keyOf(r[colKey]);
    if (!m.has(ck)) m.set(ck, []);
    m.get(ck).push(r);
  }
  const rk = [...byRow.keys()].sort(cmpKey);
  const out = rk.map((k) => {
    const m = byRow.get(k), o = { [rowKey]: String(k), _src: [] };
    for (const cv of colVals) { const rs = m.get(cv) || []; o[String(cv)] = rs.length ? f(pick(rs)) : null; }
    for (const rs of m.values()) for (const r of rs) o._src.push(r._id);
    if (totals) o["合計"] = f(pick([...m.values()].flat()));
    return o;
  });
  if (totals) {
    const t = { [rowKey]: "合計", _src: rows.map((r) => r._id), _total: true };
    for (const cv of colVals) t[String(cv)] = f(pick(rows.filter((r) => keyOf(r[colKey]) === cv)));
    t["合計"] = f(pick(rows));
    out.push(t);
  }
  const valCols = [...colVals.map(String), ...(totals ? ["合計"] : [])];
  const numeric = out.every((o) => valCols.every((c) => o[c] == null || isNum(o[c])));
  return {
    columns: [{ name: rowKey, type: "cat", values: out.map((o) => o[rowKey]) }, ...valCols.map((name) => (numeric ? { name, type: "num" } : { name, type: "cat", values: [] }))],
    rows: out,
  };
}

/* ---------- 行の絞り込み ---------- */
export const OPS = {
  eq: { ja: "＝", f: (x, v, num) => (num ? x === v : String(x) === String(v)) },
  ne: { ja: "≠", f: (x, v, num) => (num ? x !== v : String(x) !== String(v)) },
  gt: { ja: "＞", numOnly: true, f: (x, v) => x > v },
  ge: { ja: "≧", numOnly: true, f: (x, v) => x >= v },
  lt: { ja: "＜", numOnly: true, f: (x, v) => x < v },
  le: { ja: "≦", numOnly: true, f: (x, v) => x <= v },
  between: { ja: "〜の間", numOnly: true, two: true, f: (x, v, _, v2) => x >= Math.min(v, v2) && x <= Math.max(v, v2) },
  in: { ja: "いずれか", f: (x, v) => String(v).split(/[,、]/).map((s) => s.trim()).includes(String(x)) },
  contains: { ja: "を含む", strOnly: true, f: (x, v) => String(x).includes(String(v)) },
  notcontains: { ja: "を含まない", strOnly: true, f: (x, v) => !String(x).includes(String(v)) },
  starts: { ja: "で始まる", strOnly: true, f: (x, v) => String(x).startsWith(String(v)) },
  isna: { ja: "が欠損", nullary: true },
  notna: { ja: "が欠損でない", nullary: true },
};

/** 条件 [{col, op, value, value2}] を AND/OR でまとめて判定する関数を返す */
export function makeFilter(conds, mode, columns) {
  const tests = conds.filter((c) => c.col && OPS[c.op]).map((c) => {
    const colDef = columns.find((x) => x.name === c.col);
    if (!colDef) throw Object.assign(new Error(`列「${c.col}」がありません。`), { name: "UserError" });
    const num = colDef.type === "num", op = OPS[c.op];
    if (c.op === "isna") return (r) => r[c.col] == null;
    if (c.op === "notna") return (r) => r[c.col] != null;
    const v = num && c.op !== "in" && !op.strOnly ? parseNum(c.value) : c.value, v2 = num ? parseNum(c.value2) : c.value2;
    if (num && !op.strOnly && c.op !== "in" && (!Number.isFinite(v) || (op.two && !Number.isFinite(v2)))) throw Object.assign(new Error(`「${c.col}」の条件の値「${c.value ?? ""}」が数値ではありません。`), { name: "UserError" });
    return (r) => { const x = r[c.col]; return x != null && op.f(x, v, num, v2); };
  });
  if (!tests.length) return () => true;
  return mode === "or" ? (r) => tests.some((t) => t(r)) : (r) => tests.every((t) => t(r));
}
