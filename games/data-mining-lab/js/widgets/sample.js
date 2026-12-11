// widgets/sample.js — サンプルデータ：アヤメ・タイタニック風などを選んで読み込む
import { register } from "../registry.js";
import { h, esc } from "../util.js";
import { sourceData, dataBadge } from "./_shared.js";
import { SAMPLES, loadSample } from "../../data/samples.js";

register({
  type: "sample", name: "サンプルデータ", category: "data", icon: "🌸", source: true,
  desc: "練習用のデータを選んで読み込みます（すべて架空のデータです）。",
  outputs: [{ name: "Data", type: "Data" }],
  params: { dataset: "iris" },
  panelSize: [560, 400],
  run(_, p, node) {
    const s = loadSample(SAMPLES[p.dataset] ? p.dataset : "iris");
    node.state.badge = SAMPLES[p.dataset]?.label || "";
    return { Data: sourceData(node, s.name, s.columns, s.rows, s.target) };
  },
  renderPanel(el, api) {
    const grid = h("div", { class: "ds-grid", role: "radiogroup", "aria-label": "サンプルデータ" });
    el.append(grid, h("p", { class: "pn-note", id: "ds-info-" + api.node.id }));
    const draw = () => {
      grid.innerHTML = Object.entries(SAMPLES).map(([k, s]) => `<button type="button" role="radio" aria-checked="${k === api.params.dataset}" class="ds-card${k === api.params.dataset ? " on" : ""}" data-k="${k}"><span class="ds-emoji">${s.emoji}</span><b>${esc(s.label)}</b><small>${esc(s.desc)}</small></button>`).join("");
    };
    grid.addEventListener("click", (e) => {
      const b = e.target.closest(".ds-card");
      if (!b) return;
      api.set({ dataset: b.dataset.k });
      draw();
    });
    draw();
    return {
      update() {
        const d = api.outputs.Data;
        el.querySelector(".pn-note").innerHTML = d ? `📊 <b>${esc(d.name)}</b>：${dataBadge(d)}　目的変数：<b>${esc(d.target)}</b> 🎯` : "";
      },
    };
  },
});
