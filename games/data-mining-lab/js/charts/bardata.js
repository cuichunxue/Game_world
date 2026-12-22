// charts/bardata.js — 棒・折れ線グラフ用の集計（画面に依存しない）
import { fmt, MAX_SERIES } from "../util.js";
import { AGGS, NA_KEY } from "../agg.js";
import { shareOf } from "../measure.js";

/** 足し合わせて意味のある列か（生産数・売上は合計、温度・単価・率は平均で見る） */
const additive = (n) => /(数|数量|量|額|高|売上|件|費|代金)([（(].*)?$/.test(n) && !/(回転数|係数|指数|点数|日数|歳|率|単価|平均)/.test(n);

/** 「おまかせ」の項目を、データに合わせて決める：日付があれば推移、当てたい列や率があればその値 */
export function autoBar(d, params) {
  const p = { ...params }, has = (n) => d.columns.some((c) => c.name === n), nums = d.columns.filter((c) => c.type === "num").map((c) => c.name);
  if (!has(p.x)) p.x = d.columns.find((c) => c.date)?.name || d.columns.find((c) => c.type === "cat" && !c.ignore)?.name || d.columns[0].name;
  const share = shareOf(d), xd = d.columns.find((c) => c.name === p.x);
  if (!p.fn) {
    const t = d.columns.find((c) => c.name === d.target);
    let y = t?.type === "num" && t.name !== p.x ? t.name : "";
    if (!y && !t && !share) { // 件数がどの項目も同じ（1行＝1日の表など）なら、件数のグラフは何も語らないので、数値の列を出す
      const m = new Map();
      for (const r of d.rows) m.set(r[p.x], (m.get(r[p.x]) || 0) + 1);
      if (m.size > 1 && new Set(m.values()).size === 1) y = d.columns.find((c) => c.type === "num" && !c.ignore && c.name !== p.x)?.name || "";
    }
    p.fn = share && p.x !== d.target ? "share" : y ? (additive(y) ? "sum" : "mean") : "count";
    if (y) p.y = y;
  }
  if (p.fn === "share" && !share) p.fn = "count";
  if (p.fn !== "count" && p.fn !== "share" && !nums.includes(p.y)) p.y = nums.find((n) => n !== p.x) || "";
  if (p.fn !== "count" && p.fn !== "share" && !p.y) p.fn = "count";
  if (p.group && !has(p.group)) p.group = "";
  if (!p.kind) p.kind = xd.date ? "line" : "bar";
  p.share = share;
  return p;
}
/** グラフの縦軸の名前 */
export const barLabel = (p) => (p.fn === "count" ? "件数" : p.fn === "share" ? `${p.share.name}（%）` : `${p.y}の${AGGS[p.fn].ja}`);

/** 集計してグラフ用の形に */
export function barData(d, p, selected) {
  const xdef = d.columns.find((c) => c.name === p.x);
  if (!xdef) return null;
  let keyOf = (r) => (r[p.x] == null ? NA_KEY : r[p.x]);
  // 数値の横軸で値の種類が多いときは区間に分ける
  if (xdef.type === "num") {
    const vals = d.rows.map((r) => r[p.x]).filter(Number.isFinite);
    const uniq = new Set(vals);
    if (uniq.size > 30) {
      let lo = Infinity, hi = -Infinity;
      for (const v of vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
      const B = 20, w = (hi - lo) / B || 1;
      keyOf = (r) => { const v = r[p.x]; if (!Number.isFinite(v)) return NA_KEY; const b = Math.min(B - 1, Math.floor((v - lo) / w)); return `${fmt(lo + b * w)}〜${fmt(lo + (b + 1) * w)}`; };
      keyOf.order = (k) => (k === NA_KEY ? Infinity : parseFloat(k));
    }
  }
  const gdef = p.group && p.group !== p.x ? d.columns.find((c) => c.name === p.group) : null;
  const gkey = (r) => (gdef ? (r[gdef.name] == null ? NA_KEY : String(r[gdef.name])) : "値");
  const cells = new Map(), catSet = new Map(), grpSet = new Set();
  for (const r of d.rows) {
    const c = keyOf(r), g = gkey(r);
    catSet.set(c, (catSet.get(c) || 0) + 1);
    grpSet.add(g);
    const k = c + "\u0000" + g;
    let cell = cells.get(k);
    if (!cell) cells.set(k, (cell = { rows: [] }));
    cell.rows.push(r);
  }
  const q = p.fn === "share" ? p.share || shareOf(d) : null; // 割合は、行ごとの率の平均ではなく「合計÷合計」
  const fn = q ? "share" : AGGS[p.fn] ? p.fn : "count";
  const share = (rows) => { let n = 0, k = 0; for (const r of rows) { const m = q.n(r); if (m > 0) { n += m; k += q.k(r); } } return n ? (k / n) * 100 : null; };
  const val = (rows) => q ? share(rows) : AGGS[fn].f(rows.map((r) => (fn === "count" ? 1 : r[p.y])));
  let cats = [...catSet.keys()];
  const total = (c) => val([...grpSet].flatMap((g) => cells.get(c + "\u0000" + g)?.rows || []));
  const numeric = xdef.type === "num" || xdef.date || keyOf.order;
  const ord = keyOf.order || ((k) => k);
  if (p.sort === "desc" || p.sort === "asc") { const t = new Map(cats.map((c) => [c, total(c) ?? -Infinity])); cats.sort((a, b) => (p.sort === "desc" ? t.get(b) - t.get(a) : t.get(a) - t.get(b))); }
  else cats.sort((a, b) => (a === NA_KEY ? 1 : b === NA_KEY ? -1 : numeric && typeof ord(a) === "number" ? ord(a) - ord(b) : String(a).localeCompare(String(b), "ja", { numeric: true })));
  let other = null;
  // 日付・年月・数値の順に並べるときは、途中の項目を抜いて「その他」にまとめない（推移を読み違えるため）
  const timeLike = numeric || cats.every((c) => c === NA_KEY || /^\d{4}\s*[-/年.]\s*\d{1,2}/.test(String(c)));
  if (cats.length > p.top && !(p.sort === "label" && timeLike) && !(p.kind === "line" || p.kind === "area") && !keyOf.order) {
    const keep = p.sort === "label" ? [...cats].sort((a, b) => (total(b) ?? 0) - (total(a) ?? 0)).slice(0, p.top) : cats.slice(0, p.top);
    const ks = new Set(keep);
    other = cats.filter((c) => !ks.has(c));
    cats = cats.filter((c) => ks.has(c));
  }
  const go = new Map((gdef?.values || []).map((v, i) => [String(v), i])); // 色が他のグラフとそろうよう、列に決まった順番があれば従う
  let groups = [...grpSet].sort((a, b) => (a === NA_KEY ? 1 : b === NA_KEY ? -1 : go.has(a) && go.has(b) ? go.get(a) - go.get(b) : a.localeCompare(b, "ja", { numeric: true })));
  // 系列の色は 8 色まで（色を巡回させない）。多いときは行数の多い 7 系列を残し、残りを「その他」にまとめる
  let restGroups = null;
  if (groups.length > MAX_SERIES) {
    const size = (g) => cats.reduce((a, c) => a + (cells.get(c + "\u0000" + g)?.rows.length || 0), 0);
    const keep = new Set([...groups].sort((a, b) => size(b) - size(a)).slice(0, MAX_SERIES - 1));
    restGroups = groups.filter((g) => !keep.has(g));
    groups = [...groups.filter((g) => keep.has(g)), "__restg"];
  }
  const cellRows = (c, g) => (g === "__restg" ? restGroups.flatMap((x) => cells.get(c + "\u0000" + x)?.rows || []) : cells.get(c + "\u0000" + g)?.rows || []);
  const series = groups.map((g) => ({
    name: g === "__restg" ? `その他（${restGroups.length}種類）` : gdef ? g : q ? q.name : barLabel({ ...p, fn }),
    other: g === "__restg",
    values: [...cats, ...(other ? ["__other"] : [])].map((c) => {
      const rows = c === "__other" ? other.flatMap((o) => cellRows(o, g)) : cellRows(c, g);
      const ids = rows.map((r) => r._id);
      return { v: rows.length ? val(rows) : null, ids, sel: selected ? ids.filter((i) => selected.has(i)).length : 0 };
    }),
  }));
  return { cats: [...cats.map(String), ...(other ? [`その他（${other.length}種類）`] : [])], series, fn, unit: q ? "%" : "" };
}
