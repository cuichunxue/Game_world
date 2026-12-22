// widgets/testscore.js — Test & Score：交差検証（k 分割）またはホールドアウトでモデルの成績を測る（Web Worker で計算）
// 分類：正解率・適合率・再現率・F1・AUC・対数損失／回帰：RMSE・MAE・R²・MAPE。クラス別の成績と CSV 書き出し
import { register, UserError } from "../registry.js";
import { h, esc, fmt, pct } from "../util.js";
import { taskOf, classesOf, baseline } from "../ml/common.js";
import { stripData } from "../ml/remote.js";
import { bus } from "../store.js";
import { emptyView } from "./_shared.js";
import { layout, slider, note, seg } from "../ui.js";
import { helpBtn } from "../glossary.js";
import { saveCSV } from "../export.js";

const f3 = (v) => (v == null || Number.isNaN(v) ? "—" : v.toFixed(3));
const CLS_COLS = [["acc", "正解率", "正解率", pct], ["precision", "適合率", "適合率", f3], ["recall", "再現率", "再現率", f3], ["f1", "F1", "F1", f3], ["auc", "AUC", "AUC", f3]];
const REG_COLS = [["rmse", "RMSE", "RMSE", fmt], ["mae", "MAE", "MAE", fmt], ["r2", "R²", "R²", fmt], ["mape", "MAPE", "MAPE", pct]];

register({
  type: "testscore", name: "Test & Score", category: "eval", icon: "🏁", help: "交差検証",
  desc: "モデルの成績を、学習に使っていないデータで測ります（交差検証またはホールドアウト）。モデルはいくつでもつなげて比べられます。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Model", type: "Model", multi: true }],
  outputs: [{ name: "Predictions", type: "Predictions" }],
  params: { method: "cv", folds: 5, trainPct: 70, seed: 1 },
  panelSize: [880, 500],
  async run(inp, p, node, ctx) {
    const d = inp.Data;
    const task = taskOf(d);
    if (!task) throw new UserError("目的変数が設定されていません。「Select Columns」で当てたい列を選んでください。");
    const t0 = performance.now();
    const models = await Promise.all(inp.Model.map(async ({ value: m, from, title }) => {
      const base = { name: title, nodeId: from, kind: m.kind };
      try {
        const res = p.method === "holdout"
          ? await ctx.runTask(`ts:${node.id}:${from}`, "holdout", { kind: m.kind, params: m.learner.params, data: stripData(d), ratio: p.trainPct / 100, seed: p.seed })
          : await ctx.runCV(`ts:${node.id}:${from}`, { kind: m.kind, params: m.learner.params, data: d, folds: p.folds, seed: p.seed });
        return { ...base, ...res };
      } catch (e) {
        if (e.superseded) throw e;
        return { ...base, error: e.message };
      }
    }));
    const ok = models.filter((m) => !m.error);
    node.state.badge = ok.length ? (task === "classification" ? pct(Math.max(...ok.map((m) => m.metrics.acc))) : `RMSE ${fmt(Math.min(...ok.map((m) => m.metrics.rmse)))}`) : "";
    node.state.ms = performance.now() - t0;
    const out = { kind: p.method === "holdout" ? "holdout" : "cv", task, classes: classesOf(d), target: d.target, data: d, models, folds: p.folds, trainPct: p.trainPct };
    bus.emit("score", { node, pred: { ...out, kind: "cv" } });
    return { Predictions: out };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    const folds = slider({ label: "分割数 k", help: "交差検証", min: 2, max: 10, value: api.params.folds, onInput: (v) => api.set({ folds: v }, "debounce") });
    const train = slider({ label: "学習に使う割合", help: "ホールドアウト", min: 50, max: 90, step: 5, value: api.params.trainPct, format: (v) => v + "%", onInput: (v) => api.set({ trainPct: v }, "debounce") });
    const syncVis = () => { folds.hidden = api.params.method !== "cv"; train.hidden = api.params.method !== "holdout"; };
    controls.append(
      seg({ label: "検証の方法", value: api.params.method, options: [{ value: "cv", label: "交差検証" }, { value: "holdout", label: "ホールドアウト" }], onChange: (v) => { api.node.params.method = v; syncVis(); api.set({ method: v }); } }),
      folds, train,
      slider({ label: "乱数のシード", min: 1, max: 99, value: api.params.seed, onInput: (v) => api.set({ seed: v }, "debounce") }),
      note("交差検証：データを k 個に分けて「1つでテスト・残りで学習」を k 回くり返し平均します。ホールドアウト：一度だけ学習用とテスト用に分けます（大きなデータ向き）。"));
    syncVis();
    let prev = {}, openCls = null;
    view.addEventListener("click", (e) => { const b = e.target.closest("[data-cls]"); if (b) { openCls = openCls === b.dataset.cls ? null : b.dataset.cls; api.node.state.openCls = openCls; render(); } });
    function render() {
      const pr = api.outputs.Predictions;
      if (!pr) return emptyView(view, api.node.message || "Data と Model（ランダムフォレストなど）をつなぐと、成績が出ます。");
      const cls = pr.task === "classification", COLS = cls ? CLS_COLS : REG_COLS;
      const main = cls ? "acc" : "rmse", better = (a, b) => (cls ? a > b : a < b);
      const rows = pr.models.map((m) => ({ m, v: m.error ? null : m.metrics[main] }));
      const best = rows.filter((r) => r.v != null).reduce((b, r) => (!b || better(r.v, b.v) ? r : b), null);
      const maxR = Math.max(1e-9, ...rows.map((r) => r.v || 0));
      const method = pr.kind === "holdout" ? `ホールドアウト（学習 ${pr.trainPct}%・テスト ${100 - pr.trainPct}%）` : `${pr.folds}分割交差検証`;
      const nTest = rows.find((r) => r.m.testSize)?.m.testSize;
      let html = `<p class="pn-kpi">${esc(pr.data.name || "")}　目的変数：<b>${esc(pr.target)}</b>（${cls ? "分類" : "回帰"}）　${method}${nTest ? `・テスト ${nTest}行` : ""}${api.node.state.ms ? `　<small>${(api.node.state.ms / 1000).toFixed(1)}秒</small>` : ""}</p>
        <div class="score-wrap"><table class="score"><thead><tr><th>モデル</th>${COLS.map(([, lab, term]) => `<th>${lab} ${helpBtn(term).outerHTML}</th>`).join("")}${cls ? "<th></th>" : ""}</tr></thead><tbody>`;
      for (const { m, v } of rows) {
        if (m.error) { html += `<tr><td>${esc(m.name)}</td><td colspan="${COLS.length + (cls ? 1 : 0)}" class="err">⚠ ${esc(m.error)}</td></tr>`; continue; }
        const old = prev[m.nodeId], dv = old != null ? v - old : 0, up = cls ? dv > 0 : dv < 0;
        const delta = Math.abs(dv) > 1e-4 ? `<span class="delta ${up ? "up" : "down"}">${up ? "▲" : "▼"}${cls ? (Math.abs(dv) * 100).toFixed(1) + "pt" : fmt(Math.abs(dv))}</span>` : "";
        const w = cls ? v * 100 : (v / maxR) * 100;
        html += `<tr class="${best?.m === m ? "best" : ""}"><td>${best?.m === m ? "👑 " : ""}${esc(m.name)}</td>
          <td><div class="sbar"><i style="width:${w}%"></i><b>${COLS[0][3](v)}</b>${delta}</div></td>
          ${COLS.slice(1).map(([k, , , f]) => `<td>${m.metrics[k] == null || Number.isNaN(m.metrics[k]) ? "—" : f(m.metrics[k])}</td>`).join("")}
          ${cls ? `<td><button type="button" class="mini-btn" data-cls="${esc(m.nodeId)}" aria-expanded="${openCls === m.nodeId}">クラス別</button></td>` : ""}</tr>`;
        if (cls && openCls === m.nodeId) {
          html += `<tr class="sub"><td colspan="${COLS.length + 2}"><table class="score small"><thead><tr><th>クラス</th><th>適合率</th><th>再現率</th><th>F1</th><th>件数</th></tr></thead><tbody>${m.metrics.perClass.map((c) => `<tr><td>${esc(c.cls)}</td><td>${f3(c.precision)}</td><td>${f3(c.recall)}</td><td>${f3(c.f1)}</td><td>${c.support}</td></tr>`).join("")}</tbody></table></td></tr>`;
        }
      }
      // 成績が良すぎるときは「答えが混ざった列（リーク）」を疑うよう促す（実務で最も多い落とし穴）
      const okm = pr.models.filter((m) => m.metrics);
      const tooGood = okm.some((m) => (cls ? m.metrics.acc >= 0.995 : m.metrics.r2 != null && m.metrics.r2 >= 0.999));
      const base = cls && okm.length ? baseline(okm[0].metrics) : null;
      const none = base && okm.every((m) => m.metrics.acc <= base.acc);
      html += `</tbody></table></div>${base ? `<p class="${none ? "pn-msg m-warn" : "pn-note"}">${none ? "⚠ どのモデルも、" : "比べる基準："}全部「${esc(base.cls)}」と答えた場合の正解率 <b>${pct(base.acc)}</b>${none ? " を上回っていません。正解率ではなく、「クラス別」の再現率・適合率を見てください。" : ""}</p>` : ""}${tooGood ? `<p class="pn-msg m-warn">⚠ 成績が良すぎます。目的変数「${esc(pr.target)}」の答えそのもの、または結果が出た後にしか分からない値（返品後の金額、解約日など）が列に含まれていないか確認してください（リーク）。「特徴量の重要度」で極端に効いている列が手がかりになります。</p>` : ""}<p class="pn-note">💡 モデルの設定を動かすと、ここの成績もその場で変わります。続けて「ROC 曲線」「Confusion Matrix」をつなぐと、どこを間違えたか見られます。</p>`;
      view.innerHTML = html;
      prev = Object.fromEntries(rows.filter((r) => r.v != null).map((r) => [r.m.nodeId, r.v]));
    }
    return {
      update() { openCls = api.node.state.openCls ?? null; render(); },
      canExport: () => !!api.outputs.Predictions,
      exportCSV() {
        const pr = api.outputs.Predictions, cls = pr.task === "classification", COLS = cls ? CLS_COLS : REG_COLS;
        const extra = cls ? ["logloss"] : [];
        saveCSV(`成績_${pr.data.name || ""}`, ["モデル", "検証方法", ...COLS.map((c) => c[1]), ...extra, "エラー"],
          pr.models.map((m) => [m.name, pr.kind === "holdout" ? `ホールドアウト${pr.trainPct}%` : `${pr.folds}分割CV`, ...COLS.map(([k]) => m.metrics?.[k] ?? ""), ...extra.map((k) => m.metrics?.[k] ?? ""), m.error || ""]));
      },
    };
  },
});
