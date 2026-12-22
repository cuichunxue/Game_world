// ml/signif.js — 「その差は偶然で説明できるか」を調べる検定（カイ二乗・Welch の t・一元配置分散分析）
// 画面には検定名や p 値を出さず、「気づき」で差を採り上げるかどうかの判断に使う
import { gammaP, lnGamma } from "./mt.js";

/** 正則化された不完全ベータ関数 I_x(a, b)（連分数・Lentz 法） */
export function betaI(a, b, x) {
  if (!(x > 0)) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(b, a, 1 - x);
  const tiny = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let f = d;
  for (let m = 1; m < 1000; m++) {
    const m2 = 2 * m;
    let an = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + an * d; d = 1 / (Math.abs(d) < tiny ? tiny : d);
    c = 1 + an / c; if (Math.abs(c) < tiny) c = tiny;
    f *= d * c;
    an = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + an * d; d = 1 / (Math.abs(d) < tiny ? tiny : d);
    c = 1 + an / c; if (Math.abs(c) < tiny) c = tiny;
    const del = d * c;
    f *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return (Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) * f) / a;
}

/** 割合の差：groups = [{ n, k }]（n 件中 k 件が該当）のカイ二乗検定。期待度数が小さすぎて当てにならないときは null */
export function chi2Rates(groups) {
  const N = groups.reduce((a, g) => a + g.n, 0), K = groups.reduce((a, g) => a + g.k, 0);
  if (groups.length < 2 || !K || K === N) return null;
  const q = K / N;
  let x2 = 0, small = 0;
  for (const g of groups) {
    const e1 = g.n * q, e0 = g.n - e1, e = Math.min(e1, e0);
    if (e < 1) return null;
    if (e < 5) small++;
    x2 += (g.k - e1) ** 2 / e1 + (g.n - g.k - e0) ** 2 / e0;
  }
  if (small / groups.length > 0.2) return null; // コクランの規則
  return { x2, df: groups.length - 1, p: Math.max(0, 1 - gammaP((groups.length - 1) / 2, x2 / 2)) };
}

/** 平均の差（2群）：Welch の t 検定。a, b = { n, mean, var }（var は不偏分散） */
export function welch(a, b) {
  if (a.n < 2 || b.n < 2) return null;
  const va = a.var / a.n, vb = b.var / b.n;
  if (!(va + vb > 0)) return null;
  const t = (a.mean - b.mean) / Math.sqrt(va + vb);
  const df = (va + vb) ** 2 / (va ** 2 / (a.n - 1) + vb ** 2 / (b.n - 1));
  return { t, df, p: betaI(df / 2, 0.5, df / (df + t * t)) };
}

/** 平均の差（3群以上も可）：一元配置分散分析。eta2 は全体のばらつきのうち群の違いで説明できる割合 */
export function anova(groups) {
  const N = groups.reduce((a, g) => a + g.n, 0), k = groups.length;
  if (k < 2 || N <= k) return null;
  const m = groups.reduce((a, g) => a + g.n * g.mean, 0) / N;
  const sb = groups.reduce((a, g) => a + g.n * (g.mean - m) ** 2, 0);
  const sw = groups.reduce((a, g) => a + (g.n - 1) * g.var, 0);
  if (!(sw > 0)) return null;
  const F = sb / (k - 1) / (sw / (N - k));
  return { F, p: betaI((N - k) / 2, (k - 1) / 2, sw / (sw + sb)), eta2: sb / (sb + sw) };
}

/** 件数・平均・不偏分散を 1 回の走査で求める（Welford 法） */
export function summary() {
  let n = 0, mean = 0, s = 0;
  return { add(v) { n++; const d = v - mean; mean += d / n; s += d * (v - mean); }, get() { return { n, mean, var: n > 1 ? s / (n - 1) : 0 }; } };
}
