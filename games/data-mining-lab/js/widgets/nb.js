// widgets/nb.js — ナイーブベイズ：各列が独立と仮定して確率を掛け合わせる分類器。学習が一瞬で、少ないデータにも強い
import { modelWidget, esc, pct } from "./_model.js";
import { slider } from "../ui.js";

modelWidget({
  type: "nb", kind: "nb", name: "ナイーブベイズ", icon: "🎲", help: "ナイーブベイズ",
  desc: "「この値ならこのクラスになりやすい」という確率を列ごとに掛け合わせて分類します。学習が速く、文字列のカテゴリが多いデータにも向きます。",
  params: { alpha: 1 },
  panelSize: [760, 560],
  controls: (api) => [
    slider({ label: "平滑化 α（ゼロ確率を防ぐ）", min: 0.1, max: 5, step: 0.1, value: api.params.alpha, onInput: (v) => api.set({ alpha: v }, "debounce") }),
  ],
  extra(box, api, m) {
    box.innerHTML = `<h4>クラスの事前確率（学習データでの割合）</h4>${m.classes.map((c, i) => `<div class="imp-row"><span>${esc(c)}</span><i style="width:${m.info.prior[i] * 100}%"></i><b>${pct(m.info.prior[i])}</b></div>`).join("")}`;
  },
});
