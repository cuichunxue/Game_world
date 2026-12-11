// widgets/scatter.js — Scatter Plot：軸・色・サイズを列で指定、範囲選択（LK-02, LK-06, LK-08〜LK-11）
import { register } from "../registry.js";
import { bus, viewRows, isFiltered, store } from "../store.js";
import { h, colorScale, toast } from "../util.js";
import { engine } from "../engine.js";
import { openPanel } from "../panel.js";
import { createScatter } from "../charts/scatter.js";
import { selectionOut, emptyView, numCols, colOpts, pickDefault, SELECT_HINT } from "./_shared.js";
import { layout, select } from "../ui.js";

function axes(d, p) {
  const nums = numCols(d).filter((n) => n !== d.target);
  const all = d.columns.map((c) => c.name);
  const x = all.includes(p.x) ? p.x : pickDefault(nums, [], []);
  const y = all.includes(p.y) ? p.y : pickDefault(nums, [], [x]);
  const color = p.color === "__target" ? d.target || "" : all.includes(p.color) ? p.color : "";
  const size = all.includes(p.size) ? p.size : "";
  return { x, y, color, size };
}

register({
  type: "scatter", name: "Scatter Plot", category: "viz", icon: "✨",
  desc: "2つの列の関係を点で見ます。ドラッグで囲むと選択、ホイールでズーム。",
  help: "相関",
  inputs: [{ name: "Data", type: "Data" }, { name: "Selection", type: "Selection", optional: true, label: "部分集合" }],
  outputs: [{ name: "Selection", type: "Selection" }],
  params: { x: "", y: "", color: "__target", size: "" },
  panelSize: [640, 520],
  run(inp, _, node) {
    node.state.badge = node.state.sel ? `${node.state.sel.size}件選択` : "";
    return { Selection: selectionOut(node, inp.Data) };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const hint = h("p", { class: "pn-hint" });
    const chartBox = h("div", { class: "pn-chart" });
    view.append(hint, chartBox);
    const fx = select({ label: "X 軸", options: [], value: "", onChange: (v) => api.set({ x: v }) });
    const fy = select({ label: "Y 軸", options: [], value: "", onChange: (v) => api.set({ y: v }) });
    const fc = select({ label: "色分け（形も変わる）", options: [], value: "", onChange: (v) => api.set({ color: v }) });
    const fs = select({ label: "点の大きさ", options: [], value: "", onChange: (v) => api.set({ size: v }) });
    const swap = h("button", { type: "button", class: "mini-btn", onclick: () => { const a = axes(api.inputs.Data, api.params); api.set({ x: a.y, y: a.x }); } }, "⇄ X と Y を入れ替え");
    controls.append(fx, fy, swap, fc, fs);
    let chart = null;
    const update = () => {
      const d = api.inputs.Data;
      if (!d) { chart?.destroy(); chart = null; chartBox.innerHTML = ""; emptyView(chartBox); return; }
      const a = axes(d, api.params), names = d.columns.map((c) => c.name);
      fx.set(colOpts(names), a.x); fy.set(colOpts(names), a.y);
      fc.set(colOpts(names, "なし"), a.color); fs.set(colOpts(numCols(d), "同じ大きさ"), a.size);
      if (!chart) {
        chartBox.innerHTML = "";
        chart = createScatter(chartBox, {
          nodeId: api.node.id,
          onSelect: (ids, e) => api.selectRows(ids, e, d.rows === api.inputs.Data?.rows ? api.inputs.Data : d),
          onZoom: (ids, label) => api.filter(ids, label),
        });
      }
      const rows = viewRows(d.rows, api.node.id);
      chart.setData({ rows, columns: d.columns, x: a.x, y: a.y, colorCol: a.color, sizeCol: a.size, scale: colorScale(d, a.color), subset: api.inputs.Selection ? new Set(api.inputs.Selection.rows.map((r) => r._id)) : null });
      hint.innerHTML = `${SELECT_HINT}　ホイール：ズーム（表も表示範囲に絞り込み）${isFiltered(d.rows, api.node.id) ? `<br><b class="warn">🔎 絞り込み中：${store.filter.label}（${rows.length}件）</b>` : ""}`;
    };
    api.on("filter", ({ source }) => { if (source !== api.node.id) update(); });
    return { update, destroy: () => chart?.destroy() };
  },
});

// LK-04 表の列見出し・相関ヒートマップから「散布図の軸に」
bus.on("axis", (spec) => {
  if (spec.hist) return;
  const targets = engine.byType("scatter").filter((n) => {
    const d = n.inputs?.Data;
    return d && [spec.x, spec.y, spec.color].filter(Boolean).every((c) => d.columns.some((cc) => cc.name === c));
  });
  if (!targets.length) { toast("つながっている Scatter Plot がありません。パレットから「Scatter Plot」を追加してデータにつないでください。", { type: "warn", ms: 4200 }); return; }
  for (const n of targets) {
    const patch = {};
    if (spec.x) patch.x = spec.x;
    if (spec.y) patch.y = spec.y;
    if (spec.color) patch.color = spec.color;
    engine.setParams(n.id, patch);
    openPanel(n);
    bus.emit("node:reset", n);
  }
  toast(`散布図の${[spec.x && `X 軸を「${spec.x}」`, spec.y && `Y 軸を「${spec.y}」`, spec.color && `色分けを「${spec.color}」`].filter(Boolean).join("、")}にしました。`);
});
