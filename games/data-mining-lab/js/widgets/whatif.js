// widgets/whatif.js — What-if：特徴量をスライダーで動かして予測の変化を見る（IN-05）
import { register } from "../registry.js";
import { h, esc, fmt, pct, PALETTE } from "../util.js";
import { store, bus } from "../store.js";
import { numValues, quantile, isNum } from "../ml/stats.js";
import { emptyView } from "./_shared.js";
import { helpBtn } from "../glossary.js";

register({
  type: "whatif", name: "What-if", category: "explore", icon: "🎛️", help: "What-if",
  desc: "「もしこの値だったら？」をスライダーで試します。モデルの予測と確率がリアルタイムで変わります。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Model", type: "Model" }],
  panelSize: [720, 520],
  run(inp, _, node) {
    node.state.badge = inp.Model.name;
    return {};
  },
  renderPanel(el, api) {
    const st = api.node.state;
    const tools = h("div", { class: "wi-tools" });
    const grid = h("div", { class: "wi" });
    const left = h("div", { class: "wi-sliders" }), right = h("div", { class: "wi-out", "aria-live": "polite" });
    grid.append(left, right);
    el.append(tools, grid);
    let model = null, data = null, base = null, basePred = null;

    const typical = () => {
      const r = {};
      for (const f of model.features) {
        const c = data.columns.find((x) => x.name === f);
        if (!c) continue;
        if (c.type === "num") { const v = numValues(data.rows, f).sort((a, b) => a - b); r[f] = quantile(v, 0.5); }
        else { const cnt = {}; for (const row of data.rows) if (row[f] != null) cnt[row[f]] = (cnt[row[f]] || 0) + 1; r[f] = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0]; }
      }
      return r;
    };
    const fromSelection = () => {
      const id = [...store.selected].find((i) => data.rows.some((r) => r._id === i));
      return id != null ? { ...data.rows.find((r) => r._id === id) } : null;
    };

    function build(start) {
      st.cur = start;
      base = { ...start };
      basePred = model.predict(base);
      left.innerHTML = "";
      for (const f of model.features) {
        const c = data.columns.find((x) => x.name === f);
        if (!c || c.ignore) continue;
        const id = `wi-${api.node.id}-${f}`;
        if (c.type === "num") {
          const v = numValues(data.rows, f).sort((a, b) => a - b);
          const lo = v[0], hi = v[v.length - 1], step = (hi - lo) / 100 || 1;
          const out = h("output", { class: "f-out" }, fmt(st.cur[f]));
          const input = h("input", { type: "range", id, min: lo, max: hi, step: +step.toPrecision(2), value: isNum(st.cur[f]) ? st.cur[f] : quantile(v, 0.5) });
          input.addEventListener("input", () => { st.cur[f] = +input.value; out.textContent = fmt(+input.value); predict(); });
          left.append(h("div", { class: "field f-slider" }, h("div", { class: "f-row" }, h("label", { class: "f-label", for: id }, f), out), input));
        } else {
          const sel = h("select", { id }, ...(c.values || []).map((v) => h("option", { value: v, selected: v === st.cur[f] || null }, v)));
          sel.addEventListener("change", () => { st.cur[f] = sel.value; predict(); });
          left.append(h("div", { class: "field" }, h("label", { class: "f-label", for: id }, f), sel));
        }
      }
      predict();
    }

    function predict() {
      const p = model.predict(st.cur);
      if (model.task === "classification") {
        const changed = p.value !== basePred.value;
        right.innerHTML = `<p class="wi-label">モデル「${esc(model.name)}」の予測</p><div class="wi-big${changed ? " changed" : ""}">${esc(p.value)}</div>
          ${changed ? `<p class="wi-flip">🔄 はじめの予測「${esc(basePred.value)}」から変わりました！</p>` : `<p class="wi-flip muted">はじめの予測と同じ</p>`}
          <div class="probs">${model.classes.map((c, k) => `<div class="pr"><span>${esc(c)}</span><i style="width:${p.probs[k] * 100}%;background:${PALETTE[k % PALETTE.length]}"></i><b>${pct(p.probs[k])}</b></div>`).join("")}</div>`;
        if (changed && !st.flipped) { st.flipped = true; bus.emit("whatif:flip"); }
      } else {
        const dv = p.value - basePred.value;
        right.innerHTML = `<p class="wi-label">モデル「${esc(model.name)}」の予測（${esc(model.target)}）</p><div class="wi-big">${fmt(p.value)}</div><p class="wi-flip ${Math.abs(dv) < 1e-9 ? "muted" : ""}">はじめの予測 ${fmt(basePred.value)} から <b>${dv >= 0 ? "+" : ""}${fmt(dv)}</b></p>`;
        if (Math.abs(dv) > 1e-9 && !st.flipped) { st.flipped = true; bus.emit("whatif:flip"); }
      }
    }

    tools.append(
      h("button", { type: "button", class: "btn", onclick: () => { const r = fromSelection(); if (r) build(r); else bus.emit("toast", { msg: "表か散布図で行を1つ選んでから押してください。", type: "warn" }); } }, "📍 選択中の行から始める"),
      h("button", { type: "button", class: "btn", onclick: () => build(typical()) }, "↺ よくある値に戻す"),
      helpBtn("What-if"));

    return {
      update() {
        model = api.inputs.Model; data = api.inputs.Data;
        if (!model || !data) { left.innerHTML = ""; right.innerHTML = ""; emptyView(left, api.node.message || "Data とモデル（kNN など）をつないでください。"); return; }
        build(st.cur && model.features.every((f) => f in st.cur) ? st.cur : fromSelection() || typical());
      },
    };
  },
});
