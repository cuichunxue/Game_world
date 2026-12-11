// ml/linreg.js — 線形回帰（最小二乗法、正規方程式）
import { buildEncoder, solve } from "./common.js";
import { isNum } from "./stats.js";

export function fitLinReg({ rows, columns, features, target }) {
  const enc = buildEncoder(rows, columns, features, false);
  const X = rows.map((r) => enc.encode(r));
  const y = rows.map((r) => r[target]);
  const p = enc.dim, n = X.length;
  // 数値の安定のため、列を標準化（平均0・標準偏差1）し、目的変数も平均を引いてから解く。
  // 最後に元の単位の係数へ戻す。1e-4 と 1e6 のように桁の違う列が混ざっても正確に解ける。
  const mu = new Array(p).fill(0), sd = new Array(p).fill(0);
  for (const x of X) for (let j = 0; j < p; j++) mu[j] += x[j] / n;
  for (const x of X) for (let j = 0; j < p; j++) sd[j] += (x[j] - mu[j]) ** 2;
  for (let j = 0; j < p; j++) sd[j] = Math.sqrt(sd[j] / Math.max(1, n - 1));
  const my = y.reduce((s, v) => s + v, 0) / n;
  const use = sd.map((v, j) => v > 1e-12 * (Math.abs(mu[j]) + 1)); // 定数の列は使わない
  const A = Array.from({ length: p }, () => new Array(p).fill(0)), b = new Array(p).fill(0);
  const z = new Float64Array(p);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) z[j] = use[j] ? (X[i][j] - mu[j]) / sd[j] : 0;
    const yi = y[i] - my;
    for (let a = 0; a < p; a++) {
      if (!z[a]) continue;
      b[a] += z[a] * yi;
      for (let c = a; c < p; c++) A[a][c] += z[a] * z[c];
    }
  }
  // ごく弱いリッジ（One-Hot の全カテゴリと切片が重なる「ダミー変数の罠」でも解けるように）
  for (let a = 0; a < p; a++) { for (let c = 0; c < a; c++) A[a][c] = A[c][a]; A[a][a] += use[a] ? 1e-8 * n : 1; }
  const w = solve(A, b);
  const beta = w.map((v, j) => (use[j] ? v / sd[j] : 0));
  const intercept = my - beta.reduce((s, v, j) => s + v * mu[j], 0);
  const coefs = enc.names.map((name, j) => ({ name, coef: beta[j], effect: beta[j] * sd[j] })); // 標準偏差1つ分の影響
  return {
    predict(row) {
      const x = enc.encode(row);
      let s = intercept;
      for (let j = 0; j < p; j++) s += beta[j] * x[j];
      return { value: s };
    },
    info: { intercept, coefs, ok: [intercept, ...beta].every(isNum) },
  };
}
