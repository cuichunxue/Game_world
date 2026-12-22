// ml/common.js — 特徴量のエンコード・評価指標・分割（Web Worker からも使う）
import { isNum, mean, std } from "./stats.js";

export class MLError extends Error { name = "MLError"; }

export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function targetColumn(data) {
  return data.target ? data.columns.find((c) => c.name === data.target) || null : null;
}
/** 分類か回帰か（目的変数がなければ null） */
export function taskOf(data) {
  const c = targetColumn(data);
  return c ? (c.type === "cat" ? "classification" : "regression") : null;
}
export function featureNames(data) {
  return data.columns.filter((c) => c.name !== data.target && !c.ignore).map((c) => c.name);
}
export function classesOf(data) {
  const c = targetColumn(data);
  if (!c || c.type !== "cat") return null;
  return c.values?.length ? c.values : [...new Set(data.rows.map((r) => r[c.name]).filter((v) => v != null))].sort();
}

/**
 * 行 → 数値ベクトル。数値列は欠損を平均で補い（scale なら標準化）、カテゴリ列は One-Hot にする
 */
export function buildEncoder(rows, columns, features, scale = true) {
  const parts = [], names = [], labels = [];
  for (const name of features) {
    const col = columns.find((c) => c.name === name);
    if (!col) continue;
    if (col.type === "num") {
      const vals = [];
      for (const r of rows) if (isNum(r[name])) vals.push(r[name]);
      const m = vals.length ? mean(vals) : 0, s = scale ? std(vals) || 1 : 1;
      parts.push({ kind: "num", name, m, s });
      names.push(name); labels.push({ col: name });
    } else {
      const cats = col.values?.length ? col.values : [...new Set(rows.map((r) => r[name]).filter((v) => v != null))];
      parts.push({ kind: "cat", name, cats });
      for (const c of cats) { names.push(`${name}=${c}`); labels.push({ col: name, cat: c }); }
    }
  }
  const dim = names.length;
  function encode(row) {
    const v = new Float64Array(dim);
    let i = 0;
    for (const p of parts) {
      if (p.kind === "num") {
        const x = row[p.name];
        v[i++] = scale ? (isNum(x) ? (x - p.m) / p.s : 0) : isNum(x) ? x : p.m;
      } else for (const c of p.cats) v[i++] = row[p.name] === c ? 1 : 0;
    }
    return v;
  }
  return { parts, names, labels, dim, encode, scale };
}

/* ---------- 評価指標 ---------- */
/** 分類の指標：正解率・適合率・再現率・F1（マクロ平均）・クラス別・混同行列。probs があれば AUC と対数損失も */
export function classificationMetrics(actual, pred, classes, probs = null) {
  const k = classes.length, idx = new Map(classes.map((c, i) => [c, i]));
  const cm = Array.from({ length: k }, () => new Array(k).fill(0));
  let ok = 0, n = 0;
  for (let i = 0; i < actual.length; i++) {
    const a = idx.get(actual[i]), p = idx.get(pred[i]);
    if (a == null || p == null) continue;
    cm[a][p]++; n++;
    if (a === p) ok++;
  }
  const perClass = [];
  let f1 = 0, prec = 0, rec = 0, wf1 = 0, used = 0;
  for (let c = 0; c < k; c++) {
    const tp = cm[c][c];
    let fp = 0, fn = 0;
    for (let j = 0; j < k; j++) { if (j !== c) { fp += cm[j][c]; fn += cm[c][j]; } }
    const support = tp + fn;
    const pr = tp + fp ? tp / (tp + fp) : 0, re = support ? tp / support : 0, f = pr + re ? (2 * pr * re) / (pr + re) : 0;
    perClass.push({ cls: classes[c], precision: pr, recall: re, f1: f, support });
    if (support || tp + fp) { f1 += f; prec += pr; rec += re; used++; }
    wf1 += f * support;
  }
  const out = { acc: n ? ok / n : 0, precision: used ? prec / used : 0, recall: used ? rec / used : 0, f1: used ? f1 / used : 0, f1w: n ? wf1 / n : 0, n, cm, perClass };
  if (probs && probs.some(Boolean)) {
    const P = [], A = [];
    for (let i = 0; i < actual.length; i++) if (probs[i] && idx.has(actual[i])) { P.push(probs[i]); A.push(idx.get(actual[i])); }
    out.auc = macroAUC(A, P, k);
    let ll = 0;
    for (let i = 0; i < A.length; i++) ll -= Math.log(Math.min(1 - 1e-15, Math.max(1e-15, P[i][A[i]] ?? 0)));
    out.logloss = A.length ? ll / A.length : null;
  }
  return out;
}

/** 2値の AUC（順位和＝マン・ホイットニー。同点は平均順位） */
export function aucBinary(scores, labels) {
  const n = scores.length, order = scores.map((s, i) => i).sort((a, b) => scores[a] - scores[b]);
  const rank = new Float64Array(n);
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && scores[order[j + 1]] === scores[order[i]]) j++;
    const r = (i + j) / 2 + 1;
    for (let t = i; t <= j; t++) rank[order[t]] = r;
    i = j + 1;
  }
  let pos = 0, sum = 0;
  for (let i = 0; i < n; i++) if (labels[i]) { pos++; sum += rank[i]; }
  const neg = n - pos;
  if (!pos || !neg) return null;
  return (sum - (pos * (pos + 1)) / 2) / (pos * neg);
}
/** 多クラスは「1対その他」の AUC をクラスで平均（2クラスなら正例側の AUC） */
export function macroAUC(A, P, k) {
  if (k === 2) return aucBinary(P.map((p) => p[1]), A.map((a) => (a === 1 ? 1 : 0)));
  let s = 0, m = 0;
  for (let c = 0; c < k; c++) { const v = aucBinary(P.map((p) => p[c]), A.map((a) => (a === c ? 1 : 0))); if (v != null) { s += v; m++; } }
  return m ? s / m : null;
}
/** ROC 曲線の点 [{fpr, tpr, thr}]（最大 maxPts 点に間引く） */
export function rocCurve(scores, labels, maxPts = 200) {
  const order = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
  const P = labels.filter(Boolean).length, N = labels.length - P;
  if (!P || !N) return null;
  const pts = [{ fpr: 0, tpr: 0, thr: Infinity }];
  let tp = 0, fp = 0;
  for (let i = 0; i < order.length; i++) {
    const j = order[i];
    labels[j] ? tp++ : fp++;
    if (i + 1 < order.length && scores[order[i + 1]] === scores[j]) continue;
    pts.push({ fpr: fp / N, tpr: tp / P, thr: scores[j] });
  }
  if (pts.length <= maxPts) return pts;
  const step = (pts.length - 1) / (maxPts - 1);
  return Array.from({ length: maxPts }, (_, i) => pts[Math.round(i * step)]);
}

export function regressionMetrics(actual, pred) {
  let n = 0, se = 0, ae = 0, sy = 0;
  for (let i = 0; i < actual.length; i++) if (isNum(actual[i]) && isNum(pred[i])) { n++; sy += actual[i]; }
  const my = n ? sy / n : 0;
  let st = 0;
  for (let i = 0; i < actual.length; i++) {
    if (!isNum(actual[i]) || !isNum(pred[i])) continue;
    const e = actual[i] - pred[i];
    se += e * e; ae += Math.abs(e); st += (actual[i] - my) ** 2;
  }
  let pe = 0, pn = 0;
  for (let i = 0; i < actual.length; i++) if (isNum(actual[i]) && isNum(pred[i]) && actual[i] !== 0) { pe += Math.abs((actual[i] - pred[i]) / actual[i]); pn++; }
  // 定義できない指標（行がない・目的変数が全部同じで R² の分母が 0）は NaN ではなく null（画面では「—」）
  return { rmse: n ? Math.sqrt(se / n) : null, mae: n ? ae / n : null, r2: st ? 1 - se / st : null, mape: pn ? pe / pn : null, n };
}

/** k 分割の割り当て（クラスごとに混ぜて層化） */
export function foldAssign(labels, k, seed = 1) {
  const r = rng(seed), n = labels.length, fold = new Int32Array(n);
  const groups = new Map();
  labels.forEach((l, i) => { const key = typeof l === "number" ? 0 : l; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(i); });
  let offset = 0;
  for (const idxs of groups.values()) {
    for (let i = idxs.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idxs[i], idxs[j]] = [idxs[j], idxs[i]]; }
    idxs.forEach((ix, j) => (fold[ix] = (j + offset) % k));
    offset += idxs.length;
  }
  return fold;
}

/** 連立一次方程式（部分ピボット付きガウス消去） */
export function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) continue;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

/** 比べる基準：いつもいちばん多いクラスと答えたときの正解率 */
export function baseline(metrics) {
  const pc = metrics?.perClass, n = pc?.reduce((a, c) => a + c.support, 0);
  if (!n) return null;
  const top = pc.reduce((a, c) => (c.support > a.support ? c : a));
  return { cls: top.cls, acc: top.support / n };
}
