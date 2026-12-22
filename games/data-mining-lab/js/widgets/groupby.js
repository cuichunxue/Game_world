// widgets/groupby.js — 集計：グループごとの件数・合計・平均など（グループ集計）と、行×列のクロス集計（ピボット）
// 集計表の行をクリックすると、その行のもとになったデータが他のビューで光る（連動）
import { flagAsNum } from "../csv.js";
import { register, UserError } from "../registry.js";
import { h, esc, fmt } from "../util.js";
import { groupBy, pivot, AGGS } from "../agg.js";
import { idBase, emptyView, colOpts, dataBadge, selectionOut } from "./_shared.js";
import { createTable } from "../charts/table.js";
import { layout, select, seg, toggle, note } from "../ui.js";
import { viewRows } from "../store.js";
import { saveDataCSV } from "../export.js";

const fnOpts = (type) => Object.entries(AGGS).filter(([, a]) => type === "num" || a.any).map(([k, a]) => ({ value: k, label: a.ja }));

register({
  type: "groupby", name: "集計（ピボット）", category: "agg", icon: "🧾", help: "集計",
  desc: "グループごとの件数・合計・平均などを計算します。ピボットにすると「店舗 × 月」のようなクロス集計表になります。",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data", label: "集計表" }, { name: "Selection", type: "Selection" }],
  params: { mode: "group", keys: [], specs: [{ col: "", fn: "count" }], rowKey: "", colKey: "", valCol: "", valFn: "count", totals: true },
  panelSize: [780, 520],
  run(inp, p, node) {
    const d = flagAsNum(inp.Data);
    const has = (c) => d.columns.some((x) => x.name === c);
    let t;
    if (p.mode === "pivot") {
      const rowKey = has(p.rowKey) ? p.rowKey : d.columns.find((c) => c.type === "cat")?.name;
      const colKey = has(p.colKey) ? p.colKey : null;
      if (!rowKey || !colKey) throw new UserError("ピボットの「行」と「列」にする列を選んでください。");
      if (rowKey === colKey) throw new UserError("「行」と「列」には別の列を選んでください。");
      const fn = AGGS[p.valFn] ? p.valFn : "count";
      if (fn !== "count" && !has(p.valCol)) throw new UserError("集計する値の列を選んでください。");
      t = pivot(d.rows, rowKey, colKey, { col: p.valCol, fn }, { totals: p.totals });
    } else {
      const keys = p.keys.filter(has);
      const specs = p.specs.filter((s) => AGGS[s.fn] && (s.fn === "count" || has(s.col)));
      if (!specs.length) throw new UserError("集計の内容（件数・合計など）を1つ以上選んでください。");
      for (const s of specs) if (!AGGS[s.fn].any && d.columns.find((c) => c.name === s.col)?.type !== "num") throw new UserError(`「${s.col}」は数値の列ではないので「${AGGS[s.fn].ja}」は計算できません（件数・ユニーク数・最頻値なら使えます）。`);
      t = groupBy(d.rows, keys, specs, d.columns);
    }
    const base = idBase(node);
    const rows = t.rows.map((r, i) => ({ ...r, _id: base + i }));
    node.state.badge = `${rows.length}行`;
    return { Data: { name: `${d.name || "データ"}の集計`, columns: t.columns, rows, target: null, aggregated: true }, Selection: selectionOut(node, inp.Data) };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const form = h("div", { class: "agg-form" });
    const hint = h("p", { class: "pn-hint" });
    const box = h("div", { class: "pn-fill" });
    controls.append(form);
    view.append(hint, box);
    let table = null, lastCols = "";

    function buildForm() {
      const d = flagAsNum(api.inputs.Data);
      form.innerHTML = "";
      if (!d) return;
      const P = api.params, names = d.columns.map((c) => c.name), typeOf = (c) => d.columns.find((x) => x.name === c)?.type;
      form.append(seg({ label: "集計の形", value: P.mode, options: [{ value: "group", label: "グループ集計" }, { value: "pivot", label: "ピボット（クロス集計）" }], onChange: (v) => api.set({ mode: v }) }));
      if (P.mode === "pivot") {
        const catLike = d.columns.filter((c) => c.type === "cat" || c.date).map((c) => c.name);
        form.append(
          select({ label: "行（縦に並べる）", value: P.rowKey, options: colOpts(names, "選んでください"), onChange: (v) => api.set({ rowKey: v }) }),
          select({ label: "列（横に並べる）", value: P.colKey, options: colOpts(catLike.length ? catLike : names, "選んでください"), onChange: (v) => api.set({ colKey: v }) }),
          select({ label: "集計方法", value: P.valFn, options: Object.entries(AGGS).map(([k, a]) => ({ value: k, label: a.ja })), onChange: (v) => api.set({ valFn: v }) }),
          P.valFn !== "count" ? select({ label: "集計する値", value: P.valCol, options: colOpts(AGGS[P.valFn]?.any ? names : names.filter((n) => typeOf(n) === "num"), "選んでください"), onChange: (v) => api.set({ valCol: v }) }) : "",
          toggle({ label: "合計の行と列を付ける", value: P.totals, onChange: (v) => api.set({ totals: v }) }),
        );
        return;
      }
      // グループ集計：グループにする列（最大3つ）と、集計の一覧
      const keys = [...P.keys.filter((k) => names.includes(k)), ""].slice(0, 3);
      keys.forEach((k, i) => form.append(select({
        label: i === 0 ? "グループにする列" : `さらに分ける列 ${i + 1}`, value: k, options: colOpts(names, i === 0 ? "（全体で集計）" : "なし"),
        onChange: (v) => { const ks = [...P.keys.filter((x) => names.includes(x))]; if (v) ks[i] = v; else ks.splice(i); api.set({ keys: [...new Set(ks.filter(Boolean))] }); },
      })));
      const list = h("div", { class: "agg-specs" }, h("span", { class: "f-label" }, "集計する内容"));
      P.specs.forEach((s, i) => {
        const fn = h("select", { "aria-label": "集計方法" }, ...fnOpts(s.fn === "count" || !s.col ? "num" : typeOf(s.col)).map((o) => h("option", { value: o.value, selected: o.value === s.fn || null }, o.label)));
        const col = h("select", { "aria-label": "集計する列", disabled: s.fn === "count" || null }, h("option", { value: "" }, s.fn === "count" ? "（行を数える）" : "列を選ぶ"), ...names.map((n) => h("option", { value: n, selected: n === s.col || null }, n)));
        const del = h("button", { type: "button", class: "mini-btn", "aria-label": "この集計を消す", title: "消す" }, "×");
        const upd = (patch) => { const sp = P.specs.map((x, j) => (j === i ? { ...x, ...patch } : x)); api.set({ specs: sp }); };
        fn.addEventListener("change", () => upd({ fn: fn.value }));
        col.addEventListener("change", () => upd({ col: col.value }));
        del.addEventListener("click", () => api.set({ specs: P.specs.filter((_, j) => j !== i) }));
        list.append(h("div", { class: "agg-row" }, fn, col, del));
      });
      const add = h("button", { type: "button", class: "mini-btn" }, "＋ 集計を追加");
      add.addEventListener("click", () => { const num = names.find((n) => typeOf(n) === "num" && n !== d.target) || ""; api.set({ specs: [...P.specs, { col: num, fn: num ? "sum" : "count" }] }); });
      list.append(add);
      form.append(list, note("例：店舗ごとの「売上の合計」「客数の平均」。結果の行をクリックすると、もとのデータが他のグラフや表で光ります。"));
    }

    return {
      update() {
        const d = flagAsNum(api.inputs.Data), out = api.outputs.Data;
        const sig = d ? d.columns.map((c) => c.name + c.type).join() + JSON.stringify(api.params) : "";
        if (sig !== lastCols) { lastCols = sig; buildForm(); }
        if (!d || !out) { table?.destroy(); table = null; box.innerHTML = ""; emptyView(box, api.node.message || undefined); hint.textContent = ""; return; }
        if (!table) {
          box.innerHTML = "";
          table = createTable(box, {
            nodeId: api.node.id,
            onSelect: (ids, e) => {
              const set = new Set(ids || []), src = [];
              for (const r of api.outputs.Data.rows) if (set.has(r._id)) for (const id of r._src) src.push(id);
              api.selectRows(src.length ? src : null, e, api.inputs.Data);
            },
          });
        }
        table.setData(out);
        hint.innerHTML = `元データ ${dataBadge({ ...d, rows: viewRows(d.rows, api.node.id) })} → 集計表 <b>${out.rows.length.toLocaleString()}行</b>　行をクリックすると元のデータを選びます`;
      },
      canExport: () => !!api.outputs.Data,
      exportCSV: () => saveDataCSV(api.outputs.Data.name, api.outputs.Data),
      destroy: () => table?.destroy(),
    };
  },
});
export { fmt, esc };
