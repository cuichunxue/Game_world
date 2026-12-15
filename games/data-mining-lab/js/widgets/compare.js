// widgets/compare.js — モデル比較：複数モデルの成績をランキングで表示
import { register, UserError } from "../registry.js";
import { esc, fmt, pct } from "../util.js";
import { emptyView } from "./_shared.js";
import { layout, seg, note } from "../ui.js";

register({
  type: "compare", name: "モデル比較", category: "eval", icon: "⚖️",
  desc: "つないだ評価結果のモデルを、成績順のランキングで比べます。",
  inputs: [{ name: "Predictions", type: "Predictions", multi: true }],
  params: { metric: "auto" },
  panelSize: [600, 440],
  run(inp, p, node) {
    const all = inp.Predictions.flatMap(({ value: pr }) => pr.models.filter((m) => !m.error && m.metrics).map((m) => ({ ...m, task: pr.task, dataName: pr.data.name, target: pr.target })));
    if (!all.length) throw new UserError("成績のあるモデルがありません。Test & Score をつないでください。");
    const task = all[0].task;
    const metric = p.metric !== "auto" ? p.metric : task === "classification" ? "acc" : "rmse";
    const lower = metric === "rmse";
    const ranked = all.filter((m) => m.task === task).sort((a, b) => (lower ? a.metrics[metric] - b.metrics[metric] : b.metrics[metric] - a.metrics[metric]));
    const best = ranked[0];
    node.state.rank = { ranked, metric, lower };
    node.state.badge = `1位 ${best.name}`;
    return {};
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    const fmtM = (m, v) => (m === "acc" ? pct(v) : fmt(v));
    const draw = () => {
      controls.innerHTML = "";
      const st = api.node.state.rank;
      const cls = !st || ["acc", "f1"].includes(st.metric);
      controls.append(
        seg({ label: "並べる基準", value: api.params.metric, options: cls ? [{ value: "auto", label: "正解率" }, { value: "f1", label: "F1" }] : [{ value: "auto", label: "RMSE" }, { value: "r2", label: "R²" }], onChange: (v) => api.set({ metric: v }) }),
        note("設定を変えて Test & Score の成績が上がると、ここの順位も入れ替わります。"));
      if (!st || api.node.status !== "done") return emptyView(view, api.node.message || "Test & Score をつなぐとランキングが出ます。");
      const vals = st.ranked.map((m) => m.metrics[st.metric]);
      const max = Math.max(...vals.map(Math.abs), 1e-9);
      view.innerHTML = `<ol class="rank">${st.ranked.map((m, i) => `<li class="r${i + 1}"><span class="medal">${i + 1}位</span><span class="nm">${esc(m.name)}</span><span class="rb"><i style="width:${st.lower ? (Math.min(...vals) / (m.metrics[st.metric] || 1e-9)) * 100 : (Math.abs(m.metrics[st.metric]) / max) * 100}%"></i></span><b>${fmtM(st.metric, m.metrics[st.metric])}</b></li>`).join("")}</ol>`;
    };
    return { update: draw };
  },
});
