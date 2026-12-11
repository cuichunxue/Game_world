// widgets/kmeans.js — k-Means：クラスタ数を指定、クラスタ列を追加して出力（IN-03 中心点の移動を再生・一時停止・コマ送り）
import { register, UserError } from "../registry.js";
import { select as storeSelect, clearSelection, modeFromEvent, viewRows, bus } from "../store.js";
import { h, esc, fmt, pct, PALETTE, SHAPES } from "../util.js";
import { buildEncoder } from "../ml/common.js";
import { kmeans } from "../ml/kmeans.js";
import { createScatter } from "../charts/scatter.js";
import { emptyView, colOpts } from "./_shared.js";
import { bestPair } from "./_model.js";
import { layout, slider, select, toggle, note } from "../ui.js";
import { helpBtn } from "../glossary.js";

const COL = "クラスタ";

register({
  type: "kmeans", name: "k-Means", category: "model", icon: "🎯", help: "k-Means",
  desc: "答えを使わずに、似たデータ同士を k 個のグループ（クラスタ）に分けます。",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data" }],
  params: { k: 3, scale: true, seed: 1 },
  panelSize: [780, 560],
  run(inp, p, node) {
    const d = inp.Data;
    const feats = d.columns.filter((c) => c.type === "num" && c.name !== d.target && !c.ignore && c.name !== COL).map((c) => c.name);
    if (!feats.length) throw new UserError("k-Means には数値の列が必要です。");
    const enc = buildEncoder(d.rows, d.columns, feats, p.scale);
    const X = d.rows.map((r) => enc.encode(r));
    const res = kmeans(X, p.k, p.seed);
    const names = Array.from({ length: p.k }, (_, i) => "C" + (i + 1));
    // 中心点を元の単位に戻す（図に描くため）
    const back = (c) => Object.fromEntries(enc.parts.map((pt, j) => [pt.name, p.scale ? c[j] * pt.s + pt.m : c[j]]));
    res.history.forEach((st) => (st.cent = st.centroids.map(back)));
    // 目的変数（カテゴリ）とどれくらい一致するか
    let purity = null;
    if (d.target && d.columns.find((c) => c.name === d.target)?.type === "cat") {
      const cnt = names.map(() => new Map());
      d.rows.forEach((r, i) => { const m = cnt[res.assign[i]]; m.set(r[d.target], (m.get(r[d.target]) || 0) + 1); });
      purity = cnt.reduce((s, m) => s + Math.max(0, ...m.values()), 0) / d.rows.length;
    }
    node.state.km = { res, feats, names, purity, ids: d.rows.map((r) => r._id) };
    node.state.badge = `k=${p.k}`;
    const rows = d.rows.map((r, i) => ({ ...r, [COL]: names[res.assign[i]] }));
    const columns = [...d.columns.filter((c) => c.name !== COL), { name: COL, type: "cat", values: names, derived: true }];
    bus.emit("kmeans:done", { node, purity, data: d, k: p.k });
    return { Data: { ...d, columns, rows } };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const st = api.node.state;
    const info = h("div", { class: "live-score" });
    controls.append(
      slider({ label: "クラスタの数 k", help: "k-Means", min: 2, max: 10, value: api.params.k, onInput: (v) => api.set({ k: v }, "debounce") }),
      toggle({ label: "列の単位をそろえる（標準化）", help: "標準化", value: api.params.scale, onChange: (v) => api.set({ scale: v }) }),
      h("button", { type: "button", class: "btn", onclick: () => api.set({ seed: api.params.seed + 1 }) }, "🎲 初期位置を変える"),
      info,
      note("✕ が中心点。点線はこれまでの中心点の動きです。"));
    const head = h("div", { class: "bd-head" });
    const fx = select({ label: "横軸", options: [], value: "", onChange: (v) => { st.bx = v; draw(); } });
    const fy = select({ label: "縦軸", options: [], value: "", onChange: (v) => { st.by = v; draw(); } });
    const play = h("button", { type: "button", class: "btn primary", "aria-label": "再生" }, "▶ 再生");
    const back = h("button", { type: "button", class: "btn", "aria-label": "1つ戻る" }, "⏮");
    const fwd = h("button", { type: "button", class: "btn", "aria-label": "コマ送り" }, "⏭");
    const it = h("span", { class: "tree-lvl" });
    head.append(h("h4", {}, "中心点の動き ", helpBtn("k-Means")), fx, fy);
    const player = h("div", { class: "player" }, back, play, fwd, it);
    const box = h("div", { class: "pn-chart bd-chart" });
    view.append(head, player, box);
    let chart = null, timer = 0;
    st.step ??= Infinity;

    const stop = () => { clearInterval(timer); timer = 0; play.textContent = "▶ 再生"; };
    play.addEventListener("click", () => {
      if (timer) return stop();
      const H = st.km?.res.history.length || 0;
      if (st.step >= H - 1) st.step = 0;
      play.textContent = "⏸ 一時停止";
      bus.emit("kmeans:play");
      timer = setInterval(() => { st.step++; draw(); if (st.step >= H - 1) stop(); }, 650);
      draw();
    });
    back.addEventListener("click", () => { stop(); st.step = Math.max(0, Math.min(st.step, (st.km?.res.history.length || 1) - 1) - 1); draw(); });
    fwd.addEventListener("click", () => { stop(); st.step = Math.min((st.km?.res.history.length || 1) - 1, (Number.isFinite(st.step) ? st.step : 0) + 1); draw(); });

    function draw() {
      const d = api.inputs.Data, km = st.km;
      if (!d || !km || !api.outputs.Data) { chart?.destroy(); chart = null; box.innerHTML = ""; emptyView(box); return; }
      const nums = km.feats;
      if (nums.length < 2) { box.innerHTML = ""; emptyView(box, "図にするには数値の列が 2 つ以上必要です。"); return; }
      if (!nums.includes(st.bx) || !nums.includes(st.by) || st.bx === st.by) [st.bx, st.by] = d.target ? bestPair(d, nums) : nums.slice(0, 2);
      fx.set(colOpts(nums), st.bx); fy.set(colOpts(nums), st.by);
      const H = km.res.history, s = Math.max(0, Math.min(st.step, H.length - 1)), frame = H[s];
      it.textContent = `${s + 1} / ${H.length} 回目　ばらつき ${fmt(frame.inertia)}`;
      const byId = new Map(km.ids.map((id, i) => [id, frame.assign[i]]));
      const scale = {
        kind: "cat",
        color: (id) => PALETTE[(byId.get(id) ?? 0) % PALETTE.length],
        shape: (id) => SHAPES[(byId.get(id) ?? 0) % SHAPES.length],
        legend: km.names.map((n, i) => ({ label: n, color: PALETTE[i % PALETTE.length], shape: SHAPES[i % SHAPES.length] })),
      };
      const centroids = frame.cent.map((c, i) => ({ x: c[st.bx], y: c[st.by], color: PALETTE[i % PALETTE.length], trail: H.slice(0, s + 1).map((f) => [f.cent[i][st.bx], f.cent[i][st.by]]) }));
      if (!chart) {
        box.innerHTML = "";
        chart = createScatter(box, { nodeId: api.node.id, onSelect: (ids, e) => (ids?.length ? storeSelect(ids, { mode: modeFromEvent(e), source: api.node.id, data: d }) : clearSelection(api.node.id)) });
      }
      chart.setData({ rows: viewRows(d.rows, api.node.id), columns: d.columns, x: st.bx, y: st.by, colorCol: "_id", scale, centroids });
      info.innerHTML = `<small>結果</small><div class="ls-body"><span class="big">${km.res.iters}回</span><small>で落ち着きました</small>${km.purity != null ? `<small>目的変数「${esc(d.target)}」との一致度：<b>${pct(km.purity)}</b></small>` : ""}</div>`;
    }
    return { update: () => { st.step = Infinity; draw(); }, destroy() { stop(); chart?.destroy(); } };
  },
});
