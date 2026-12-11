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
export function classificationMetrics(actual, pred, classes) {
  const k = classes.length, idx = new Map(classes.map((c, i) => [c, i]));
  const cm = Array.from({ length: k }, () => new Array(k).fill(0));
  let ok = 0, n = 0;
  for (let i = 0; i < actual.length; i++) {
    const a = idx.get(actual[i]), p = idx.get(pred[i]);
    if (a == null || p == null) continue;
    cm[a][p]++; n++;
    if (a === p) ok++;
  }
  let f1 = 0;
  for (let c = 0; c < k; c++) {
    const tp = cm[c][c];
    let fp = 0, fn = 0;
    for (let j = 0; j < k; j++) { if (j !== c) { fp += cm[j][c]; fn += cm[c][j]; } }
    const prec = tp + fp ? tp / (tp + fp) : 0, rec = tp + fn ? tp / (tp + fn) : 0;
    f1 += prec + rec ? (2 * prec * rec) / (prec + rec) : 0;
  }
  return { acc: n ? ok / n : 0, f1: k ? f1 / k : 0, n, cm };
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
  return { rmse: n ? Math.sqrt(se / n) : NaN, mae: n ? ae / n : NaN, r2: st ? 1 - se / st : NaN, n };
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
