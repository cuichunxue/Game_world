// ml/stats.js — 基本統計

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function numValues(rows, col) {
  const out = [];
  for (const r of rows) { const v = r[col]; if (isNum(v)) out.push(v); }
  return out;
}
export function mean(a) {
  if (!a.length) return NaN;
  let s = 0;
  for (const v of a) s += v;
  return s / a.length;
}
export function variance(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  let s = 0;
  for (const v of a) s += (v - m) ** 2;
  return s / (a.length - 1);
}
export const std = (a) => Math.sqrt(variance(a));

/** ソート済み配列の分位点 */
export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const p = (sorted.length - 1) * q, i = Math.floor(p), f = p - i;
  return i + 1 < sorted.length ? sorted[i] + (sorted[i + 1] - sorted[i]) * f : sorted[i];
}
export function median(a) { return quantile([...a].sort((x, y) => x - y), 0.5); }

/** 列を数値の配列に（数値でない・欠損は NaN） */
export function columnOf(rows, col) {
  const out = new Float64Array(rows.length);
  for (let i = 0; i < rows.length; i++) { const v = rows[i][col]; out[i] = isNum(v) ? v : NaN; }
  return out;
}
/** ペアごとに欠損を除いたピアソン相関（平均を先に引く2パス計算：大きな値でも桁落ちしない） */
export function pearsonOf(X, Y) {
  let n = 0, sa = 0, sb = 0;
  for (let i = 0; i < X.length; i++) { const x = X[i], y = Y[i]; if (x !== x || y !== y) continue; n++; sa += x; sb += y; }
  if (n < 3) return NaN;
  const ma = sa / n, mb = sb / n;
  let cov = 0, va = 0, vb = 0;
  for (let i = 0; i < X.length; i++) {
    const x = X[i], y = Y[i];
    if (x !== x || y !== y) continue;
    const dx = x - ma, dy = y - mb;
    cov += dx * dy; va += dx * dx; vb += dy * dy;
  }
  return va > 0 && vb > 0 ? Math.max(-1, Math.min(1, cov / Math.sqrt(va * vb))) : NaN;
}
export const pearson = (rows, a, b) => pearsonOf(columnOf(rows, a), columnOf(rows, b));

export function extent(a) {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

/** 見やすい目盛り */
export function niceTicks(lo, hi, count = 5) {
  if (!(hi > lo)) return [lo];
  const step0 = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(step0)), r = step0 / mag;
  const step = (r >= 5 ? 10 : r >= 2 ? 5 : r >= 1 ? 2 : 1) * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toPrecision(12));
  return out;
}

/** 箱ひげ図の統計 */
export function boxStats(values) {
  const s = [...values].sort((x, y) => x - y);
  if (!s.length) return null;
  const q1 = quantile(s, 0.25), q2 = quantile(s, 0.5), q3 = quantile(s, 0.75), iqr = q3 - q1;
  const loF = q1 - 1.5 * iqr, hiF = q3 + 1.5 * iqr;
  const inside = s.filter((v) => v >= loF && v <= hiF);
  return { n: s.length, q1, q2, q3, iqr, lo: inside[0] ?? q1, hi: inside[inside.length - 1] ?? q3, min: s[0], max: s[s.length - 1], mean: mean(s), outliers: s.filter((v) => v < loF || v > hiF) };
}
