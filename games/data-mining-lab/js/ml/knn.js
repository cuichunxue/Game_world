// ml/knn.js — k 近傍法（分類・回帰）
import { buildEncoder } from "./common.js";

const DIST = {
  euclid: (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; } return s; },
  manhattan: (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s; },
  chebyshev: (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > s) s = d; } return s; },
};

export function fitKNN({ rows, columns, features, target, task, params, classes }) {
  const enc = buildEncoder(rows, columns, features, true);
  const X = rows.map((r) => enc.encode(r));
  const y = rows.map((r) => r[target]);
  const k = Math.max(1, Math.min(Math.round(params.k || 5), X.length));
  const dist = DIST[params.metric] || DIST.euclid;
  const weighted = params.weights === "distance";
  const cidx = classes ? new Map(classes.map((c, i) => [c, i])) : null;
  const bd = new Float64Array(k), bi = new Int32Array(k);

  // k 番目と同じ距離の点が他にもあるときは、すべて数に入れる（カテゴリだけの表では同じ距離の行が多く、
  // k 件で打ち切ると、ファイルの並び順で答えが決まってしまう）
  const ties = [];
  function predictVec(v) {
    bd.fill(Infinity); bi.fill(-1); ties.length = 0;
    for (let i = 0; i < X.length; i++) {
      const d = dist(v, X[i]);
      if (d >= bd[k - 1]) { if (d === bd[k - 1]) ties.push(i); continue; }
      const outD = bd[k - 1], outI = bi[k - 1];
      let j = k - 1;
      while (j > 0 && bd[j - 1] > d) { bd[j] = bd[j - 1]; bi[j] = bi[j - 1]; j--; }
      bd[j] = d; bi[j] = i;
      if (outI >= 0 && outD === bd[k - 1]) ties.push(outI); else ties.length = 0;
    }
    const m = k + ties.length, at = (j) => (j < k ? bi[j] : ties[j - k]), wt = (j) => (weighted ? 1 / (Math.sqrt(bd[Math.min(j, k - 1)]) + 1e-9) : 1);
    if (task === "classification") {
      const p = new Array(classes.length).fill(0);
      let tot = 0;
      for (let j = 0; j < m; j++) {
        if (at(j) < 0) continue;
        const w = wt(j);
        p[cidx.get(y[at(j)])] += w; tot += w;
      }
      for (let c = 0; c < p.length; c++) p[c] /= tot || 1;
      let best = 0;
      for (let c = 1; c < p.length; c++) if (p[c] > p[best]) best = c;
      return { value: classes[best], probs: p };
    }
    let s = 0, tw = 0;
    for (let j = 0; j < m; j++) {
      if (at(j) < 0) continue;
      const w = wt(j);
      s += w * y[at(j)]; tw += w;
    }
    return { value: s / (tw || 1) };
  }
  return { predict: (row) => predictVec(enc.encode(row)), info: { k, metric: params.metric || "euclid", n: X.length } };
}
