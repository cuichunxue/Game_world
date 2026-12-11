// widgets/logreg.js — ロジスティック回帰：正則化の強さを指定
import { modelWidget, esc, fmt } from "./_model.js";
import { slider } from "../ui.js";
import { PALETTE } from "../util.js";

modelWidget({
  type: "logreg", kind: "logreg", name: "ロジスティック回帰", icon: "📈", help: "ロジスティック回帰",
  desc: "列ごとの重みを学び、各クラスの確率を出して分類します。",
  params: { strength: -2 },
  badge: (p) => `λ=${fmt(10 ** p.strength)}`,
  controls: (api) => [
    slider({ label: "正則化の強さ", help: "正則化", min: -4, max: 1, step: 0.25, value: api.params.strength, format: (v) => `λ = ${fmt(10 ** v)}${v <= -3 ? "（弱い）" : v >= 0 ? "（強い）" : ""}`, onInput: (v) => api.set({ strength: v }, "debounce") }),
  ],
  extra(box, api, m) {
    const { names, weights } = m.info;
    const max = Math.max(1e-9, ...weights.flatMap((w) => w.slice(0, -1).map(Math.abs)));
    box.innerHTML = `<h4>重み（その列が大きいほど、そのクラスらしくなる度合い）</h4><div class="mini-table"><table class="coef"><thead><tr><th>列</th>${m.classes.map((c, k) => `<th style="color:${PALETTE[k % PALETTE.length]}">${esc(c)}</th>`).join("")}</tr></thead><tbody>${names.map((n, j) => `<tr><td>${esc(n)}</td>${weights.map((w, k) => { const v = w[j], wpx = (Math.abs(v) / max) * 46; return `<td><span class="cbar ${v < 0 ? "neg" : ""}" style="width:${wpx}px;background:${PALETTE[k % PALETTE.length]}"></span>${fmt(v)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div><p class="pn-note">正則化を強くすると重みが 0 に近づき、単純なモデルになります。</p>`;
  },
});
