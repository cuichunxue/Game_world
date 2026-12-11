// widgets/linreg.js — 線形回帰：係数を表示
import { modelWidget, esc, fmt } from "./_model.js";
import { note } from "../ui.js";

modelWidget({
  type: "linreg", kind: "linreg", name: "線形回帰", icon: "📏", help: "線形回帰",
  desc: "数値の目的変数（家賃など）を、列ごとの係数の足し算で予測します。",
  params: {},
  badge: (p, m) => `${m.info.coefs.length}係数`,
  controls: () => [note("線形回帰には調整するパラメータがありません。<br>「Select Columns」で使う列を変えると、成績がどう変わるか試してみましょう。")],
  onLive(api, res) {
    // 予測 vs 正解 の図
    const box = api.body.querySelector(".pv");
    if (!box) return;
    const n = Math.min(600, res.ids.length);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, res.actual[i], res.pred[i]); hi = Math.max(hi, res.actual[i], res.pred[i]); }
    const S = 220, m = 28, x = (v) => m + ((v - lo) / (hi - lo || 1)) * (S - m - 8), y = (v) => S - m - ((v - lo) / (hi - lo || 1)) * (S - m - 8);
    let dots = "";
    for (let i = 0; i < n; i++) dots += `<circle cx="${x(res.actual[i])}" cy="${y(res.pred[i])}" r="2.6" fill="var(--s1)" opacity=".55"/>`;
    box.innerHTML = `<h4>予測 vs 正解（交差検証）</h4><svg viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" class="pvsvg">${dots}<line class="refline" x1="${x(lo)}" y1="${y(lo)}" x2="${x(hi)}" y2="${y(hi)}"/><text class="ref-t" x="${x(hi) - 2}" y="${y(hi) + 14}" text-anchor="end">予測＝正解</text><text x="${S / 2}" y="${S - 6}" text-anchor="middle" class="tick">正解</text><text x="10" y="${S / 2}" transform="rotate(-90 10 ${S / 2})" text-anchor="middle" class="tick">予測</text></svg><p class="pn-note">破線（予測＝正解）に近いほどよく当たっています。</p>`;
  },
  extra(box, api, m) {
    const { coefs, intercept } = m.info;
    const max = Math.max(1e-9, ...coefs.map((c) => Math.abs(c.effect)));
    const sorted = [...coefs].sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
    box.innerHTML = `<div class="lr"><div><h4>係数（1増えると ${esc(m.target)} がどれだけ変わるか）</h4>
      <p class="eq">${esc(m.target)} ≈ ${fmt(intercept)} ${coefs.slice(0, 6).map((c) => `${c.coef < 0 ? "−" : "+"} ${fmt(Math.abs(c.coef))}×<b>${esc(c.name)}</b>`).join(" ")}${coefs.length > 6 ? " …" : ""}</p>
      ${sorted.map((c) => `<div class="imp-row"><span>${esc(c.name)}</span><i class="${c.effect < 0 ? "neg" : ""}" style="width:${(Math.abs(c.effect) / max) * 100}%"></i><b>${c.coef < 0 ? "−" : "+"}${fmt(Math.abs(c.coef))}</b></div>`).join("")}
      <p class="pn-note">棒の長さ＝その列が「ふつうの幅（標準偏差1つ分）」動いたときの影響。赤は下げる方向。</p></div><div class="pv"></div></div>`;
    if (api.node.state.live) this.onLive(api, api.node.state.live);
  },
});
