// widgets/sampler.js — Data Sampler：件数・割合で抽出し、学習用とテスト用に分割
import { register, UserError } from "../registry.js";
import { h } from "../util.js";
import { rng } from "../ml/common.js";
import { emptyView } from "./_shared.js";
import { layout, slider, seg, note } from "../ui.js";

register({
  type: "sampler", name: "Data Sampler", category: "data", icon: "✂️",
  desc: "データの一部を取り出します。「サンプル」を学習用、「残り」をテスト用に使えます。",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data", label: "サンプル" }, { name: "Rest", type: "Data", label: "残り" }],
  params: { mode: "ratio", ratio: 0.7, count: 100, seed: 1 },
  panelSize: [520, 380],
  run(inp, p, node) {
    const d = inp.Data, n = d.rows.length;
    if (n < 2) throw new UserError("分けるには 2 行以上必要です。");
    const k = p.mode === "ratio" ? Math.round(n * p.ratio) : Math.min(n, p.count);
    // クラスの割合を保って抽出（層化）
    const r = rng(p.seed), groups = new Map();
    d.rows.forEach((row) => { const key = d.target ? row[d.target] : 0; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(row); });
    const pick = new Set();
    let need = k;
    const gs = [...groups.values()];
    gs.forEach((g, i) => {
      for (let a = g.length - 1; a > 0; a--) { const b = Math.floor(r() * (a + 1)); [g[a], g[b]] = [g[b], g[a]]; }
      const take = i === gs.length - 1 ? need : Math.min(need, Math.round((g.length / n) * k));
      g.slice(0, take).forEach((row) => pick.add(row._id));
      need -= take;
    });
    const a = d.rows.filter((row) => pick.has(row._id)), b = d.rows.filter((row) => !pick.has(row._id));
    node.state.badge = `${a.length} / ${b.length}`;
    return { Data: { ...d, rows: a, name: d.name }, Rest: { ...d, rows: b, name: d.name } };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    const ratio = slider({ label: "割合", min: 0.05, max: 0.95, step: 0.05, value: api.params.ratio, format: (v) => Math.round(v * 100) + "%", onInput: (v) => api.set({ ratio: v }, "debounce") });
    const count = slider({ label: "件数", min: 1, max: 1000, step: 1, value: api.params.count, onInput: (v) => api.set({ count: v }, "debounce") });
    const sync = () => { ratio.hidden = api.params.mode !== "ratio"; count.hidden = api.params.mode === "ratio"; };
    controls.append(
      seg({ label: "取り出し方", value: api.params.mode, options: [{ value: "ratio", label: "割合" }, { value: "count", label: "件数" }], onChange: (v) => { api.set({ mode: v }); sync(); } }),
      ratio, count,
      h("button", { type: "button", class: "btn", onclick: () => api.set({ seed: api.params.seed + 1 }) }, "🎲 選び直す"),
      note("目的変数のクラスの割合を保ったまま取り出します（層化抽出）。"));
    sync();
    return {
      update() {
        const d = api.inputs.Data, a = api.outputs.Data, b = api.outputs.Rest;
        if (!d || !a) return emptyView(view);
        if (api.params.mode === "count") count.querySelector("input").max = d.rows.length;
        const pa = a.rows.length / d.rows.length;
        view.innerHTML = `<div class="split-bar"><span style="flex:${pa}">サンプル ${a.rows.length}行</span><span style="flex:${1 - pa}">残り ${b.rows.length}行</span></div>
          <p class="pn-note">💡 よくある使い方：「サンプル」でモデルを学習し、「残り」を Predictions につないで、見たことのないデータでの成績を確かめます。</p>`;
      },
    };
  },
});
