// ml/tree.js — 決定木（CART：分類はジニ不純度、回帰は二乗誤差）
import { buildEncoder } from "./common.js";

export function fitTree({ rows, columns, features, target, task, params, classes }) {
  const enc = buildEncoder(rows, columns, features, false);
  const X = rows.map((r) => enc.encode(r));
  const cls = task === "classification";
  const cidx = cls ? new Map(classes.map((c, i) => [c, i])) : null;
  const y = rows.map((r) => (cls ? cidx.get(r[target]) : r[target]));
  const maxDepth = Math.max(1, params.maxDepth ?? 4);
  const minLeaf = Math.max(1, params.minSamples ?? 5);
  const K = cls ? classes.length : 0;
  let nextId = 0;

  const summarize = (idx) => {
    if (cls) {
      const counts = new Array(K).fill(0);
      for (const i of idx) counts[y[i]]++;
      let best = 0;
      for (let c = 1; c < K; c++) if (counts[c] > counts[best]) best = c;
      return { counts, value: classes[best], probs: counts.map((c) => c / idx.length) };
    }
    let s = 0;
    for (const i of idx) s += y[i];
    return { value: s / idx.length };
  };
  const impurity = (idx) => {
    if (cls) {
      const counts = new Array(K).fill(0);
      for (const i of idx) counts[y[i]]++;
      let g = 1;
      for (const c of counts) g -= (c / idx.length) ** 2;
      return g * idx.length;
    }
    let s = 0, ss = 0;
    for (const i of idx) { s += y[i]; ss += y[i] * y[i]; }
    return ss - (s * s) / idx.length;
  };

  function bestSplit(idx) {
    const n = idx.length, parent = impurity(idx);
    let best = null;
    for (let j = 0; j < enc.dim; j++) {
      const order = [...idx].sort((a, b) => X[a][j] - X[b][j]);
      if (X[order[0]][j] === X[order[n - 1]][j]) continue;
      // 左右の集計を1回の走査で更新する
      const lc = cls ? new Array(K).fill(0) : null, rc = cls ? new Array(K).fill(0) : null;
      let ls = 0, lss = 0, rs = 0, rss = 0;
      for (const i of order) { if (cls) rc[y[i]]++; else { rs += y[i]; rss += y[i] * y[i]; } }
      for (let p = 0; p < n - 1; p++) {
        const i = order[p];
        if (cls) { lc[y[i]]++; rc[y[i]]--; } else { ls += y[i]; lss += y[i] * y[i]; rs -= y[i]; rss -= y[i] * y[i]; }
        const nl = p + 1, nr = n - nl;
        if (nl < minLeaf || nr < minLeaf) continue;
        const a = X[i][j], b = X[order[p + 1]][j];
        if (a === b) continue;
        let imp;
        if (cls) {
          let gl = 1, gr = 1;
          for (let c = 0; c < K; c++) { gl -= (lc[c] / nl) ** 2; gr -= (rc[c] / nr) ** 2; }
          imp = gl * nl + gr * nr;
        } else imp = lss - (ls * ls) / nl + (rss - (rs * rs) / nr);
        const gain = parent - imp;
        if (gain > 1e-9 && (!best || gain > best.gain)) best = { j, thr: (a + b) / 2, gain };
      }
    }
    return best;
  }

  function describe(j, thr) {
    const lab = enc.labels[j];
    if (lab.cat != null) return { feature: lab.col, text: `${lab.col} = ${lab.cat}？`, left: "いいえ", right: "はい" };
    const t = Math.abs(thr) >= 100 ? Math.round(thr) : +thr.toFixed(2);
    return { feature: lab.col, text: `${lab.col} ≤ ${t}？`, left: "はい", right: "いいえ" };
  }

  function build(idx, depth) {
    const node = { id: nextId++, depth, n: idx.length, ids: idx.map((i) => rows[i]._id), ...summarize(idx) };
    if (depth >= maxDepth || idx.length < minLeaf * 2) return node;
    if (cls && node.counts.some((c) => c === idx.length)) return node;
    const s = bestSplit(idx);
    if (!s) return node;
    const L = [], R = [];
    for (const i of idx) (X[i][s.j] <= s.thr ? L : R).push(i);
    node.split = { j: s.j, thr: s.thr, gain: s.gain, ...describe(s.j, s.thr) };
    node.left = build(L, depth + 1);
    node.right = build(R, depth + 1);
    return node;
  }

  const root = build(rows.map((_, i) => i), 0);
  let leaves = 0, depth = 0;
  (function walk(n) { depth = Math.max(depth, n.depth); if (!n.split) leaves++; else { walk(n.left); walk(n.right); } })(root);

  // 特徴量の重要度（分割で減った不純度の合計を元の列ごとに集計）
  const imp = {};
  (function walk(n) { if (!n.split) return; imp[n.split.feature] = (imp[n.split.feature] || 0) + n.split.gain; walk(n.left); walk(n.right); })(root);

  return {
    predict(row) {
      const v = enc.encode(row);
      let n = root;
      while (n.split) n = v[n.split.j] <= n.split.thr ? n.left : n.right;
      return cls ? { value: n.value, probs: n.probs } : { value: n.value };
    },
    info: { root, leaves, depth, importance: imp },
  };
}
