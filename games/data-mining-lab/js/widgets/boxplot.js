// widgets/boxplot.js — Box Plot：箱ひげ図（グループ別）。LK-07 箱をクリックで箱の範囲のデータに絞り込み
import { register } from "../registry.js";
import { viewRows, isFiltered, store, clearFilter } from "../store.js";
import { h, esc, rafThrottle } from "../util.js";
import { renderBoxPlot } from "../charts/boxplot.js";
import { selectionOut, emptyView, colOpts, numCols, catCols, pickDefault, SELECT_HINT } from "./_shared.js";
import { layout, select, note } from "../ui.js";

register({
  type: "boxplot", name: "Box Plot", category: "viz", icon: "📦",
  desc: "グループごとの数値のばらつきを箱ひげ図で比べます。箱をクリックすると、箱の範囲（真ん中の半分）のデータに絞り込みます。",
  help: "外れ値",
  inputs: [{ name: "Data", type: "Data" }, { name: "Selection", type: "Selection", optional: true, label: "部分集合" }],
  outputs: [{ name: "Selection", type: "Selection" }],
  params: { col: "", group: "__target" },
  panelSize: [620, 440],
  run(inp, _, node) { return { Selection: selectionOut(node, inp.Data) }; },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const hint = h("p", { class: "pn-hint" }), box = h("div", { class: "pn-chart svgbox" });
    view.append(hint, box);
    const fcol = select({ label: "数値の列", options: [], value: "", onChange: (v) => api.set({ col: v }) });
    const fgrp = select({ label: "グループ分け", options: [], value: "", onChange: (v) => api.set({ group: v }) });
    controls.append(fcol, fgrp, note("箱＝真ん中の半分のデータ、太線＝中央値、◇＝平均、○＝外れ値。"));
    function draw() {
      const d = api.inputs.Data;
      if (!d) return emptyView(box);
      const nums = numCols(d);
      if (!nums.length) return emptyView(box, "数値の列がありません。");
      const col = nums.includes(api.params.col) ? api.params.col : pickDefault(nums, [], [d.target]);
      const cats = catCols(d);
      const group = api.params.group === "__target" ? (cats.includes(d.target) ? d.target : "") : cats.includes(api.params.group) ? api.params.group : "";
      fcol.set(colOpts(nums), col);
      fgrp.set(colOpts(cats, "なし（全体）"), group);
      const gdef = d.columns.find((c) => c.name === group);
      renderBoxPlot(box, {
        rows: viewRows(d.rows, api.node.id), col, group, groupValues: gdef?.values,
        subset: api.inputs.Selection ? new Set(api.inputs.Selection.rows.map((r) => r._id)) : null,
        activeKey: api.node.state.active,
        onBox(b, e) {
          if (api.node.state.active === b.key && !e.shiftKey && !e.altKey) { api.node.state.active = null; clearFilter(api.node.id); api.selectRows(null, e, d); return; }
          api.node.state.active = b.key;
          const ids = b.rows.map((r) => r._id);
          api.selectRows(ids, e, d);
          api.filter(new Set(ids), b.label);
          draw();
        },
      });
      hint.innerHTML = `${SELECT_HINT}${isFiltered(d.rows, api.node.id) ? `<br><b class="warn">🔎 絞り込み中：${esc(store.filter.label)}</b>` : ""}`;
    }
    const redraw = rafThrottle(draw);
    api.on("selection", redraw);
    api.on("hover", redraw);
    api.on("filter", ({ source }) => source !== api.node.id && redraw());
    const ro = new ResizeObserver(redraw);
    ro.observe(box);
    return { update: draw, destroy: () => ro.disconnect() };
  },
});
