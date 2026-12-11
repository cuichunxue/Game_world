// ml/nb.js — ナイーブベイズ（数値列はガウス分布、カテゴリ列はラプラス平滑化つきの頻度）。欠損はその列を飛ばす
import { isNum } from "./stats.js";

export function fitNB({ rows, columns, features, target, classes, params }) {
  const K = classes.length, alpha = params.alpha ?? 1, cidx = new Map(classes.map((c, i) => [c, i]));
  const count = new Array(K).fill(0);
  for (const r of rows) count[cidx.get(r[target])]++;
  const prior = count.map((c) => Math.log((c + 1) / (rows.length + K)));
  const parts = [];
  let maxVar = 0;
  for (const f of features) {
    const col = columns.find((c) => c.name === f);
    if (!col) continue;
    if (col.type === "num") {
      // 平均 → 偏差の二乗和の2パスで計算（1e9 のような大きな値でも分散が桁落ちしない）
      const s = new Array(K).fill(0), ss = new Array(K).fill(0), m = new Array(K).fill(0);
      for (const r of rows) { const v = r[f]; if (!isNum(v)) continue; const k = cidx.get(r[target]); s[k] += v; m[k]++; }
      const mean = s.map((x, k) => (m[k] ? x / m[k] : 0));
      for (const r of rows) { const v = r[f]; if (!isNum(v)) continue; const k = cidx.get(r[target]); ss[k] += (v - mean[k]) ** 2; }
      const vr = ss.map((x, k) => (m[k] > 1 ? x / (m[k] - 1) : 0));
      maxVar = Math.max(maxVar, ...vr);
      parts.push({ kind: "num", f, mean, vr });
    } else {
      const cats = col.values?.length ? col.values : [...new Set(rows.map((r) => r[f]).filter((v) => v != null))];
      const tab = Array.from({ length: K }, () => new Map()), tot = new Array(K).fill(0);
      for (const r of rows) { const v = r[f]; if (v == null) continue; const k = cidx.get(r[target]); tab[k].set(v, (tab[k].get(v) || 0) + 1); tot[k]++; }
      parts.push({ kind: "cat", f, tab, tot, V: cats.length || 1 });
    }
  }
  const eps = 1e-9 * (maxVar || 1) + 1e-12; // 分散ゼロの列でも割り算が壊れないように
  for (const p of parts) if (p.kind === "num") p.vr = p.vr.map((v) => v + eps);
  return {
    predict(row) {
      const lp = prior.slice();
      for (const p of parts) {
        const v = row[p.f];
        if (p.kind === "num") { if (!isNum(v)) continue; for (let k = 0; k < K; k++) lp[k] += -0.5 * Math.log(2 * Math.PI * p.vr[k]) - (v - p.mean[k]) ** 2 / (2 * p.vr[k]); }
        else { if (v == null) continue; for (let k = 0; k < K; k++) lp[k] += Math.log(((p.tab[k].get(v) || 0) + alpha) / (p.tot[k] + alpha * p.V)); }
      }
      const mx = Math.max(...lp), e = lp.map((x) => Math.exp(x - mx)), z = e.reduce((a, b) => a + b, 0);
      const probs = e.map((x) => x / z);
      let best = 0;
      for (let k = 1; k < K; k++) if (probs[k] > probs[best]) best = k;
      return { value: classes[best], probs };
    },
    info: { prior: count.map((c) => c / rows.length) },
  };
}
