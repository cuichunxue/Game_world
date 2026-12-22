// insight.js — 「気づき」の中身：当てたい列と他の列の差・相関・欠損・外れ値を調べて文章にする（画面に依存しない）
// 差は「偶然では説明しにくい」ものだけを採り上げる（調べた列の数だけ基準を厳しくする＝ボンフェローニ補正）
import { esc, fmt, pct } from "./util.js";
import { columnOf, pearsonOf, boxStats, isNum } from "./ml/stats.js";
import { chi2Rates, welch, anova, summary } from "./ml/signif.js";
import { focusClass, ratioOf, byRatio, byTime } from "./measure.js";
export { focusClass };

const ALPHA = 0.01;
const groupCols = (d) => d.columns.filter((c) => c.type === "cat" && c.name !== d.target && !c.ignore && !c.date);

function byCategory(d, focus) {
  const cols = groupCols(d), out = [];
  for (const c of cols) {
    const g = new Map();
    for (const r of d.rows) {
      if (r[c.name] == null || r[d.target] == null) continue;
      let x = g.get(r[c.name]);
      if (!x) g.set(r[c.name], (x = { v: r[c.name], n: 0, k: 0 }));
      x.n++;
      if (r[d.target] === focus) x.k++;
    }
    const gs = [...g.values()].filter((x) => x.n >= 10);
    const t = chi2Rates(gs);
    if (!t || t.p >= ALPHA / cols.length) continue;
    const rate = (x) => x.k / x.n;
    const hi = gs.reduce((a, b) => (rate(b) > rate(a) ? b : a)), lo = gs.reduce((a, b) => (rate(b) < rate(a) ? b : a));
    const gap = rate(hi) - rate(lo), all = gs.reduce((a, x) => a + x.k, 0) / gs.reduce((a, x) => a + x.n, 0);
    if (gap < 0.05 && rate(hi) < rate(lo) * 2) continue; // 件数が多いだけで意味の小さい差は出さない
    out.push({ kind: "rate", col: c.name, focus, groups: gs, p: t.p, short: `${c.name}：${hi.v} の割合が ${pct(rate(hi))} と最も高い（全体 ${pct(all)}）`, icon: "🎯", score: 5 + gap,
      text: `<b>${esc(c.name)}</b> によって「${esc(d.target)}＝${esc(focus)}」の割合が違います。最も高いのは <b>${esc(hi.v)}：${pct(rate(hi))}</b>（${hi.n.toLocaleString()}件中 ${hi.k.toLocaleString()}件）、最も低いのは ${esc(lo.v)}：${pct(rate(lo))}（${lo.n.toLocaleString()}件中 ${lo.k.toLocaleString()}件）。偶然では説明しにくい差です。`,
      act: { label: "グラフで見る", type: "barchart", params: { x: c.name, fn: "share", group: "", kind: "bar", sort: "desc", stack: false, showValues: true } } });
  }
  return out;
}

function byNumber(d, focus, feats) {
  const out = [], who = /^\d+$/.test(focus) ? `${d.target}＝${focus}` : focus; // 「1 の平均は 1.41」では読めないので、列名を添える
  for (const f of feats) {
    const A = summary(), B = summary();
    for (const r of d.rows) if (isNum(r[f]) && r[d.target] != null) (r[d.target] === focus ? A : B).add(r[f]);
    const a = A.get(), b = B.get();
    if (a.n < 5 || b.n < 5) continue;
    const t = welch(a, b);
    if (!t || t.p >= ALPHA / feats.length) continue;
    const sd = Math.sqrt(((a.n - 1) * a.var + (b.n - 1) * b.var) / (a.n + b.n - 2)), es = Math.abs(a.mean - b.mean) / (sd || 1);
    if (es < 0.3) continue;
    out.push({ kind: "mean", col: f, p: t.p, short: `${f}：${who} の平均は ${fmt(a.mean)} で、それ以外の ${fmt(b.mean)} より${a.mean > b.mean ? "高い" : "低い"}`, icon: "🎯", score: 5 + Math.min(1, es / 3),
      text: `「${esc(d.target)}＝${esc(focus)}」では <b>${esc(f)}</b> が${a.mean > b.mean ? "高い" : "低い"}傾向です。平均は <b>${esc(who)}：${fmt(a.mean)}</b>、それ以外：${fmt(b.mean)}。偶然では説明しにくい差です。`,
      act: { label: "箱ひげ図で比べる", type: "boxplot", params: { col: f, group: "__target" } } });
  }
  return out;
}

/** 当てたい列が数値：グループごとの平均の差 */
function byGroupMean(d) {
  const cols = groupCols(d), out = [];
  for (const c of cols) {
    const g = new Map();
    for (const r of d.rows) {
      if (r[c.name] == null || !isNum(r[d.target])) continue;
      if (!g.has(r[c.name])) g.set(r[c.name], summary());
      g.get(r[c.name]).add(r[d.target]);
    }
    const gs = [...g].map(([v, s]) => ({ v, ...s.get() })).filter((x) => x.n >= 5);
    const t = anova(gs);
    if (!t || t.p >= ALPHA / cols.length || t.eta2 < 0.03) continue;
    const hi = gs.reduce((a, b) => (b.mean > a.mean ? b : a)), lo = gs.reduce((a, b) => (b.mean < a.mean ? b : a));
    out.push({ kind: "groupmean", col: c.name, p: t.p, short: `${c.name}：${hi.v} の平均が ${fmt(hi.mean)} と最も高い（最も低い ${lo.v} は ${fmt(lo.mean)}）`, icon: "🎯", score: 4 + t.eta2,
      text: `<b>${esc(c.name)}</b> によって「${esc(d.target)}」の平均が違います。最も高いのは <b>${esc(hi.v)}：${fmt(hi.mean)}</b>（${hi.n.toLocaleString()}件）、最も低いのは ${esc(lo.v)}：${fmt(lo.mean)}（${lo.n.toLocaleString()}件）。偶然では説明しにくい差です。`,
      act: { label: "箱ひげ図で比べる", type: "boxplot", params: { col: d.target, group: c.name } } });
  }
  return out;
}

export function analyze(d) {
  const out = [];
  const nums = d.columns.filter((c) => c.type === "num" && !c.ignore).map((c) => c.name);
  const feats = nums.filter((n) => n !== d.target);
  const tcol = d.columns.find((c) => c.name === d.target);
  const V = new Map(nums.map((c) => [c, columnOf(d.rows, c)])); // 列ごとに 1 回だけ取り出す（行数・列数が多いときのため）
  const vals = (f) => V.get(f).filter((v) => v === v), pearson = (_, a, b) => pearsonOf(V.get(a), V.get(b));
  const ratio = ratioOf(d);
  if (tcol?.type === "cat") {
    const focus = focusClass(d.rows, d.target);
    if (focus != null) {
      out.push(...[...byCategory(d, focus), ...byNumber(d, focus, feats)].sort((a, b) => b.score - a.score).slice(0, 5));
      if (!out.length) out.push({ icon: "🔎", score: 4, text: `「${esc(d.target)}＝${esc(focus)}」とはっきり関係する列は、1 列ずつ見た範囲では見つかりませんでした。件数が少ないか、複数の条件の組み合わせかもしれません。` });
    } else { // 3 クラス以上：クラス間の差が大きい数値の列を 1 つ
      let best = null;
      for (const f of feats) {
        const by = new Map(), al = summary();
        for (const r of d.rows) {
          if (!isNum(r[f])) continue;
          al.add(r[f]);
          if (r[d.target] == null) continue;
          if (!by.has(r[d.target])) by.set(r[d.target], summary());
          by.get(r[d.target]).add(r[f]);
        }
        const A = al.get(), tot = A.var * (A.n - 1);
        let between = 0;
        for (const x of by.values()) { const g = x.get(); between += g.n * (g.mean - A.mean) ** 2; }
        const eta = tot ? between / tot : 0;
        if (!best || eta > best.eta) best = { f, eta };
      }
      if (best && best.eta >= 0.14) /* 効果量の目安で「大きい」とされる値 */ out.push({ icon: "🎯", score: 3 + best.eta, text: `「${esc(d.target)}」を見分けるのに、<b>${esc(best.f)}</b> が特に効いていそうです（グループ間の差が全体の ${pct(best.eta)}）。`, act: { label: "箱ひげ図で比べる", type: "boxplot", params: { col: best.f, group: "__target" } } });
      else out.push({ icon: "🔎", score: 4, text: `「${esc(d.target)}」をはっきり見分けられる数値の列は、1 列ずつ見た範囲では見つかりませんでした。` });
    }
  } else if (tcol?.type === "num") {
    out.push(...(ratio ? byRatio(d, ratio) : byGroupMean(d)).sort((a, b) => b.score - a.score).slice(0, 3));
    // 率で比べるときは、個数ではなく率との関係を見る（生産数が多い日は不良数も多い、という当たり前の関係を出さない）
    const y = ratio && Float64Array.from(d.rows, (r) => { const n = ratio.n(r); return n > 0 ? ratio.k(r) / n : NaN; });
    const best = feats.filter((f) => !ratio?.dens.includes(f)).map((f) => ({ f, r: y ? pearsonOf(V.get(f), y) : pearson(d.rows, f, d.target) })).filter((x) => isNum(x.r)).sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0];
    if (best && Math.abs(best.r) > 0.3 && ratio) out.push({ icon: "🎯", score: 3 + Math.abs(best.r), text: `${esc(ratio.name)}と最も関係が強いのは <b>${esc(best.f)}</b> です（r = ${best.r.toFixed(2)}）。` });
    else if (best && Math.abs(best.r) > 0.3) out.push({ icon: "🎯", score: 3 + Math.abs(best.r), text: `「${esc(d.target)}」と最も関係が強いのは <b>${esc(best.f)}</b> です（r = ${best.r.toFixed(2)}）。`, act: { label: "散布図で見る", type: "scatter", params: { x: best.f, y: d.target } } });
  }
  else if (!tcol && ratio) out.push(...byRatio(d, ratio).sort((a, b) => b.score - a.score).slice(0, 3));
  out.push(...byTime(d));
  // 強い相関
  const pairs = [];
  for (let i = 0; i < feats.length; i++) for (let j = i + 1; j < feats.length; j++) { const r = pearson(d.rows, feats[i], feats[j]); if (isNum(r) && Math.abs(r) >= 0.7) pairs.push({ a: feats[i], b: feats[j], r }); }
  pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 3).forEach((p) => out.push({ icon: "🔗", score: 2 + Math.abs(p.r), term: "相関", text: `<b>${esc(p.a)}</b> と <b>${esc(p.b)}</b> に強い${p.r > 0 ? "正" : "負"}の相関があります（r = ${p.r.toFixed(2)}）。${p.r > 0 ? "片方が大きいと、もう片方も大きい傾向です。" : "片方が大きいと、もう片方は小さい傾向です。"}`, act: { label: "散布図で見る", type: "scatter", params: { x: p.a, y: p.b } } }));
  // 欠損
  for (const c of d.columns) {
    const miss = d.rows.reduce((a, r) => a + (r[c.name] == null), 0);
    if (miss) out.push({ icon: "🕳️", score: 1.5 + miss / d.rows.length, term: "欠損値", text: `<b>${esc(c.name)}</b> に欠損値が ${miss}件（${pct(miss / d.rows.length)}）あります。「Preprocess」で補完できます。`, act: { label: "Feature Statistics で見る", type: "featstats", params: {} } });
  }
  // 外れ値
  for (const f of feats) {
    const st = boxStats(vals(f));
    if (!st || !(st.iqr > 0) || new Set(vals(f)).size <= 5) continue; // 0/1 や段階の数値、ほとんど同じ値の列は、外れ値とは言わない
    if (st.outliers.length >= Math.max(3, d.rows.length * 0.01)) out.push({ icon: "🚩", score: 1.2 + st.outliers.length / d.rows.length, term: "外れ値", text: `<b>${esc(f)}</b> に外れ値が ${st.outliers.length}件あります（${fmt(st.q1)}〜${fmt(st.q3)} の範囲から大きく離れた値）。`, act: { label: "箱ひげ図で見る", type: "boxplot", params: { col: f, group: "__target" } } });
  }
  // クラスのかたより
  if (tcol?.type === "cat") {
    const m = new Map();
    for (const r of d.rows) if (r[d.target] != null) m.set(r[d.target], (m.get(r[d.target]) || 0) + 1);
    const cnt = [...m.values()];
    if (cnt.length > 1 && Math.max(...cnt) / Math.min(...cnt) >= 2.5) out.push({ icon: "⚠️", score: 1, term: "F1", text: `「${esc(d.target)}」のクラスの数にかたよりがあります（最多 ${Math.max(...cnt)} / 最少 ${Math.min(...cnt)}）。予測モデルを使うときは、正解率だけでなく F1 も見ましょう。` });
  }
  if (!out.length) out.push({ icon: "🙂", score: 0, text: "目立つ特徴は見つかりませんでした。グラフで分布や関係を確かめてみてください。" });
  return out.sort((a, b) => b.score - a.score);
}
