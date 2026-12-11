// widgets/insights.js — 気づき：相関・欠損・外れ値などを自動で提案する（IN-07）
import { register } from "../registry.js";
import { h, esc, fmt, pct } from "../util.js";
import { engine } from "../engine.js";
import { openPanel } from "../panel.js";
import { bus } from "../store.js";
import { numValues, pearson, mean, boxStats, isNum } from "../ml/stats.js";
import { emptyView } from "./_shared.js";
import { helpBtn } from "../glossary.js";

function analyze(d) {
  const out = [];
  const nums = d.columns.filter((c) => c.type === "num" && !c.ignore).map((c) => c.name);
  const feats = nums.filter((n) => n !== d.target);
  const tcol = d.columns.find((c) => c.name === d.target);
  // 目的変数との関係
  if (tcol?.type === "cat") {
    let best = null;
    for (const f of feats) {
      const all = numValues(d.rows, f), m = mean(all);
      let tot = 0, between = 0;
      for (const v of all) tot += (v - m) ** 2;
      for (const c of tcol.values) {
        const g = d.rows.filter((r) => r[d.target] === c && isNum(r[f])).map((r) => r[f]);
        if (g.length) between += g.length * (mean(g) - m) ** 2;
      }
      const eta = tot ? between / tot : 0;
      if (!best || eta > best.eta) best = { f, eta };
    }
    if (best && best.eta > 0.25) out.push({ icon: "🎯", score: 3 + best.eta, text: `「${d.target}」を見分けるのに、<b>${esc(best.f)}</b> が特に効いていそうです（グループ間の差が全体の ${pct(best.eta)}）。`, act: { label: "箱ひげ図で比べる", type: "boxplot", params: { col: best.f, group: "__target" } } });
    for (const c of d.columns.filter((c) => c.type === "cat" && c.name !== d.target && !c.ignore)) {
      const rate = c.values.map((v) => {
        const g = d.rows.filter((r) => r[c.name] === v && r[d.target] != null);
        const pos = tcol.values[tcol.values.length - 1];
        return { v, n: g.length, p: g.length ? g.filter((r) => r[d.target] === pos).length / g.length : 0, pos };
      }).filter((x) => x.n >= 5);
      if (rate.length < 2) continue;
      const hi = rate.reduce((a, b) => (b.p > a.p ? b : a)), lo = rate.reduce((a, b) => (b.p < a.p ? b : a));
      if (hi.p - lo.p > 0.25) out.push({ icon: "⚖️", score: 2.5 + hi.p - lo.p, text: `<b>${esc(c.name)}</b> によって「${esc(d.target)}=${esc(hi.pos)}」の割合が大きく違います（${esc(hi.v)} ${pct(hi.p)} / ${esc(lo.v)} ${pct(lo.p)}）。`, act: { label: "ヒストグラムで見る", type: "distributions", params: { col: c.name, byTarget: true } } });
    }
  } else if (tcol?.type === "num") {
    const best = feats.map((f) => ({ f, r: pearson(d.rows, f, d.target) })).filter((x) => isNum(x.r)).sort((a, b) => Math.abs(b.r) - Math.abs(a.r))[0];
    if (best && Math.abs(best.r) > 0.3) out.push({ icon: "🎯", score: 3 + Math.abs(best.r), text: `「${esc(d.target)}」と最も関係が強いのは <b>${esc(best.f)}</b> です（r = ${best.r.toFixed(2)}）。`, act: { label: "散布図で見る", type: "scatter", params: { x: best.f, y: d.target } } });
  }
  // 強い相関
  const pairs = [];
  for (let i = 0; i < feats.length; i++) for (let j = i + 1; j < feats.length; j++) { const r = pearson(d.rows, feats[i], feats[j]); if (isNum(r) && Math.abs(r) >= 0.7) pairs.push({ a: feats[i], b: feats[j], r }); }
  pairs.sort((a, b) => Math.abs(b.r) - Math.abs(a.r)).slice(0, 3).forEach((p) => out.push({ icon: "🔗", score: 2 + Math.abs(p.r), term: "相関", text: `<b>${esc(p.a)}</b> と <b>${esc(p.b)}</b> に強い${p.r > 0 ? "正" : "負"}の相関があります（r = ${p.r.toFixed(2)}）。${p.r > 0 ? "片方が大きいと、もう片方も大きい傾向です。" : "片方が大きいと、もう片方は小さい傾向です。"}`, act: { label: "散布図で見る", type: "scatter", params: { x: p.a, y: p.b } } }));
  // 欠損
  for (const c of d.columns) {
    const miss = d.rows.filter((r) => r[c.name] == null).length;
    if (miss) out.push({ icon: "🕳️", score: 1.5 + miss / d.rows.length, term: "欠損値", text: `<b>${esc(c.name)}</b> に欠損値が ${miss}件（${pct(miss / d.rows.length)}）あります。「Preprocess」で補完できます。`, act: { label: "Feature Statistics で見る", type: "featstats", params: {} } });
  }
  // 外れ値
  for (const f of feats) {
    const st = boxStats(numValues(d.rows, f));
    if (st && st.outliers.length >= Math.max(3, d.rows.length * 0.01)) out.push({ icon: "🚩", score: 1.2 + st.outliers.length / d.rows.length, term: "外れ値", text: `<b>${esc(f)}</b> に外れ値が ${st.outliers.length}件あります（${fmt(st.q1)}〜${fmt(st.q3)} の範囲から大きく離れた値）。`, act: { label: "箱ひげ図で見る", type: "boxplot", params: { col: f, group: "__target" } } });
  }
  // クラスのかたより
  if (tcol?.type === "cat") {
    const cnt = tcol.values.map((v) => d.rows.filter((r) => r[d.target] === v).length).filter((n) => n);
    if (cnt.length > 1 && Math.max(...cnt) / Math.min(...cnt) >= 2.5) out.push({ icon: "⚠️", score: 1, term: "F1", text: `「${esc(d.target)}」のクラスの数にかたよりがあります（最多 ${Math.max(...cnt)} / 最少 ${Math.min(...cnt)}）。正解率だけでなく F1 も見ましょう。` });
  }
  if (!out.length) out.push({ icon: "🙂", score: 0, text: "目立つ特徴は見つかりませんでした。グラフで自由に探検してみましょう。" });
  return out.sort((a, b) => b.score - a.score);
}

/** 気づきのボタン → 同じデータにつながったウィジェットを開く（なければ追加してつなぐ） */
function ensureWidget(node, type, params) {
  const up = engine.upstreamOf(node.id, "Data")[0];
  if (!up) return;
  let target = engine.downstreamOf(up.node.id).find((n) => n.type === type);
  if (!target) {
    target = engine.addNode(type, node.x + 150, node.y + 120 + Math.random() * 40, {});
    engine.addLink(up.node.id, up.port, target.id, "Data");
  }
  if (Object.keys(params).length) engine.setParams(target.id, params);
  setTimeout(() => { openPanel(target); bus.emit("node:reset", target); }, 60);
}

register({
  type: "insights", name: "気づき", category: "explore", icon: "💡",
  desc: "データを自動で調べて、相関・欠損・外れ値などの「気づき」を提案します。ボタンで該当のグラフを開けます。",
  inputs: [{ name: "Data", type: "Data" }],
  panelSize: [560, 500],
  run(inp, _, node) {
    node.state.insights = analyze(inp.Data);
    node.state.badge = `${node.state.insights.length}件`;
    return {};
  },
  renderPanel(el, api) {
    const box = h("div", { class: "pn-fill scroll" });
    el.append(box);
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (!b) return;
      const it = api.node.state.insights[+b.dataset.i];
      ensureWidget(api.node, it.act.type, it.act.params);
      bus.emit("insight:open");
    });
    return {
      update() {
        const list = api.node.state.insights;
        if (!list || !api.inputs.Data) return emptyView(box);
        box.innerHTML = `<ul class="insights">${list.map((it, i) => `<li><span class="ic" aria-hidden="true">${it.icon}</span><div><p>${it.text} ${it.term ? helpBtn(it.term).outerHTML : ""}</p>${it.act ? `<button type="button" class="mini-btn" data-i="${i}">${esc(it.act.label)} →</button>` : ""}</div></li>`).join("")}</ul>`;
      },
    };
  },
});
