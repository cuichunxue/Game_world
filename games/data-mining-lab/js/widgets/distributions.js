// widgets/distributions.js — Distributions：ヒストグラム（目的変数で色分け）。LK-07 棒をクリックでその範囲に絞り込み、LK-10 選択を重ねて表示
import { register } from "../registry.js";
import { bus, viewRows, isFiltered, store, clearFilter } from "../store.js";
import { h, esc, rafThrottle, shapeSVG, SHAPES } from "../util.js";
import { engine } from "../engine.js";
import { openPanel } from "../panel.js";
import { renderHistogram, histGroups } from "../charts/histogram.js";
import { selectionOut, emptyView, colOpts, numCols, pickDefault, SELECT_HINT } from "./_shared.js";
import { layout, select, slider, toggle } from "../ui.js";

register({
  type: "distributions", name: "Distributions", category: "viz", icon: "📊",
  desc: "1つの列の分布をヒストグラムで見ます。棒をクリックすると、その範囲のデータだけが表に表示されます。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Selection", type: "Selection", optional: true, label: "部分集合" }],
  outputs: [{ name: "Selection", type: "Selection" }],
  params: { col: "", bins: 12, byTarget: true },
  panelSize: [620, 440],
  run(inp, _, node) { return { Selection: selectionOut(node, inp.Data) }; },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const hint = h("p", { class: "pn-hint" }), box = h("div", { class: "pn-chart svgbox" }), legend = h("div", { class: "sc-legend" });
    view.append(hint, box, legend);
    const fcol = select({ label: "列", options: [], value: "", onChange: (v) => { api.node.state.active = null; api.set({ col: v }); } });
    const fbins = slider({ label: "棒の数", min: 3, max: 40, value: api.params.bins, onInput: (v) => { api.node.params.bins = v; draw(); api.set({ bins: v }, "debounce"); } });
    controls.append(fcol, fbins, toggle({ label: "目的変数で色分け", value: api.params.byTarget, onChange: (v) => api.set({ byTarget: v }) }));

    const col = (d) => (d.columns.some((c) => c.name === api.params.col) ? api.params.col : pickDefault(numCols(d), [], [d.target]) || d.columns[0].name);
    function draw() {
      const d = api.inputs.Data;
      if (!d) return emptyView(box);
      const c = col(d), cdef = d.columns.find((x) => x.name === c);
      const tcol = api.params.byTarget && d.target && d.columns.find((x) => x.name === d.target)?.type === "cat" ? d.target : null;
      const colorValues = tcol ? d.columns.find((x) => x.name === tcol).values : null;
      fcol.set(colOpts(d.columns.map((x) => x.name)), c);
      const rows = viewRows(d.rows, api.node.id);
      renderHistogram(box, {
        rows, col: c, colType: cdef.type, values: cdef.values, bins: api.params.bins, colorCol: tcol, colorValues,
        subset: api.inputs.Selection ? new Set(api.inputs.Selection.rows.map((r) => r._id)) : null,
        activeKey: api.node.state.active,
        onBar(bin, e) {
          const key = bin.key ?? bin.lo;
          if (api.node.state.active === key && !e.shiftKey && !e.altKey) {
            api.node.state.active = null;
            clearFilter(api.node.id);
            api.selectRows(null, e, d);
            return;
          }
          api.node.state.active = key;
          api.selectRows(bin.rows.map((r) => r._id), e, d);
          api.filter(new Set(bin.rows.map((r) => r._id)), `${c}：${bin.label}`);
          draw();
        },
      });
      const hg = histGroups(tcol, colorValues);
      legend.innerHTML = hg.names.map((v, i) => `<span class="lg">${shapeSVG("square", hg.color(i))}${esc(v)}</span>`).join("") + (api.inputs.Selection ? `<span class="lg"><i class="lg-line" style="background:var(--ink)"></i>Selection 入力の件数</span>` : "");
      hint.innerHTML = `${SELECT_HINT}　もう一度クリック：絞り込み解除${isFiltered(d.rows, api.node.id) ? `<br><b class="warn">🔎 絞り込み中：${esc(store.filter.label)}</b>` : ""}`;
    }
    const redraw = rafThrottle(draw);
    api.on("selection", redraw);
    api.on("hover", redraw);
    api.on("filter", ({ source }) => { if (source !== api.node.id) redraw(); });
    const ro = new ResizeObserver(redraw);
    ro.observe(box);
    return { update: draw, destroy: () => ro.disconnect() };
  },
});

// 表の列見出しメニュー「ヒストグラムで見る」
bus.on("axis", (spec) => {
  if (!spec.hist) return;
  const ns = engine.byType("distributions").filter((n) => n.inputs?.Data?.columns.some((c) => c.name === spec.hist));
  if (!ns.length) { bus.emit("toast", { msg: "つながっている Distributions がありません。パレットから追加してデータにつないでください。", type: "warn" }); return; }
  for (const n of ns) { n.state.active = null; engine.setParams(n.id, { col: spec.hist }); openPanel(n); bus.emit("node:reset", n); }
});
export { SHAPES };
