// widgets/heatmap.js — 相関ヒートマップ：列同士の相関。セルのクリックで散布図の軸に設定
import { register, UserError } from "../registry.js";
import { requestAxis, viewRows } from "../store.js";
import { h, rafThrottle } from "../util.js";
import { pearson } from "../ml/stats.js";
import { renderHeatmap } from "../charts/heatmap.js";
import { emptyView, numCols } from "./_shared.js";
import { helpBtn } from "../glossary.js";

register({
  type: "heatmap", name: "相関ヒートマップ", category: "viz", icon: "🟥",
  desc: "数値の列同士の相関を色で見ます。赤＝一緒に増える、青＝逆に動く。セルをクリックすると散布図の軸になります。",
  help: "相関",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Selection", type: "Selection", label: "選んだ2列" }],
  params: { pair: null },
  panelSize: [560, 520],
  run(inp, p, node) {
    const d = inp.Data, names = numCols(d);
    if (names.length < 2) throw new UserError("相関を計算するには数値の列が 2 つ以上必要です。");
    node.state.names = names;
    node.state.matrix = names.map((a) => names.map((b) => (a === b ? 1 : pearson(d.rows, a, b))));
    if (!p.pair || !p.pair.every((c) => names.includes(c))) return { Selection: null };
    const keep = new Set([...p.pair, d.target]);
    return { Selection: { ...d, columns: d.columns.filter((c) => keep.has(c.name)), isSelection: true } };
  },
  renderPanel(el, api) {
    const head = h("p", { class: "pn-hint" }, "セルをクリック → 散布図の X・Y 軸に設定 ", helpBtn("相関"));
    const box = h("div", { class: "pn-fill scroll svgbox" });
    el.append(head, box);
    function draw() {
      const d = api.inputs.Data;
      if (!d || !api.node.state.names) return emptyView(box);
      // 他のビューで絞り込んだときはその範囲で計算し直す
      const rows = viewRows(d.rows, api.node.id);
      const names = api.node.state.names;
      const matrix = rows === d.rows ? api.node.state.matrix : names.map((a) => names.map((b) => (a === b ? 1 : pearson(rows, a, b))));
      renderHeatmap(box, {
        names, matrix, active: api.params.pair,
        onCell(x, y) {
          if (x === y) return;
          api.set({ pair: [x, y] });
          requestAxis({ x, y, from: api.node.id });
        },
      });
    }
    const redraw = rafThrottle(draw);
    api.on("filter", ({ source }) => source !== api.node.id && redraw());
    return { update: draw };
  },
});
