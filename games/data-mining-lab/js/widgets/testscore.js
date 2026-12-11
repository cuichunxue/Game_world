// widgets/testscore.js — Test & Score：k 分割交差検証、正解率・F1・RMSE（Web Worker で計算）
import { register, UserError } from "../registry.js";
import { h, esc, fmt, pct } from "../util.js";
import { taskOf, classesOf } from "../ml/common.js";
import { bus } from "../store.js";
import { emptyView } from "./_shared.js";
import { layout, slider, note } from "../ui.js";
import { helpBtn } from "../glossary.js";

register({
  type: "testscore", name: "Test & Score", category: "eval", icon: "🏁", help: "交差検証",
  desc: "モデルの成績を交差検証で測ります。モデルはいくつでもつなげられます。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Model", type: "Model", multi: true }],
  outputs: [{ name: "Predictions", type: "Predictions" }],
  params: { folds: 5 },
  panelSize: [640, 420],
  async run(inp, p, node, ctx) {
    const d = inp.Data;
    const task = taskOf(d);
    if (!task) throw new UserError("目的変数が設定されていません。「Select Columns」で当てたい列を選んでください。");
    const models = await Promise.all(inp.Model.map(async ({ value: m, from, title }, i) => {
      const base = { name: title, nodeId: from, kind: m.kind };
      try {
        const res = await ctx.runCV(`ts:${node.id}:${from}`, { kind: m.kind, params: m.learner.params, data: d, folds: p.folds });
        return { ...base, ...res };
      } catch (e) {
        if (e.superseded) throw e;
        return { ...base, error: e.message };
      }
    }));
    const ok = models.filter((m) => !m.error);
    node.state.badge = ok.length ? (task === "classification" ? pct(Math.max(...ok.map((m) => m.metrics.acc))) : `RMSE ${fmt(Math.min(...ok.map((m) => m.metrics.rmse)))}`) : "";
    const out = { kind: "cv", task, classes: classesOf(d), target: d.target, data: d, models, folds: p.folds };
    bus.emit("score", { node, pred: out });
    return { Predictions: out };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    controls.append(
      slider({ label: "分割数 k", help: "交差検証", min: 2, max: 10, value: api.params.folds, onInput: (v) => api.set({ folds: v }, "debounce") }),
      note("データを k 個に分け、1つをテスト・残りを学習に使うのを k 回くり返して平均します。"));
    let prev = {};
    return {
      update() {
        const pr = api.outputs.Predictions;
        if (!pr) return emptyView(view, api.node.message || "Data と Model（kNN など）をつなぐと、成績が出ます。");
        const cls = pr.task === "classification";
        const rows = pr.models.map((m) => ({ m, v: m.error ? null : cls ? m.metrics.acc : m.metrics.rmse }));
        const best = rows.filter((r) => r.v != null).sort((a, b) => (cls ? b.v - a.v : a.v - b.v))[0];
        const maxR = Math.max(1e-9, ...rows.map((r) => r.v || 0));
        view.innerHTML = `<p class="pn-kpi">${esc(pr.data.name || "")}　目的変数：<b>${esc(pr.target)}</b>（${cls ? "分類" : "回帰"}）　${pr.folds}分割交差検証</p>
        <table class="score"><thead><tr><th>モデル</th>${cls ? `<th>正解率 ${helpBtn("正解率").outerHTML}</th><th>F1 ${helpBtn("F1").outerHTML}</th>` : `<th>RMSE ${helpBtn("RMSE").outerHTML}</th><th>R² ${helpBtn("R²").outerHTML}</th>`}</tr></thead><tbody>
        ${rows.map(({ m, v }) => {
          if (m.error) return `<tr><td>${esc(m.name)}</td><td colspan="2" class="err">⚠ ${esc(m.error)}</td></tr>`;
          const old = prev[m.nodeId];
          const dv = old != null ? v - old : 0, better = cls ? dv > 0 : dv < 0;
          const delta = Math.abs(dv) > 1e-4 ? `<span class="delta ${better ? "up" : "down"}">${better ? "▲" : "▼"}${cls ? (Math.abs(dv) * 100).toFixed(1) + "pt" : fmt(Math.abs(dv))}</span>` : "";
          const w = cls ? v * 100 : (v / maxR) * 100;
          return `<tr class="${best?.m === m ? "best" : ""}"><td>${best?.m === m ? "👑 " : ""}${esc(m.name)}</td><td><div class="sbar"><i style="width:${w}%"></i><b>${cls ? pct(v) : fmt(v)}</b>${delta}</div></td><td>${cls ? fmt(m.metrics.f1) : fmt(m.metrics.r2)}</td></tr>`;
        }).join("")}</tbody></table>
        <p class="pn-note">💡 モデルの設定（k や深さ）を動かすと、ここの成績もその場で変わります。続けて「Confusion Matrix」をつなぐと、どこを間違えたか見られます。</p>`;
        prev = Object.fromEntries(rows.filter((r) => r.v != null).map((r) => [r.m.nodeId, r.v]));
      },
    };
  },
});
