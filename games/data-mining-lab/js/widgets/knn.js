// widgets/knn.js — kNN：k と距離の種類を指定
import { modelWidget, h } from "./_model.js";
import { slider, select, seg } from "../ui.js";

modelWidget({
  type: "knn", kind: "knn", name: "kNN", icon: "👥", help: "kNN",
  desc: "近くにある k 個のデータの多数決で予測します。k を動かすと、成績と決定境界がその場で変わります。",
  params: { k: 5, metric: "euclid", weights: "uniform" },
  badge: (p) => `k=${p.k}`,
  controls: (api) => [
    slider({ label: "k（近所の数）", help: "kNN", min: 1, max: 50, value: api.params.k, onInput: (v) => api.set({ k: v }, "debounce") }),
    select({ label: "距離の種類", help: "距離", value: api.params.metric, options: [{ value: "euclid", label: "ユークリッド（まっすぐ）" }, { value: "manhattan", label: "マンハッタン（碁盤の目）" }, { value: "chebyshev", label: "チェビシェフ（最大の差）" }], onChange: (v) => api.set({ metric: v }) }),
    seg({ label: "票の重み", value: api.params.weights, options: [{ value: "uniform", label: "同じ" }, { value: "distance", label: "近いほど重く" }], onChange: (v) => api.set({ weights: v }) }),
  ],
  extra(box, api, m) {
    box.innerHTML = "";
    box.append(h("p", { class: "pn-note", html: `💡 k=1 は「いちばん近い1点のまね」なので境界がギザギザに（<b>過学習</b>しやすい）。k を大きくすると境界がなめらかになりますが、大きすぎると細かな違いを見逃します。学習に使ったデータ：${m.trainSize}行` }));
  },
});
