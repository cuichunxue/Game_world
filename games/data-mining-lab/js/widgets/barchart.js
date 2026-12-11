// widgets/barchart.js — 棒・折れ線グラフ：カテゴリや年月ごとに件数・合計・平均などを集計して描く
// 棒をクリックするとその行が選ばれ、他のビューで光る（LK）。系列（色分け）・積み上げ・並べ替え・上位 N 件に対応
import { register } from "../registry.js";
import { h, esc, fmt, rafThrottle, MAX_SERIES } from "../util.js";
import { AGGS, NA_KEY } from "../agg.js";
import { renderBar } from "../charts/bar.js";
import { viewRows, store, bus } from "../store.js";
import { selectionOut, emptyView, colOpts, SELECT_HINT } from "./_shared.js";
import { layout, select, seg, toggle, slider } from "../ui.js";
import { saveCSV } from "../export.js";

const FNS = ["count", "sum", "mean", "median", "min", "max"];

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
  if (cats.length > p.top && !(p.kind === "line" || p.kind === "area") && !keyOf.order) {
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

register({
  type: "barchart", name: "棒・折れ線グラフ", category: "viz", icon: "📶", help: "集計",
  desc: "カテゴリや年月ごとに件数・合計・平均を集計してグラフにします。棒をクリックすると、その行が他のビューで光ります。",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Selection", type: "Selection" }],
  params: { x: "", fn: "count", y: "", group: "", kind: "bar", stack: false, sort: "label", top: 20, showValues: false },
  panelSize: [820, 520],
  run(inp, _, node) { return { Selection: selectionOut(node, inp.Data) }; },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const hint = h("p", { class: "pn-hint" }), box = h("div", { class: "pn-chart barbox" });
    view.append(hint, box);
    const P = () => api.params;
    const fx = select({ label: "横軸（項目）", options: [], value: "", onChange: (v) => api.set({ x: v }) });
    const ffn = select({ label: "集計方法", value: P().fn, options: FNS.map((k) => ({ value: k, label: AGGS[k].ja })), onChange: (v) => api.set({ fn: v }) });
    const fy = select({ label: "集計する値", options: [], value: "", onChange: (v) => api.set({ y: v }) });
    const fg = select({ label: "色分け（系列）", options: [], value: "", onChange: (v) => api.set({ group: v }) });
    controls.append(fx, ffn, fy, fg,
      seg({ label: "グラフの種類", value: P().kind, options: [{ value: "bar", label: "棒" }, { value: "hbar", label: "横棒" }, { value: "line", label: "折れ線" }, { value: "area", label: "面" }], onChange: (v) => api.set({ kind: v }) }),
      seg({ label: "並べ方", value: P().sort, options: [{ value: "label", label: "項目順" }, { value: "desc", label: "大きい順" }, { value: "asc", label: "小さい順" }], onChange: (v) => api.set({ sort: v }) }),
      toggle({ label: "積み上げ", value: P().stack, onChange: (v) => api.set({ stack: v }) }),
      toggle({ label: "値を表示", value: P().showValues, onChange: (v) => api.set({ showValues: v }) }),
      slider({ label: "表示する項目の数（残りは「その他」）", min: 3, max: 60, value: P().top, onInput: (v) => api.set({ top: v }, "debounce") }));
    let last = null;
    const resolve = (d) => {
      const p = { ...P() };
      const names = d.columns.map((c) => c.name), nums = d.columns.filter((c) => c.type === "num").map((c) => c.name);
      if (!names.includes(p.x)) p.x = d.columns.find((c) => c.date)?.name || d.columns.find((c) => c.type === "cat" && !c.ignore)?.name || names[0];
      if (p.fn !== "count" && !nums.includes(p.y)) p.y = nums.find((n) => n !== p.x) || "";
      if (p.fn !== "count" && !p.y) p.fn = "count";
      if (p.group && !names.includes(p.group)) p.group = "";
      fx.set(colOpts(names), p.x);
      fy.set(colOpts(nums, "—"), p.y); fy.input.disabled = p.fn === "count";
      fg.set(colOpts(names.filter((n) => n !== p.x && (d.columns.find((c) => c.name === n).type === "cat")), "なし"), p.group);
      return p;
    };
    function draw() {
      const d = api.inputs.Data;
      if (!d) { last = null; return emptyView(box); }
      const p = resolve(d);
      const rows = viewRows(d.rows, api.node.id);
      const sel = store.selected.size ? store.selected : null;
      const bd = barData({ ...d, rows }, p, sel);
      if (!bd || !bd.cats.length) { last = null; return emptyView(box, "表示できる値がありません。"); }
      last = { bd, p };
      renderBar(box, {
        ...bd, kind: p.kind, stack: p.stack, showValues: p.showValues, title: `${p.x}ごとの${bd.series[0].name}`,
        yLabel: p.fn === "count" ? "件数" : `${p.y}の${AGGS[p.fn].ja}`,
        onBar(i, k, e) {
          const ids = (k == null ? bd.series.flatMap((s) => s.values[i].ids) : bd.series[k].values[i].ids);
          api.selectRows(ids, e, d);
          bus.emit("toast", { msg: `「${bd.cats[i]}」${k != null ? `／${bd.series[k].name}` : ""}の ${ids.length.toLocaleString()}件を選びました。` });
        },
      });
      hint.innerHTML = `${SELECT_HINT}　${rows.length.toLocaleString()}行を集計${rows !== d.rows ? "（他のビューで絞り込み中）" : ""}`;
    }
    const redraw = rafThrottle(draw);
    api.on("selection", redraw);
    api.on("filter", redraw);
    let sz = "";
    const ro = new ResizeObserver(() => { const k = Math.round(box.clientWidth / 4) + "x" + Math.round(box.clientHeight / 4); if (k !== sz) { sz = k; redraw(); } });
    ro.observe(box);
    return {
      update: draw,
      canExport: () => !!last,
      exportCSV() {
        const { bd, p } = last;
        saveCSV(`${p.x}ごとの集計`, [p.x, ...bd.series.map((s) => s.name)], bd.cats.map((c, i) => [c, ...bd.series.map((s) => s.values[i].v)]));
      },
      destroy: () => ro.disconnect(),
    };
  },
});
export { esc };
