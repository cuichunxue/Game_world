// charts/bardata.js — 棒・折れ線グラフ用の集計（画面に依存しない）
import { fmt, MAX_SERIES } from "../util.js";
import { AGGS, NA_KEY } from "../agg.js";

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
  const fn = AGGS[p.fn] ? p.fn : "count";
  const val = (rows) => AGGS[fn].f(rows.map((r) => (fn === "count" ? 1 : r[p.y])));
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
  let groups = [...grpSet].sort((a, b) => (a === NA_KEY ? 1 : b === NA_KEY ? -1 : a.localeCompare(b, "ja", { numeric: true })));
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
    name: g === "__restg" ? `その他（${restGroups.length}種類）` : gdef ? g : fn === "count" ? "件数" : `${p.y}の${AGGS[fn].ja}`,
    other: g === "__restg",
    values: [...cats, ...(other ? ["__other"] : [])].map((c) => {
      const rows = c === "__other" ? other.flatMap((o) => cellRows(o, g)) : cellRows(c, g);
      const ids = rows.map((r) => r._id);
      return { v: rows.length ? val(rows) : null, ids, sel: selected ? ids.filter((i) => selected.has(i)).length : 0 };
    }),
  }));
  return { cats: [...cats.map(String), ...(other ? [`その他（${other.length}種類）`] : [])], series, fn };
}
