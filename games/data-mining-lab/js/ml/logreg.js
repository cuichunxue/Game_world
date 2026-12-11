// ml/logreg.js — 多クラス・ロジスティック回帰（ソフトマックス＋L2 正則化、勾配降下法）
import { buildEncoder } from "./common.js";

export function fitLogReg({ rows, features, columns, target, params, classes }) {
  const enc = buildEncoder(rows, columns, features, true);
  const X = rows.map((r) => enc.encode(r));
  const cidx = new Map(classes.map((c, i) => [c, i]));
  const y = rows.map((r) => cidx.get(r[target]));
  const n = X.length, d = enc.dim, K = classes.length;
  const lambda = 10 ** (params.strength ?? -2); // 正則化の強さ
  const W = Array.from({ length: K }, () => new Float64Array(d + 1));
  const iters = Math.max(60, Math.min(300, Math.ceil(4e6 / Math.max(1, n * (d + 1) * K))));
  const G = Array.from({ length: K }, () => new Float64Array(d + 1));
  const z = new Float64Array(K);
  const lr = 0.5;

  const scores = (x) => {
    let mx = -Infinity;
    for (let k = 0; k < K; k++) {
      let s = W[k][d];
      for (let j = 0; j < d; j++) s += W[k][j] * x[j];
      z[k] = s; if (s > mx) mx = s;
    }
    let tot = 0;
    for (let k = 0; k < K; k++) { z[k] = Math.exp(z[k] - mx); tot += z[k]; }
    for (let k = 0; k < K; k++) z[k] /= tot;
    return z;
  };

  for (let it = 0; it < iters; it++) {
    for (const g of G) g.fill(0);
    for (let i = 0; i < n; i++) {
      const x = X[i], p = scores(x);
      for (let k = 0; k < K; k++) {
        const e = p[k] - (y[i] === k ? 1 : 0);
        if (!e) continue;
        const g = G[k];
        for (let j = 0; j < d; j++) g[j] += e * x[j];
        g[d] += e;
      }
    }
    for (let k = 0; k < K; k++) {
      for (let j = 0; j < d; j++) W[k][j] -= lr * (G[k][j] / n + lambda * W[k][j]);
      W[k][d] -= lr * (G[k][d] / n);
    }
  }
  return {
    predict(row) {
      const p = [...scores(enc.encode(row))];
      let best = 0;
      for (let k = 1; k < K; k++) if (p[k] > p[best]) best = k;
      return { value: classes[best], probs: p };
    },
    info: { names: enc.names, weights: W.map((w) => [...w]), lambda, iters },
  };
}
