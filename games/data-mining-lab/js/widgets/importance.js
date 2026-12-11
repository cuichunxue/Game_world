// widgets/importance.js — 特徴量の重要度（置換重要度）：列の値をシャッフルすると成績がどれだけ落ちるか。どのモデルにも使える説明手法
import { register } from "../registry.js";
import { h, esc, fmt, pct, pal } from "../util.js";
import { bindTips } from "../charts/tip.js";
import { stripData } from "../ml/remote.js";
import { emptyView } from "./_shared.js";
import { layout, slider, note } from "../ui.js";
import { helpBtn } from "../glossary.js";
import { saveCSV } from "../export.js";
import { sampleRows } from "./_model.js";

const MAX = 3000;

register({
  type: "importance", name: "特徴量の重要度", category: "explore", icon: "🏅", help: "置換重要度",
  desc: "どの列が予測に効いているかを、モデルの種類を問わず測ります。学習に使っていないデータ（Data Sampler の「残り」）をつなぐと正確です。",
  inputs: [{ name: "Data", type: "Data", label: "評価に使うデータ" }, { name: "Model", type: "Model" }],
  params: { repeats: 3 },
  panelSize: [700, 500],
  async run(inp, p, node, ctx) {
    const m = inp.Model, d = inp.Data;
    const test = d.rows.length > MAX ? { ...d, rows: sampleRows(d.rows, MAX) } : d;
    const train = m.trainData.rows.length > MAX * 2 ? { ...m.trainData, rows: sampleRows(m.trainData.rows, MAX * 2) } : m.trainData;
    const res = await ctx.runTask(`imp:${node.id}`, "perm", { kind: m.kind, params: m.learner.params, train: stripData(train), test: stripData(test), repeats: p.repeats, classes: m.classes });
    const trainIds = new Set(m.trainData.rows.map((r) => r._id));
    res.sameAsTrain = d.rows.length > 0 && d.rows.filter((r) => trainIds.has(r._id)).length / d.rows.length > 0.5;
    res.sampled = d.rows.length > MAX;
    node.state.badge = res.items[0]?.feature || "";
    node.state.imp = res;
    return {};
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    controls.append(
      slider({ label: "シャッフルの回数", min: 1, max: 10, value: api.params.repeats, onInput: (v) => api.set({ repeats: v }, "debounce") }),
      note("各列の値をランダムに並べ替えて予測し直し、成績の下がり幅を「重要度」とします。下がり幅が 0 付近の列は、予測にほとんど使われていません。ひげは回数ごとのばらつき（標準偏差）です。"));
    const box = h("div", { class: "pn-chart svgbox imp-box" });
    view.append(box);
    return {
      update() {
        const r = api.node.state.imp;
        if (!r || api.node.status !== "done") return emptyView(box, api.node.message || "Data と Model をつなぐと、列ごとの重要度が出ます。");
        const cls = r.task === "classification", max = Math.max(1e-9, ...r.items.map((x) => x.mean + x.sd));
        const total = Math.max(320, (box.clientWidth || 560) - 8), W = Math.min(420, total - 156 - 64), rowH = 26;
        box.innerHTML = `<p class="pn-kpi">${esc(r.model)}　基準の${r.metric}：<b>${cls ? pct(r.base) : fmt(r.base)}</b>（${r.n.toLocaleString()}行${r.sampled ? "で概算" : ""}） ${helpBtn("置換重要度").outerHTML}</p>
          ${r.sameAsTrain ? `<p class="pn-msg m-warn">ℹ 学習に使ったデータで測っています。重要度が高めに出やすいので、Data Sampler の「残り」をつなぐのがおすすめです。</p>` : ""}
          <svg width="${156 + W + 64}" height="${r.items.length * rowH + 30}" role="img" aria-label="重要度のグラフ">
          ${r.items.map((x, i) => {
            const y = 8 + i * rowH, w = Math.max(0, (x.mean / max) * W), lo = Math.max(0, ((x.mean - x.sd) / max) * W), hi = ((x.mean + x.sd) / max) * W;
            const r4 = Math.min(4, w / 2);
            return `<g class="imp-hit" data-i="${i}" tabindex="0" role="img" aria-label="${esc(x.feature)}：${cls ? (x.mean * 100).toFixed(1) + "pt" : fmt(x.mean)}"><rect x="0" y="${y}" width="${156 + W + 60}" height="${rowH - 4}" fill="transparent"/>
              <text class="ax" x="150" y="${y + 15}" text-anchor="end">${esc(x.feature.length > 16 ? x.feature.slice(0, 15) + "…" : x.feature)}</text>
              ${w > 0.5 ? `<path d="M156,${y + 3}H${156 + w - r4}Q${156 + w},${y + 3} ${156 + w},${y + 3 + r4}V${y + 19 - r4}Q${156 + w},${y + 19} ${156 + w - r4},${y + 19}H156Z" fill="${pal(0)}"/>` : ""}
              <line x1="${156 + lo}" x2="${156 + hi}" y1="${y + 11}" y2="${y + 11}" stroke="var(--ink)" stroke-width="1.5"/></g>
              <text class="val" x="${160 + Math.max(w, hi)}" y="${y + 15}">${cls ? (x.mean * 100).toFixed(1) + "pt" : fmt(x.mean)}</text>`;
          }).join("")}<line class="axisline" x1="156.5" x2="156.5" y1="4" y2="${r.items.length * rowH + 8}"/></svg>`;
        bindTips(box, ".imp-hit", (g) => { const x = r.items[+g.dataset.i]; return { value: cls ? `${(x.mean * 100).toFixed(1)}pt 低下` : `${fmt(x.mean)} 悪化`, label: x.feature, note: `ばらつき（標準偏差）±${cls ? (x.sd * 100).toFixed(1) + "pt" : fmt(x.sd)}` }; });
      },
      canExport: () => !!api.node.state.imp && api.node.status === "done",
      exportCSV() { const r = api.node.state.imp; saveCSV("特徴量の重要度", ["列", `${r.metric}の下がり幅（平均）`, "標準偏差"], r.items.map((x) => [x.feature, x.mean, x.sd])); },
    };
  },
});
