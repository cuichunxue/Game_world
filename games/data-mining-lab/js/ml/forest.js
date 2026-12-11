// ml/forest.js — ランダムフォレスト（ブートストラップ＋分割ごとの列サンプリングで決定木を多数作り、多数決／平均）
// OOB（学習に使われなかった行）での成績と、不純度ベースの重要度も出す
import { fitTree, encodeMatrix } from "./tree.js";
import { rng, classificationMetrics, regressionMetrics } from "./common.js";

export function fitForest({ rows, columns, features, target, task, params, classes }) {
  const cls = task === "classification";
  const nTrees = Math.max(1, Math.min(500, params.nTrees ?? 50));
  const n = rows.length;
  const sample = Math.max(2, Math.min(n, params.maxSamples ?? 5000)); // 1本あたりの行数（大きなデータでも速く）
  const frac = !params.maxFeatures || params.maxFeatures === "auto" ? (cls ? "sqrt" : "third") : params.maxFeatures;
  const mtry = (d) => (frac === "sqrt" ? Math.round(Math.sqrt(d)) : frac === "third" ? Math.round(d / 3) : frac === "all" ? d : Math.round(d * frac));
  const r = rng(params.seed ?? 1);
  const trees = [], inBag = [];
  const shared = encodeMatrix(rows, columns, features, target, task, classes); // 全部の木で共有（エンコードは1回だけ）
  for (let t = 0; t < nTrees; t++) {
    const bag = new Uint8Array(n), idx = new Int32Array(sample);
    for (let i = 0; i < sample; i++) { const j = Math.floor(r() * n); idx[i] = j; bag[j] = 1; }
    trees.push(fitTree({ task, classes, params: { shared, idx, maxDepth: params.maxDepth ?? 10, minSamples: params.minSamples ?? 2, mtry, rnd: r, keepIds: false } }));
    inBag.push(bag);
  }
  const K = cls ? classes.length : 0;
  const vote = (row, use = () => true) => voteVec(shared.enc.encode(row), use);
  const voteVec = (v, use) => {
    if (cls) {
      const p = new Array(K).fill(0);
      let m = 0;
      trees.forEach((tr, t) => { if (!use(t)) return; const o = tr.predictVec(v); if (!o.probs) return; for (let c = 0; c < K; c++) p[c] += o.probs[c]; m++; });
      if (!m) return null;
      let best = 0;
      for (let c = 0; c < K; c++) { p[c] /= m; if (p[c] > p[best]) best = c; }
      return { value: classes[best], probs: p };
    }
    let s = 0, m = 0;
    trees.forEach((tr, t) => { if (!use(t)) return; const o = tr.predictVec(v); if (o.value != null) { s += o.value; m++; } });
    return m ? { value: s / m } : null;
  };
  // OOB 評価（行数が多いときは最大 3000 行で概算）
  const step = Math.max(1, Math.floor(n / 3000));
  const act = [], pred = [], probs = [];
  for (let i = 0; i < n; i += step) {
    const o = vote(rows[i], (t) => !inBag[t][i]);
    if (!o) continue;
    act.push(rows[i][target]); pred.push(o.value); probs.push(o.probs || null);
  }
  const oob = act.length ? (cls ? classificationMetrics(act, pred, classes, probs) : regressionMetrics(act, pred)) : null;
  const imp = {};
  for (const tr of trees) {
    const tot = Object.values(tr.info.importance).reduce((a, b) => a + b, 0) || 1;
    for (const [k, v] of Object.entries(tr.info.importance)) imp[k] = (imp[k] || 0) + v / tot / nTrees;
  }
  return {
    predict: (row) => vote(row) || (cls ? { value: classes[0], probs: new Array(K).fill(1 / K) } : { value: null }),
    info: { importance: imp, oob, nTrees, depth: Math.max(...trees.map((t) => t.info.depth)), leaves: Math.round(trees.reduce((s, t) => s + t.info.leaves, 0) / nTrees) },
  };
}
