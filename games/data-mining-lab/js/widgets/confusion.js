// widgets/confusion.js — Confusion Matrix：混同行列。LK-12 セルのクリックで該当データ（誤分類など）を抽出
import { register, UserError } from "../registry.js";
import { h, esc, pct } from "../util.js";
import { bus, select as storeSelect, modeFromEvent, setFilter, store } from "../store.js";
import { emptyView } from "./_shared.js";
import { layout, select, note } from "../ui.js";
import { helpBtn } from "../glossary.js";

register({
  type: "confusion", name: "Confusion Matrix", category: "eval", icon: "🧩", help: "混同行列",
  desc: "正解と予測の組み合わせを数えた表です。セルをクリックすると、そのデータだけを取り出します。",
  inputs: [{ name: "Predictions", type: "Predictions" }],
  outputs: [{ name: "Selection", type: "Selection" }],
  params: { model: 0 },
  panelSize: [660, 470],
  run(inp, p, node) {
    const pr = inp.Predictions;
    if (pr.task !== "classification") throw new UserError("混同行列は分類（カテゴリを当てる）のときに使います。回帰の成績は Test & Score の RMSE で見ましょう。");
    const ok = pr.models.filter((m) => !m.error && m.ids);
    if (!ok.length) throw new UserError("成績が計算できたモデルがありません。");
    const m = ok[Math.min(p.model, ok.length - 1)];
    const K = pr.classes.length, idx = new Map(pr.classes.map((c, i) => [c, i]));
    const cells = Array.from({ length: K }, () => Array.from({ length: K }, () => []));
    m.ids.forEach((id, i) => { const a = idx.get(m.actual[i]), b = idx.get(m.pred[i]); if (a != null && b != null) cells[a][b].push(id); });
    node.state.cm = { cells, model: m, models: ok };
    const miss = cells.reduce((s, row, a) => s + row.reduce((t, c, b) => t + (a !== b ? c.length : 0), 0), 0);
    node.state.badge = `はずれ ${miss}`;
    const sel = node.state.sel;
    const rows = sel ? pr.data.rows.filter((r) => sel.has(r._id)) : [];
    return { Selection: rows.length ? { ...pr.data, rows, isSelection: true } : null };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const msel = select({ label: "モデル", options: [], value: api.params.model, onChange: (v) => api.set({ model: +v }) });
    const missBtn = h("button", { type: "button", class: "btn" }, "❌ 誤分類をすべて抽出");
    controls.append(msel, missBtn, note("行＝正解、列＝予測。対角線（✓）が当たり、それ以外（✗）がはずれです。"));
    const pick = (ids, e, label, mis) => {
      const pr = api.inputs.Predictions;
      api.node.state.sel = new Set(ids);
      storeSelect(ids, { mode: modeFromEvent(e), source: api.node.id, data: pr.data });
      setFilter(ids, label, api.node.id);
      api.engine.invalidate(api.node.id);
      if (mis) bus.emit("cm:misclick", { n: ids.length });
      bus.emit("toast", { msg: `${label}：${ids.length}件を取り出しました。表とグラフで確認できます。` });
    };
    missBtn.addEventListener("click", (e) => {
      const cm = api.node.state.cm;
      if (!cm) return;
      const ids = cm.cells.flatMap((row, a) => row.flatMap((c, b) => (a !== b ? c : [])));
      if (ids.length) pick(ids, e, "誤分類されたデータ", true);
    });
    view.addEventListener("click", (e) => {
      const td = e.target.closest("[data-a]");
      if (!td) return;
      const cm = api.node.state.cm, pr = api.inputs.Predictions;
      const a = +td.dataset.a, b = +td.dataset.b, ids = cm.cells[a][b];
      if (!ids.length) return;
      pick(ids, e, `正解「${pr.classes[a]}」→ 予測「${pr.classes[b]}」`, a !== b);
    });
    function update() {
      const cm = api.node.state.cm, pr = api.inputs.Predictions;
      if (!cm || !api.outputs || api.node.status !== "done") return emptyView(view, api.node.message || "Test & Score か Predictions をつなぐと表示されます。");
      msel.set(cm.models.map((m, i) => ({ value: i, label: m.name })), Math.min(api.params.model, cm.models.length - 1));
      const K = pr.classes.length, max = Math.max(1, ...cm.cells.flat().map((c) => c.length));
      const total = cm.cells.flat().reduce((s, c) => s + c.length, 0);
      const sel = store.filter?.source === api.node.id ? store.filter.ids : null;
      view.innerHTML = `<h4>${esc(cm.model.name)} の混同行列 ${helpBtn("混同行列").outerHTML}</h4><div class="cm-wrap"><table class="cm"><thead><tr><th class="corner">正解 ＼ 予測</th>${pr.classes.map((c) => `<th>${esc(c)}</th>`).join("")}<th>合計</th></tr></thead><tbody>
      ${cm.cells.map((row, a) => `<tr><th>${esc(pr.classes[a])}</th>${row.map((c, b) => {
        const ok = a === b, n = c.length, alpha = n / max;
        const active = sel && n && c.every((id) => sel.has(id)) && sel.size === n;
        return `<td data-a="${a}" data-b="${b}" class="${ok ? "ok" : "ng"}${n ? "" : " zero"}${active ? " act" : ""}" style="--a:${0.12 + alpha * 0.75}" tabindex="${n ? 0 : -1}" role="button" aria-label="正解 ${esc(pr.classes[a])}、予測 ${esc(pr.classes[b])}：${n}件"><b>${ok ? "✓" : n ? "✗" : ""} ${n}</b><small>${pct(n / (row.reduce((s, x) => s + x.length, 0) || 1))}</small></td>`;
      }).join("")}<td class="sum">${row.reduce((s, x) => s + x.length, 0)}</td></tr>`).join("")}
      </tbody></table></div><p class="pn-kpi">正解率 <b>${pct(cm.cells.reduce((s, row, a) => s + row[a].length, 0) / (total || 1))}</b>（${total}件中）</p>`;
      view.querySelectorAll("td[data-a]").forEach((td) => td.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); td.click(); } }));
    }
    api.on("filter", update);
    return { update };
  },
});
