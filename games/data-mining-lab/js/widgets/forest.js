// widgets/forest.js — ランダムフォレスト：多数の決定木の多数決／平均。表形式データで安定して高精度。OOB 評価と重要度を表示
import { modelWidget, esc, fmt, pct } from "./_model.js";
import { slider, seg } from "../ui.js";
import { helpBtn } from "../glossary.js";

modelWidget({
  type: "rf", kind: "rf", name: "ランダムフォレスト", icon: "🌲", help: "ランダムフォレスト",
  desc: "たくさんの決定木を少しずつ違うデータで作り、多数決（数値なら平均）で予測します。実務の表データで高精度になりやすい定番モデルです。",
  params: { nTrees: 50, maxDepth: 10, minSamples: 2, maxFeatures: "auto", seed: 1 },
  badge: (p) => `${p.nTrees}本`,
  panelSize: [780, 600],
  controls: (api) => [
    slider({ label: "木の本数", min: 5, max: 300, step: 5, value: api.params.nTrees, onInput: (v) => api.set({ nTrees: v }, "debounce") }),
    slider({ label: "最大の深さ", help: "過学習", min: 2, max: 30, value: api.params.maxDepth, onInput: (v) => api.set({ maxDepth: v }, "debounce") }),
    slider({ label: "葉の最小サンプル数", min: 1, max: 30, value: api.params.minSamples, onInput: (v) => api.set({ minSamples: v }, "debounce") }),
    seg({ label: "分割ごとに調べる列", value: api.params.maxFeatures, options: [{ value: "auto", label: "自動" }, { value: "sqrt", label: "√列数" }, { value: "third", label: "1/3" }, { value: "all", label: "すべて" }], onChange: (v) => api.set({ maxFeatures: v }) }),
    slider({ label: "乱数のシード（結果の再現用）", min: 1, max: 99, value: api.params.seed, onInput: (v) => api.set({ seed: v }, "debounce") }),
  ],
  extra(box, api, m) {
    const o = m.info.oob, cls = m.task === "classification";
    const imp = Object.entries(m.info.importance).sort((a, b) => b[1] - a[1]);
    box.innerHTML = `<h4>OOB 評価 ${helpBtn("OOB").outerHTML}</h4>
      <p class="pn-kpi">${o ? (cls ? `正解率 <b>${pct(o.acc)}</b>　F1 ${fmt(o.f1)}${o.auc != null ? `　AUC ${fmt(o.auc)}` : ""}` : `RMSE <b>${fmt(o.rmse)}</b>　MAE ${fmt(o.mae)}　R² ${fmt(o.r2)}`) : "—"}　<small>木 ${m.info.nTrees}本・平均の葉 ${m.info.leaves}・最大の深さ ${m.info.depth}</small></p>
      <h4>重要度（不純度の減少） ${helpBtn("重要度").outerHTML}</h4>
      ${imp.map(([k, v]) => `<div class="imp-row"><span>${esc(k)}</span><i style="width:${(v / (imp[0][1] || 1)) * 100}%"></i><b>${Math.round(v * 100)}%</b></div>`).join("")}`;
  },
});
