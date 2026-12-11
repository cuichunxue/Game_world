// widgets/predictions.js — Predictions：予測結果と確率を表で表示（表は他のビューと連動）
import { register } from "../registry.js";
import { h, esc, fmt, pct } from "../util.js";
import { viewRows, bus } from "../store.js";
import { taskOf, classesOf } from "../ml/common.js";
import { stripData } from "../ml/remote.js";
import { createTable } from "../charts/table.js";
import { emptyView, selectionOut, SELECT_HINT } from "./_shared.js";
import { saveDataCSV } from "../export.js";

register({
  type: "predictions", name: "Predictions", category: "eval", icon: "🔮",
  desc: "学習済みモデルで、つないだデータを予測します。学習に使っていないデータ（Data Sampler の「残り」など）をつなぐのがおすすめ。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Model", type: "Model", multi: true }],
  outputs: [{ name: "Predictions", type: "Predictions" }, { name: "Selection", type: "Selection" }],
  panelSize: [720, 460],
  async run(inp, _, node, ctx) {
    const d = inp.Data;
    const models = await Promise.all(inp.Model.map(async ({ value: m, from, title }) => {
      const base = { name: title, nodeId: from, kind: m.kind };
      try {
        const res = await ctx.runTask(`pr:${node.id}:${from}`, "fitpredict", { kind: m.kind, params: m.learner.params, train: stripData(m.trainData), test: stripData(d), classes: m.classes });
        return { ...base, ...res };
      } catch (e) {
        if (e.superseded) throw e;
        return { ...base, error: e.message };
      }
    }));
    const first = inp.Model[0].value;
    const out = { kind: "predict", task: first.task, classes: first.classes || classesOf(d), target: first.target, data: d, models };
    node.state.hasTruth = d.rows.some((r) => r[first.target] != null);
    bus.emit("score", { node, pred: out });
    return { Predictions: out, Selection: selectionOut(node, d) };
  },
  renderPanel(el, api) {
    const head = h("div", { class: "pn-hint" });
    const box = h("div", { class: "pn-fill" });
    el.append(head, box);
    let table = null, lastExtra = [], lastData = null;
    function update() {
      const pr = api.outputs.Predictions, d = api.inputs.Data;
      if (!pr || !d) { table?.destroy(); table = null; box.innerHTML = ""; emptyView(box, api.node.message || "Data と Model をつなぐと予測が出ます。"); head.textContent = ""; return; }
      const ok = pr.models.filter((m) => !m.error);
      const maps = ok.map((m) => new Map(m.ids.map((id, i) => [id, i])));
      const cls = pr.task === "classification";
      const extra = [];
      lastExtra = [];
      ok.forEach((m, k) => {
        const name = `予測：${m.name}`;
        extra.push({
          name, type: cls ? "cat" : "num", derived: true,
          value: (r) => { const i = maps[k].get(r._id); return i == null ? null : m.pred[i]; },
          render: (r) => { const i = maps[k].get(r._id); if (i == null) return "—"; const v = m.pred[i], a = m.actual[i]; const wrong = a != null && (cls ? a !== v : false); return `${wrong ? "✗ " : a != null && cls ? "✓ " : ""}${esc(cls ? v : fmt(v))}`; },
          cellClass: (r) => { const i = maps[k].get(r._id); return i != null && cls && m.actual[i] != null && m.actual[i] !== m.pred[i] ? "wrong" : ""; },
        });
        if (cls) {
          extra.push({ name: `確率：${m.name}`, type: "num", derived: true, render: (r) => { const i = maps[k].get(r._id); return i == null ? "—" : pct(Math.max(...m.probs[i])); }, value: (r) => { const i = maps[k].get(r._id); return i == null || !m.probs[i] ? null : Math.max(...m.probs[i]); } });
          lastExtra.push(...pr.classes.map((c, ci) => ({ name: `P(${c})：${m.name}`, derived: true, value: (r) => { const i = maps[k].get(r._id); return i == null || !m.probs[i] ? null : m.probs[i][ci]; } })));
        }
      });
      const data = { ...d, columns: [...extra, ...d.columns], rows: viewRows(d.rows, api.node.id) };
      if (!table) {
        box.innerHTML = "";
        table = createTable(box, { nodeId: api.node.id, onSelect: (ids, e) => api.selectRows(ids, e, d), onFilter: (ids, label) => api.filter(ids, label) });
      }
      table.setData(data);
      lastData = { ...data, columns: [...data.columns.filter((c) => !c.derived), ...extra, ...lastExtra] };
      head.innerHTML = `${SELECT_HINT}<br>` + ok.map((m) => (m.metrics ? `<b>${esc(m.name)}</b>：${cls ? `正解率 ${pct(m.metrics.acc)}` : `RMSE ${fmt(m.metrics.rmse)}`}` : `<b>${esc(m.name)}</b>：正解がないので成績は出せません`)).join("　") + pr.models.filter((m) => m.error).map((m) => `<span class="err">⚠ ${esc(m.name)}：${esc(m.error)}</span>`).join(" ");
    }
    api.on("filter", ({ source }) => source !== api.node.id && update());
    return {
      update, destroy: () => table?.destroy(),
      canExport: () => !!lastData && !!api.outputs.Predictions,
      // 元の列＋予測＋（分類なら）クラスごとの確率を、表示中の行の順で書き出す
      exportCSV: () => saveDataCSV(`予測_${api.inputs.Data.name || ""}`, lastData, table?.rows() || lastData.rows),
    };
  },
});
export { taskOf };
