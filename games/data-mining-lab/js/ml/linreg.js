// ml/linreg.js — 線形回帰（最小二乗法、正規方程式）
import { buildEncoder, solve } from "./common.js";
import { std, isNum } from "./stats.js";

export function fitLinReg({ rows, columns, features, target }) {
  const enc = buildEncoder(rows, columns, features, false);
  const X = rows.map((r) => enc.encode(r));
  const y = rows.map((r) => r[target]);
  const d = enc.dim + 1, n = X.length;
  const A = Array.from({ length: d }, () => new Array(d).fill(0)), b = new Array(d).fill(0);
  for (let i = 0; i < n; i++) {
    const x = [...X[i], 1];
    for (let p = 0; p < d; p++) {
      b[p] += x[p] * y[i];
      for (let q = p; q < d; q++) A[p][q] += x[p] * x[q];
    }
  }
  for (let p = 0; p < d; p++) { for (let q = 0; q < p; q++) A[p][q] = A[q][p]; if (p < d - 1) A[p][p] += 1e-6 * n; }
  const beta = solve(A, b);
  const coefs = enc.names.map((name, j) => {
    const col = X.map((x) => x[j]);
    return { name, coef: beta[j], effect: beta[j] * (std(col) || 0) }; // 標準偏差1つ分の影響
  });
  return {
    predict(row) {
      const x = enc.encode(row);
      let s = beta[d - 1];
      for (let j = 0; j < d - 1; j++) s += beta[j] * x[j];
      return { value: s };
    },
    info: { intercept: beta[d - 1], coefs, ok: beta.every(isNum) },
  };
}
