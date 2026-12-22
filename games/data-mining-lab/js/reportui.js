// reportui.js — 「レポート」：気づきの結論と根拠、開いているグラフを 1 枚にまとめ、印刷（PDF）・HTML で渡す
import { engine } from "./engine.js";
import { store, bus } from "./store.js";
import { h, esc, fmt, pct, download, isDark } from "./util.js";
import { AGGS } from "./agg.js";
import { baseline } from "./ml/common.js";
import { barData, autoBar, barLabel } from "./charts/bardata.js";
import { renderBar } from "./charts/bar.js";
import { flagAsNum } from "./csv.js";
import { renderBoxPlot } from "./charts/boxplot.js";
import { imageDataURL, legendHTML } from "./export.js";
import { openCharts } from "./panel.js";
import { buildReport, reportHTML, rateTable, plainTable, lines } from "./report.js";

const JA = { distributions: "分布", scatter: "散布図", boxplot: "箱ひげ図", heatmap: "相関ヒートマップ", barchart: "グラフ", roc: "ROC 曲線", mt: "MT法（異常度の推移）", importance: "特徴量の重要度", kmeans: "k-Means" };
const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
let draft = null, busy = false; // 書きかけの文章（同じ結果のあいだは、閉じても残す）

/** レポートの対象データ：開いている「気づき」→ 置いてある「気づき」→ 最初の元データ */
function pickData(charts) {
  const ins = engine.byType("insights").filter((n) => n.inputs?.Data?.rows?.length);
  const node = ins.find((n) => charts.some((c) => c.node === n)) || ins[0];
  const srcNode = node ? null : [...engine.nodes.values()].find((n) => n.def.source && n.outputs?.Data?.rows?.length);
  const d = node ? node.inputs.Data : srcNode?.outputs.Data;
  if (!d) return null;
  let src = srcNode || engine.upstreamOf(node.id, "Data")[0]?.node;
  for (let i = 0; src && !src.def.source && i < 50; i++) src = engine.upstreamOf(src.id)[0]?.node;
  const raw = src?.outputs?.Data, lo = (src?.num ?? 0) * 1e7;
  return { d, src: { fileName: src?.params.fileName, total: raw?.rows.length, tidy: src?.state.tidy, edits: src ? Object.keys(store.edits).filter((id) => +id >= lo && +id < lo + 1e7).length : 0 } };
}

function scoreTable(pr) {
  const cls = pr.task === "classification", ms = pr.models.filter((m) => m.metrics), b = cls && ms[0] ? baseline(ms[0].metrics) : null;
  const rows = ms.map((m) => (cls ? [m.name, pct(m.metrics.acc), fmt(m.metrics.recall), fmt(m.metrics.f1)] : [m.name, fmt(m.metrics.rmse), fmt(m.metrics.r2)]));
  return plainTable(cls ? ["モデル", "正解率", "再現率", "F1"] : ["モデル", "RMSE", "R²"], rows) + (b ? `<p class="cap">比べる基準：全部「${esc(b.cls)}」と答えた場合の正解率 ${pct(b.acc)}</p>` : "");
}

/** 開いているパネル → 参考の図表。元データの行をそのまま見せる表は載せない */
async function collectExtra(charts) {
  const out = [];
  for (const c of charts) {
    const n = c.node, id = "x-" + n.id, off = true; // 既定は結論と根拠だけの 1 枚。参考は選んで足す
    if (n.type === "groupby" && n.outputs?.Data) {
      const t = n.outputs.Data, keys = new Set(n.params.mode === "pivot" ? [t.columns[0]?.name] : n.params.keys), P = n.params;
      out.push({ id, off, label: "集計表", head: P.mode === "pivot" ? `${P.rowKey} × ${P.colKey} の集計（${P.valFn === "count" ? "" : P.valCol + "の"}${AGGS[P.valFn]?.ja || ""}）` : P.keys.length ? `${P.keys.join("・")}ごとの集計` : "全体の集計", html: plainTable(t.columns.map((x) => x.name), t.rows.map((r) => t.columns.map((x) => (keys.has(x.name) && r[x.name] != null ? String(r[x.name]) : r[x.name])))) });
    } else if (n.type === "testscore" && n.outputs?.Predictions) {
      const pr = n.outputs.Predictions;
      out.push({ id, off, label: "予測モデルの成績", head: `「${pr.target}」を予測するモデルの成績（学習に使っていないデータで測定）`, html: scoreTable(pr) });
    } else if (c.chart) {
      const name = c.chart.querySelector('svg[role="img"]')?.getAttribute("aria-label") || (n.def.outputs.some((o) => o.type === "Model") && n.type !== "kmeans" ? `${n.def.name}の判定の境目` : JA[n.type] || n.def.name);
      const filtered = store.filter && store.filter.source !== n.id;
      const img = await imageDataURL(c.chart);
      out.push({ id, off, label: name, head: name + (filtered ? `（絞り込み中：${store.filter.label}）` : ""), html: `<img alt="${esc(name)}" src="${img.url}" width="${img.w}">${legendHTML(c.win)}` });
    }
  }
  return out;
}

/** 根拠の図：割合は表つきの横棒、平均の差は箱ひげ図 */
async function collectEvidence(d, ev) {
  const out = [];
  for (const [i, x] of ev.entries()) {
    const e = { id: "e" + i, label: x.short, head: x.short, html: "" };
    if (x.kind === "rate") e.html = rateTable(x);
    else {
      const box = h("div", { class: "rp-stage" });
      document.body.append(box);
      const trend = x.kind === "change";
      if (trend) box.classList.add("barbox");
      const [col, group] = x.kind === "mean" ? [x.col, d.target] : [d.target, x.col];
      const keep = [store.filter, store.selected, store.hover]; // 根拠は、絞り込みや選択に左右されない全体の図にする
      store.filter = null; store.selected = new Set(); store.hover = null;
      try { if (trend) { const v = flagAsNum(d), p = autoBar(v, { ...x.act.params, top: 20 }); renderBar(box, { ...barData(v, p, null), kind: "line", yLabel: barLabel(p) }); } else renderBoxPlot(box, { rows: d.rows, col, group, groupValues: d.columns.find((c) => c.name === group)?.values?.slice(0, 12), onBox() {} }); } finally { [store.filter, store.selected, store.hover] = keep; }
      await frame();
      const img = await imageDataURL(box), lg = trend ? legendHTML(box) : "";
      box.remove();
      if (trend) { e.html = `<img alt="${esc(x.short)}" src="${img.url}" width="${img.w}">${lg}`; out.push(e); continue; }
      e.html = `<img alt="${esc(`${group}ごとの${col}の箱ひげ図`)}" src="${img.url}" width="${img.w}"><p class="cap">${esc(col)}。箱＝真ん中の半分のデータ、太線＝中央値、◇＝平均、○＝外れ値</p>`;
    }
    out.push(e);
  }
  return out;
}

export async function openReport() {
  if (busy || document.querySelector("dialog.rp[open]")) return;
  const charts = openCharts(), picked = pickData(charts);
  if (!picked) return bus.emit("toast", { msg: "先にデータを読み込んでください（Excel から貼り付け、または CSV）。", type: "warn" });
  busy = true;
  const veil = h("div", { class: "rp-veil", role: "status" }, "レポートを作成しています…"), root = document.documentElement, was = root.dataset.theme, dark = isDark();
  document.body.append(veil);
  let r;
  try {
    // 紙に載せる図は、画面が暗い配色でも明るい配色で描く
    if (dark) { root.dataset.theme = "light"; bus.emit("theme"); }
    await frame();
    r = buildReport(picked.d, picked.src);
    r.evidence = await collectEvidence(picked.d, r.evidence);
    r.extra = await collectExtra(charts);
  } catch (e) {
    console.error(e);
    return bus.emit("toast", { msg: "レポートを作成できませんでした：" + e.message, type: "error" });
  } finally {
    if (dark) { if (was) root.dataset.theme = was; else delete root.dataset.theme; bus.emit("theme"); }
    veil.remove();
    busy = false;
  }
  r.date = new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" });
  const auto = JSON.stringify([r.title, r.conclusion, r.meta]);
  if (draft?.auto === auto) Object.assign(r, { title: draft.title, conclusion: draft.conclusion, next: draft.next });
  else draft = { auto, title: r.title, conclusion: r.conclusion, next: "" };
  show(r);
}

function show(r) {
  const view = h("iframe", { class: "rp-view", title: "レポートの見本" });
  const doc = () => view.contentDocument, $ = (s) => doc().querySelector(s);
  const field = (key, label, el, apply) => {
    el.value = r[key] || "";
    el.addEventListener("input", () => { r[key] = draft[key] = el.value; apply(el.value); });
    return h("label", { class: "rp-f" }, h("b", {}, label), el);
  };
  const text = (id) => (v) => { $(`#r-${id}`).innerHTML = lines(v); $(`#r-${id}-box`).hidden = !v.trim(); };
  const checks = (xs) => xs.map((x) => {
    const c = h("input", { type: "checkbox" });
    c.checked = !x.off;
    c.addEventListener("change", () => {
      x.off = !c.checked;
      const s = $(`[data-id="${x.id}"]`), g = s.closest("[data-group]");
      s.hidden = x.off;
      g.hidden = ![...g.querySelectorAll(".fig")].some((f) => !f.hidden);
    });
    return h("label", { class: "rp-c" }, c, h("span", {}, x.label));
  });
  const print = () => {
    const old = document.title, back = () => { document.title = old; };
    document.title = r.title || "レポート"; // PDF のファイル名になる
    view.contentWindow.addEventListener("afterprint", back, { once: true });
    view.contentWindow.focus(); view.contentWindow.print();
    setTimeout(back, 60000);
  };
  const save = () => {
    const html = reportHTML({ ...r, evidence: r.evidence.filter((x) => !x.off), extra: r.extra.filter((x) => !x.off) });
    download(`${(r.title || "レポート").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60)}.html`, html, "text/html;charset=utf-8");
  };
  const dlg = h("dialog", { class: "rp", "aria-label": "レポート" },
    h("header", {}, h("h2", {}, "📄 レポート"),
      h("button", { type: "button", class: "btn primary", onclick: print }, "🖨 印刷・PDF で保存"),
      h("button", { type: "button", class: "btn", onclick: save }, "⤓ HTML で保存"),
      h("button", { type: "button", class: "pn-close", "aria-label": "閉じる", onclick: () => dlg.close() }, "×")),
    h("div", { class: "rp-body" },
      h("div", { class: "rp-side" },
        field("title", "題名", h("input", { type: "text" }), (v) => { $("#r-title").textContent = v; doc().title = v; }),
        field("conclusion", "結論（自動の下書き。書き直せます）", h("textarea", { rows: 7 }), text("concl")),
        field("next", "次にすること（任意）", h("textarea", { rows: 3, placeholder: "例：ラインBの温度設定の記録を確認する" }), text("next")),
        r.evidence.length ? h("fieldset", {}, h("legend", {}, "根拠"), ...checks(r.evidence)) : null,
        h("fieldset", {}, h("legend", {}, "参考に足す（開いているグラフ・集計表）"), ...checks(r.extra),
          h("p", { class: "pn-note" }, `${r.extra.length ? "多く足すと 2枚以上になります。ほかも" : "グラフや集計表も"}載せたいときは、そのパネルを開いてから「レポート」を押してください。`)),
        h("p", { class: "pn-note" }, "🔒 元データの行は載りません（集計した数字とグラフだけ）。図表に氏名などが含まれていないかは、渡す前に確かめてください。")),
      view));
  dlg.addEventListener("keydown", (e) => e.stopPropagation()); // 画面側のショートカット（保存・取り消しなど）を動かさない
  dlg.addEventListener("close", () => dlg.remove());
  view.addEventListener("load", () => doc().addEventListener("keydown", (e) => { if (e.key === "Escape") dlg.close(); })); // 見本の中にいても Esc で閉じる
  view.srcdoc = reportHTML(r);
  document.body.append(dlg);
  dlg.showModal();
}
