// ml/tree.js — 決定木（CART：分類はジニ不純度、回帰は二乗誤差）
// 速さの工夫：列ごとの配列（列優先）で持ち、One-Hot の 0/1 列は並べ替えずに1回の走査で分割を評価する。
// ランダムフォレストからは、エンコード済みの行列（shared）と行番号の配列（idx）を渡して、木ごとのエンコードを省く
import { buildEncoder } from "./common.js";

/** 行 → 列優先の数値行列。ランダムフォレストで全部の木が共有する */
export function encodeMatrix(rows, columns, features, target, task, classes) {
  const enc = buildEncoder(rows, columns, features, false);
  const n = rows.length, cls = task === "classification";
  const Xc = Array.from({ length: enc.dim }, () => new Float64Array(n));
  rows.forEach((r, i) => { const v = enc.encode(r); for (let j = 0; j < enc.dim; j++) Xc[j][i] = v[j]; });
  const cidx = cls ? new Map(classes.map((c, i) => [c, i])) : null;
  const y = cls ? Int32Array.from(rows, (r) => cidx.get(r[target])) : Float64Array.from(rows, (r) => r[target]);
  const binary = enc.labels.map((l) => l.cat != null);
  return { enc, Xc, y, binary, n };
}

export function fitTree({ rows, columns, features, target, task, params, classes }) {
  const cls = task === "classification";
  const M = params.shared || encodeMatrix(rows, columns, features, target, task, classes);
  const { enc, Xc, binary } = M;
  // 回帰は目的変数の平均を引いた値で不純度を計算する（1e9 のような大きな値でも二乗和が桁落ちしない）
  const y = cls ? M.y : (M.yc ||= (() => { let s = 0; for (const v of M.y) s += v; const m = s / M.y.length; M.ym = m; return Float64Array.from(M.y, (v) => v - m); })());
  const maxDepth = Math.max(1, params.maxDepth ?? 4);
  if (!enc.dim) return { predict: () => ({ value: null }), predictVec: () => ({ value: null }), info: { root: { n: 0 }, leaves: 0, depth: 0, importance: {} } };
  const minLeaf = Math.max(1, params.minSamples ?? 5);
  const K = cls ? classes.length : 0;
  const mtry = params.mtry ? Math.max(1, Math.min(enc.dim, params.mtry(enc.dim))) : enc.dim;
  const rnd = params.rnd || Math.random, keepIds = params.keepIds !== false && rows;
  const dims = Array.from({ length: enc.dim }, (_, i) => i);
  let nextId = 0;

  const counts = (idx) => { const c = new Float64Array(K); for (const i of idx) c[y[i]]++; return c; };
  const summarize = (idx) => {
    if (cls) {
      const c = counts(idx);
      let best = 0;
      for (let k = 1; k < K; k++) if (c[k] > c[best]) best = k;
      return { counts: [...c], value: classes[best], probs: [...c].map((x) => x / idx.length) };
    }
    let s = 0;
    for (const i of idx) s += y[i];
    return { value: s / idx.length + M.ym };
  };
  const gini = (c, n) => { let g = 1; for (let k = 0; k < K; k++) g -= (c[k] / n) ** 2; return g * n; };
  const impurity = (idx) => {
    if (cls) return gini(counts(idx), idx.length);
    let s = 0, ss = 0;
    for (const i of idx) { s += y[i]; ss += y[i] * y[i]; }
    return ss - (s * s) / idx.length;
  };

  function bestSplit(idx) {
    const n = idx.length, parent = impurity(idx);
    let best = null;
    // 改善量のしきい値は親の不純度に対する相対値（目的変数の単位に依存しない。丸め誤差による無意味な分割も防ぐ）
    const minGain = Math.max(1e-12 * parent, Number.MIN_VALUE);
    const consider = (j, thr, imp) => { const gain = parent - imp; if (gain > minGain && (!best || gain > best.gain)) best = { j, thr, gain }; };
    if (mtry < enc.dim) for (let i = 0; i < mtry; i++) { const t = i + Math.floor(rnd() * (enc.dim - i)); [dims[i], dims[t]] = [dims[t], dims[i]]; }
    for (let q = 0; q < mtry; q++) {
      const j = dims[q], col = Xc[j];
      if (binary[j]) {
        // 0/1 の列：右（=1）側だけ数えれば、左は全体との差で求まる
        let nr = 0;
        if (cls) {
          const rc = new Float64Array(K), tc = counts(idx);
          for (const i of idx) if (col[i] > 0.5) { rc[y[i]]++; nr++; }
          const nl = n - nr;
          if (nl < minLeaf || nr < minLeaf) continue;
          const lc = tc.map((v, k) => v - rc[k]);
          consider(j, 0.5, gini(lc, nl) + gini(rc, nr));
        } else {
          let ts = 0, tss = 0, rs = 0, rss = 0;
          for (const i of idx) { const v = y[i]; ts += v; tss += v * v; if (col[i] > 0.5) { rs += v; rss += v * v; nr++; } }
          const nl = n - nr;
          if (nl < minLeaf || nr < minLeaf) continue;
          const ls = ts - rs, lss = tss - rss;
          consider(j, 0.5, lss - (ls * ls) / nl + (rss - (rs * rs) / nr));
        }
        continue;
      }
      const order = Int32Array.from(idx).sort((a, b) => col[a] - col[b]);
      if (col[order[0]] === col[order[n - 1]]) continue;
      const lc = cls ? new Float64Array(K) : null, rc = cls ? counts(idx) : null;
      let ls = 0, lss = 0, rs = 0, rss = 0;
      if (!cls) for (const i of order) { rs += y[i]; rss += y[i] * y[i]; }
      for (let p = 0; p < n - 1; p++) {
        const i = order[p];
        if (cls) { lc[y[i]]++; rc[y[i]]--; } else { ls += y[i]; lss += y[i] * y[i]; rs -= y[i]; rss -= y[i] * y[i]; }
        const nl = p + 1, nr = n - nl;
        if (nl < minLeaf || nr < minLeaf) continue;
        const a = col[i], b = col[order[p + 1]];
        if (a === b) continue;
        consider(j, (a + b) / 2, cls ? gini(lc, nl) + gini(rc, nr) : lss - (ls * ls) / nl + (rss - (rs * rs) / nr));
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
    const node = { id: nextId++, depth, n: idx.length, ...(keepIds ? { ids: idx.map((i) => rows[i]._id) } : {}), ...summarize(idx) };
    if (depth >= maxDepth || idx.length < minLeaf * 2) return node;
    if (cls && node.counts.some((c) => c === idx.length)) return node;
    const s = bestSplit(idx);
    if (!s) return node;
    const L = [], R = [], col = Xc[s.j];
    for (const i of idx) (col[i] <= s.thr ? L : R).push(i);
    node.split = { j: s.j, thr: s.thr, gain: s.gain, ...describe(s.j, s.thr) };
    node.left = build(L, depth + 1);
    node.right = build(R, depth + 1);
    return node;
  }

  const root = build(params.idx ? [...params.idx] : Array.from({ length: M.n }, (_, i) => i), 0);
  let leaves = 0, depth = 0;
  (function walk(n) { depth = Math.max(depth, n.depth); if (!n.split) leaves++; else { walk(n.left); walk(n.right); } })(root);

  // 特徴量の重要度（分割で減った不純度の合計を元の列ごとに集計）
  const imp = {};
  (function walk(n) { if (!n.split) return; imp[n.split.feature] = (imp[n.split.feature] || 0) + n.split.gain; walk(n.left); walk(n.right); })(root);

  const predictVec = (v) => {
    let n = root;
    while (n.split) n = v[n.split.j] <= n.split.thr ? n.left : n.right;
    return cls ? { value: n.value, probs: n.probs } : { value: n.value };
  };
  return { predict: (row) => predictVec(enc.encode(row)), predictVec, info: { root, leaves, depth, importance: imp } };
}
