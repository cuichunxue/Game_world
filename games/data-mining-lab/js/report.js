// report.js — 報告用の 1 枚（レポート）の中身を組み立てる。画面に依存しない
// 元データの行は含めない（集計した数字とグラフだけ）。すべての文字は esc を通す
import { esc, fmt, pct } from "./util.js";
import { analyze, focusClass } from "./insight.js";
import { ratioOf } from "./measure.js";

/** 気づきの結果 → レポートの材料（題名・結論の下書き・根拠・データの注意） */
export function buildReport(d, src = {}) {
  const list = analyze(d), ev = list.filter((x) => x.kind).slice(0, 3);
  const tcol = d.columns.find((c) => c.name === d.target), focus = tcol?.type === "cat" ? focusClass(d.rows, d.target) : null;
  const ratio = ratioOf(d);
  const subject = ratio ? ratio.name : !d.target ? "" : focus != null ? `${d.target}＝${focus}` : d.target;
  const meta = [["対象データ", `${src.fileName || d.name || "データ"}（${d.rows.length.toLocaleString()}行 × ${d.columns.length}列）`]];
  if (src.total && src.total !== d.rows.length) meta[0][1] += `　※元の ${src.total.toLocaleString()}行から絞り込み・加工したもの`;
  const date = d.columns.find((c) => c.date && c.values?.length);
  if (date) { const v = d.rows.map((r) => r[date.name]).filter((x) => x != null).sort(); if (v.length) meta.push(["期間", v[0] === v.at(-1) ? v[0] : `${v[0]} 〜 ${v.at(-1)}`]); }
  if (focus != null) {
    const known = d.rows.filter((r) => r[d.target] != null), k = known.filter((r) => r[d.target] === focus).length;
    meta.push([subject, `${k.toLocaleString()}件（全体の ${pct(k / known.length)}）`]);
  }
  if (ratio) {
    let n = 0, k = 0;
    for (const r of d.rows) { const m = ratio.n(r); if (m > 0) { n += m; k += ratio.k(r); } }
    if (n) meta.push([ratio.name, `${pct(k / n)}（${ratio.how}＝${k.toLocaleString()}÷${n.toLocaleString()}）`]);
  }
  let conclusion;
  if (ev.length && !subject) conclusion = ev.map((x) => `・${x.short}`).join("\n");
  else if (ev.length) conclusion = `「${subject}」について分かったことは、次の ${ev.length}点です。\n${ev.map((x) => `・${x.short}`).join("\n")}`;
  else if (d.target) conclusion = `「${subject}」とはっきり関係する列は、1列ずつ見た範囲では見つかりませんでした。`;
  else conclusion = "";
  const notes = [];
  if (src.tidy?.length) notes.push(...src.tidy);
  if (src.edits) notes.push(`読み込んだ後に、${src.edits.toLocaleString()}行のセルを手で修正しています。`);
  const miss = d.columns.map((c) => [c.name, d.rows.reduce((a, r) => a + (r[c.name] == null), 0)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
  if (miss.length) notes.push(`値のないセルがあります：${miss.slice(0, 4).map(([n, k]) => `${n} ${k.toLocaleString()}件`).join("、")}${miss.length > 4 ? ` ほか ${miss.length - 4}列` : ""}。`);
  return { title: subject ? `「${subject}」の要因分析` : "データ分析レポート", meta, conclusion, evidence: ev, notes };
}

/** 割合の差を示す表つき横棒 */
export function rateTable(x) {
  const g = [...x.groups].sort((a, b) => b.k / b.n - a.k / a.n), show = g.slice(0, 10), max = Math.max(...g.map((r) => r.k / r.n), 1e-9);
  return `<table class="rate"><thead><tr><th>${esc(x.col)}</th>${(x.heads || ["件数", x.focus, "割合"]).map((c) => `<th class="n">${esc(c)}</th>`).join("")}<th class="b"></th></tr></thead><tbody>${show.map((r) => `<tr><td>${esc(r.v)}</td><td class="n">${r.n.toLocaleString()}</td><td class="n">${r.k.toLocaleString()}</td><td class="n"><b>${pct(r.k / r.n)}</b></td><td class="b"><i style="width:${((r.k / r.n / max) * 100).toFixed(1)}%"></i></td></tr>`).join("")}</tbody></table>${g.length > show.length ? `<p class="cap">割合の高い 10件を表示（全 ${g.length}件）</p>` : ""}`;
}
/** 見出しと行の配列 → 表 */
export function plainTable(head, rows, max = 20) {
  const isN = (v) => typeof v === "number";
  return `<table class="plain"><thead><tr>${head.map((c, i) => `<th${rows.length && isN(rows[0][i]) ? ' class="n"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, max).map((r) => `<tr>${r.map((v) => `<td${isN(v) ? ' class="n"' : ""}>${esc(fmt(v))}</td>`).join("")}</tr>`).join("")}</tbody></table>${rows.length > max ? `<p class="cap">先頭の ${max}行を表示（全 ${rows.length.toLocaleString()}行）</p>` : ""}`;
}
export const lines = (s) => esc(String(s || "").trim()).replace(/\r?\n/g, "<br>");

const CSS = `
*{box-sizing:border-box}body{margin:0;background:#fff;color:#171c26;font:13px/1.65 "Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI",Meiryo,system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:26px 28px}
h1{font-size:21px;line-height:1.4;margin:0 0 8px}h2{font-size:14px;margin:18px 0 6px;padding-bottom:3px;border-bottom:1px solid #c2c2c2}h3{font-size:13px;line-height:1.55;margin:0 0 6px;font-weight:600}
.meta{display:grid;grid-template-columns:max-content 1fr;gap:1px 14px;margin:0;font-size:12px;color:#5c6370}.meta dt{font-weight:600}.meta dd{margin:0;color:#171c26}
.concl{font-size:14.5px;line-height:1.75;margin:0;padding:10px 14px;background:#f3f4f6;border-radius:8px}
section.fig{margin:0 0 14px;break-inside:avoid}.fig img{display:block;max-width:100%;height:auto}
.lg{display:flex;flex-wrap:wrap;gap:3px 14px;font-size:11.5px;margin-top:4px}.lg span{display:inline-flex;align-items:center;gap:5px}.lg svg{flex:none}
table{border-collapse:collapse;width:100%;font-size:12px}th,td{padding:3px 8px;border-bottom:1px solid #e1e4ea;text-align:left;font-weight:400}th{color:#5c6370;font-size:11.5px}.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}b{font-weight:650}
.rate .b{width:42%}.rate i{display:block;height:14px;min-width:2px;background:#257de0;border-radius:0 4px 4px 0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cap,.foot{font-size:11px;color:#5c6370;margin:4px 0 0}.foot{margin-top:16px;padding-top:6px;border-top:1px solid #e1e4ea}ul{margin:0;padding-left:1.3em;font-size:12px}
[hidden]{display:none!important}.concl{-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{size:A4;margin:13mm}@media print{main{padding:0;max-width:none}h2{break-after:avoid}}`;

/**
 * レポート 1 枚分の HTML（単体で開ける。外部のファイルは読み込まない）
 * @param r { title, date, meta, conclusion, next, evidence:[{ id, head, html }], extra:[{ id, head, html, off }], notes }
 */
export function reportHTML(r) {
  const fig = (x) => `<section class="fig" data-id="${esc(x.id)}"${x.off ? " hidden" : ""}><h3>${esc(x.head)}</h3>${x.html}</section>`;
  const group = (id, name, xs) => (xs.length ? `<div data-group="${id}"${xs.every((x) => x.off) ? " hidden" : ""}><h2>${name}</h2>${xs.map(fig).join("")}</div>` : "");
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.title)}</title><style>${CSS}</style></head><body><main>
<h1 id="r-title">${esc(r.title)}</h1><dl class="meta"><dt>作成日</dt><dd>${esc(r.date)}</dd>${r.meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
<div id="r-concl-box"${r.conclusion ? "" : " hidden"}><h2>結論</h2><p class="concl" id="r-concl">${lines(r.conclusion)}</p></div>
<div id="r-next-box"${r.next ? "" : " hidden"}><h2>次にすること</h2><p id="r-next" style="margin:0">${lines(r.next)}</p></div>
${group("ev", "根拠", r.evidence)}${group("ex", "参考", r.extra)}
${r.notes.length ? `<h2>データについて</h2><ul>${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
<p class="foot">${r.evidence.length ? "「分かったこと」には、偶然では説明しにくい差や変化（有意水準 1%、調べた数で補正）だけを載せています。" : ""}関係があっても、それが原因とは限りません。データ発見ラボで作成。</p>
</main></body></html>`;
}
