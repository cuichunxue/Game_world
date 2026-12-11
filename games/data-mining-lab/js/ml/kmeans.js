// ml/kmeans.js — k-Means（k-means++ 初期化）。中心点の移動の履歴も返す（IN-03）
import { rng } from "./common.js";

export function kmeans(X, k, seed = 1, maxIter = 50) {
  const n = X.length, d = X[0]?.length || 0, r = rng(seed);
  k = Math.max(1, Math.min(k, n));
  const d2 = (a, b) => { let s = 0; for (let j = 0; j < d; j++) { const t = a[j] - b[j]; s += t * t; } return s; };

  // k-means++
  const C = [Float64Array.from(X[Math.floor(r() * n)])];
  const md = new Float64Array(n).fill(Infinity);
  while (C.length < k) {
    let tot = 0;
    for (let i = 0; i < n; i++) { md[i] = Math.min(md[i], d2(X[i], C[C.length - 1])); tot += md[i]; }
    let t = r() * tot, pick = n - 1;
    for (let i = 0; i < n; i++) { t -= md[i]; if (t <= 0) { pick = i; break; } }
    C.push(Float64Array.from(X[pick]));
  }

  const assign = new Int32Array(n).fill(-1);
  const history = [];
  let inertia = 0;
  for (let it = 0; it < maxIter; it++) {
    let changed = 0;
    inertia = 0;
    for (let i = 0; i < n; i++) {
      let best = 0, bd = Infinity;
      for (let c = 0; c < k; c++) { const v = d2(X[i], C[c]); if (v < bd) { bd = v; best = c; } }
      if (assign[i] !== best) { assign[i] = best; changed++; }
      inertia += bd;
    }
    history.push({ centroids: C.map((c) => [...c]), assign: Int32Array.from(assign), inertia });
    if (!changed && it > 0) break;
    const sum = Array.from({ length: k }, () => new Float64Array(d)), cnt = new Int32Array(k);
    for (let i = 0; i < n; i++) { cnt[assign[i]]++; for (let j = 0; j < d; j++) sum[assign[i]][j] += X[i][j]; }
    for (let c = 0; c < k; c++) if (cnt[c]) for (let j = 0; j < d; j++) C[c][j] = sum[c][j] / cnt[c];
  }
  return { assign, centroids: C.map((c) => [...c]), history, inertia, iters: history.length };
}
