// widgets/roc.js — ROC 曲線：陽性クラスの確率で並べたときの「見逃し」と「誤検知」のバランス。AUC と、しきい値ごとの成績
// しきい値を動かすと混同行列・適合率・再現率が変わり、「陽性と予測された行」を選んで他のビューで確かめられる
import { register, UserError } from "../registry.js";
import { h, esc, fmt, pct, pal } from "../util.js";
import { bindTips } from "../charts/tip.js";
import { aucBinary, rocCurve } from "../ml/common.js";
import { select as storeSelect, modeFromEvent } from "../store.js";
import { emptyView } from "./_shared.js";
import { layout, select, slider, note } from "../ui.js";
import { helpBtn } from "../glossary.js";
import { saveCSV } from "../export.js";


function curves(pr, pos) {
  const k = pr.classes.indexOf(pos);
  return pr.models.filter((m) => !m.error && m.probs?.some(Boolean)).map((m, mi) => {
    const S = [], L = [], I = [];
    m.ids.forEach((id, i) => { if (m.probs[i] && m.actual[i] != null) { S.push(m.probs[i][k]); L.push(m.actual[i] === pos ? 1 : 0); I.push(id); } });
    return { name: m.name, mi, scores: S, labels: L, ids: I, auc: aucBinary(S, L), pts: rocCurve(S, L) };
  }).filter((c) => c.pts);
}

register({
  type: "roc", name: "ROC 曲線", category: "eval", icon: "📈", help: "ROC",
  desc: "分類モデルの「当てたいクラス」の見つけやすさを曲線で比べます。AUC が 1 に近いほど良いモデル。しきい値を動かして運用の基準を決められます。",
  inputs: [{ name: "Predictions", type: "Predictions" }],
  params: { pos: "", thr: 0.5, model: 0 },
  panelSize: [820, 520],
  run(inp, p, node) {
    const pr = inp.Predictions;
    if (pr.task !== "classification") throw new UserError("ROC 曲線は分類（カテゴリを当てる）モデルの評価に使います。回帰では Test & Score の RMSE・R² を見てください。");
    const pos = pr.classes.includes(p.pos) ? p.pos : pr.classes[pr.classes.length === 2 ? 1 : 0];
    const cs = curves(pr, pos);
    if (!cs.length) throw new UserError("確率を出せるモデルがありません（kNN・ロジスティック回帰・決定木・ランダムフォレスト・ナイーブベイズが使えます）。");
    node.state.badge = `AUC ${fmt(Math.max(...cs.map((c) => c.auc ?? 0)))}`;
    return {};
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const fpos = select({ label: "当てたいクラス（陽性）", options: [], value: "", onChange: (v) => api.set({ pos: v }) });
    const fmodel = select({ label: "しきい値を調べるモデル", options: [], value: "", onChange: (v) => { api.node.params.model = +v; draw(); api.set({ model: +v }, false); } });
    const fthr = slider({ label: "しきい値（この確率以上を陽性と予測）", min: 0.01, max: 0.99, step: 0.01, value: api.params.thr, onInput: (v) => { api.node.params.thr = v; draw(); api.set({ thr: v }, "debounce"); } });
    const stats = h("div", { class: "roc-stats", "aria-live": "polite" });
    const pick = h("button", { type: "button", class: "btn" }, "陽性と予測された行を選ぶ");
    controls.append(fpos, fmodel, fthr, stats, pick, note("しきい値を下げると見逃し（FN）が減る代わりに誤検知（FP）が増えます。業務で許せる誤検知の量から決めましょう。"));
    const box = h("div", { class: "pn-chart roc-box" }), legend = h("div", { class: "sc-legend" });
    view.append(box, legend);
    let cs = [], cur = null;
    pick.addEventListener("click", (e) => {
      if (!cur) return;
      const ids = cur.ids.filter((_, i) => cur.scores[i] >= api.params.thr);
      storeSelect(ids, { mode: modeFromEvent(e), source: api.node.id, data: api.inputs.Predictions.data });
    });
    function draw() {
      const pr = api.inputs.Predictions;
      if (!pr || api.node.status === "error" || pr.task !== "classification") { box.innerHTML = ""; legend.innerHTML = ""; stats.innerHTML = ""; return emptyView(box, api.node.message || "Test & Score か Predictions の出力をつなぎます。"); }
      const pos = pr.classes.includes(api.params.pos) ? api.params.pos : pr.classes[pr.classes.length === 2 ? 1 : 0];
      fpos.set(pr.classes.map((c) => ({ value: c, label: c })), pos);
      cs = curves(pr, pos);
      if (!cs.length) return;
      const mi = Math.min(cs.length - 1, api.params.model || 0);
      fmodel.set(cs.map((c, i) => ({ value: i, label: c.name })), mi);
      cur = cs[mi];
      const W = Math.max(260, Math.min(box.clientWidth || 420, (box.clientHeight || 400) + 40)), S = W - 50;
      const X = (v) => 40 + v * S, Y = (v) => 10 + (1 - v) * S;
      const thr = api.params.thr;
      let tp = 0, fp = 0, fn = 0, tn = 0;
      cur.scores.forEach((s, i) => { const p = s >= thr, a = cur.labels[i]; if (p && a) tp++; else if (p) fp++; else if (a) fn++; else tn++; });
      const tpr = tp / (tp + fn || 1), fpr = fp / (fp + tn || 1);
      box.innerHTML = `<svg width="${W}" height="${W}" viewBox="0 0 ${W} ${W}" role="img" aria-label="ROC 曲線">
        ${[0, 0.25, 0.5, 0.75, 1].map((t) => `<line class="grid" x1="${X(t)}" x2="${X(t)}" y1="${Y(0)}" y2="${Y(1)}"/><line class="grid" x1="${X(0)}" x2="${X(1)}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${X(t)}" y="${Y(0) + 14}" text-anchor="middle">${t}</text><text class="ax" x="${X(0) - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`).join("")}
        <line class="refline" x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}"/>
        <text class="ref-t" x="${X(0.97)}" y="${Y(0.97) + 16}" text-anchor="end" transform="rotate(-45 ${X(0.97)} ${Y(0.97) + 16})">でたらめ（AUC 0.5）</text>
        ${cs.map((c, k) => `<path d="${c.pts.map((p, j) => `${j ? "L" : "M"}${X(p.fpr).toFixed(1)},${Y(p.tpr).toFixed(1)}`).join("")}" fill="none" stroke="${pal(k)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${k === mi || cs.length === 1 ? "" : 'stroke-opacity=".55"'}/>`).join("")}
        <line class="xhair" x1="${X(fpr)}" x2="${X(fpr)}" y1="${Y(tpr)}" y2="${Y(0)}"/><line class="xhair" x1="${X(0)}" x2="${X(fpr)}" y1="${Y(tpr)}" y2="${Y(tpr)}"/>
        <g class="roc-hit" tabindex="0" role="img" aria-label="しきい値 ${thr}：再現率 ${fmt(tpr)}・誤検知率 ${fmt(fpr)}"><circle cx="${X(fpr)}" cy="${Y(tpr)}" r="12" fill="transparent"/><circle class="roc-op" cx="${X(fpr)}" cy="${Y(tpr)}" r="5" fill="${pal(mi)}"/></g>
        <text class="val" x="${X(fpr) + 9}" y="${Y(tpr) + 15}">しきい値 ${thr}</text>
        <text class="ax-t" x="${X(0.5)}" y="${W - 2}" text-anchor="middle">偽陽性率（誤検知の割合）</text>
        <text class="ax-t" transform="translate(11,${Y(0.5)}) rotate(-90)" text-anchor="middle">真陽性率（再現率）</text></svg>`;
      legend.innerHTML = cs.map((c, k) => `<span><i class="lg-line" style="background:${pal(k)}"></i>${esc(c.name)}　AUC <b>${fmt(c.auc)}</b></span>`).join("");
      bindTips(box, ".roc-hit", () => ({ value: `再現率 ${fmt(tpr)}`, label: `${cur.name}・しきい値 ${thr}`, note: `誤検知率 ${fmt(fpr)}・適合率 ${fmt(tp + fp ? tp / (tp + fp) : 0)}` }));
      const prec = tp + fp ? tp / (tp + fp) : 0;
      stats.innerHTML = `<table class="cm-mini"><tr><th></th><th>陽性と予測</th><th>陰性と予測</th></tr><tr><th>実際に陽性</th><td class="ok">TP ${tp}</td><td class="ng">FN ${fn}</td></tr><tr><th>実際に陰性</th><td class="ng">FP ${fp}</td><td class="ok">TN ${tn}</td></tr></table>
        <p class="pn-kpi">適合率 <b>${fmt(prec)}</b> ${helpBtn("適合率").outerHTML}　再現率 <b>${fmt(tpr)}</b> ${helpBtn("再現率").outerHTML}<br>正解率 ${pct((tp + tn) / (cur.scores.length || 1))}　陽性と予測 ${tp + fp}件</p>`;
    }
    let sz = "";
    const ro = new ResizeObserver(() => { const k = Math.round(box.clientWidth / 4) + "x" + Math.round(box.clientHeight / 4); if (k !== sz) { sz = k; draw(); } });
    ro.observe(box);
    return {
      update: draw,
      canExport: () => !!cur,
      exportCSV() { saveCSV(`ROC_${cur.name}`, ["しきい値", "偽陽性率", "真陽性率"], cur.pts.map((p) => [Number.isFinite(p.thr) ? p.thr : "", p.fpr, p.tpr])); },
      destroy: () => ro.disconnect(),
    };
  },
});
