// ml/learners.js — 学習器の共通入口（学習・予測・交差検証）。Web Worker からも使う
import { MLError, taskOf, featureNames, classesOf, classificationMetrics, regressionMetrics, foldAssign } from "./common.js";
import { fitKNN } from "./knn.js";
import { fitLogReg } from "./logreg.js";
import { fitTree } from "./tree.js";
import { fitLinReg } from "./linreg.js";
import { fitForest } from "./forest.js";
import { fitNB } from "./nb.js";
import { rng } from "./common.js";

export const LEARNERS = {
  knn: { name: "kNN", fit: fitKNN, tasks: ["classification", "regression"] },
  logreg: { name: "ロジスティック回帰", fit: fitLogReg, tasks: ["classification"] },
  tree: { name: "決定木", fit: fitTree, tasks: ["classification", "regression"] },
  linreg: { name: "線形回帰", fit: fitLinReg, tasks: ["regression"] },
  rf: { name: "ランダムフォレスト", fit: fitForest, tasks: ["classification", "regression"] },
  nb: { name: "ナイーブベイズ", fit: fitNB, tasks: ["classification"] },
};
const TASK_JA = { classification: "分類（カテゴリを当てる）", regression: "回帰（数値を当てる）" };

/** 学習。features を省略すると目的変数以外のすべての列を使う */
export function fit(kind, params, data, { classes, features } = {}) {
  const L = LEARNERS[kind];
  const task = taskOf(data);
  if (!task) throw new MLError("目的変数が設定されていません。「Select Columns」で当てたい列（目的変数）を選んでください。");
  if (!L.tasks.includes(task)) {
    throw new MLError(`${L.name}は${L.tasks.map((t) => TASK_JA[t]).join("・")}に使います。目的変数「${data.target}」は${task === "regression" ? "数値" : "カテゴリ"}なので、${task === "regression" ? "線形回帰・ランダムフォレスト・kNN・決定木" : "ランダムフォレスト・ロジスティック回帰・kNN・決定木・ナイーブベイズ"}を使ってください。${task === "regression" ? "0/1 のような区分を表す数値なら、「Select Columns」で「分類として扱う」をオンにすると分類のモデルが使えます。" : ""}`);
  }
  features ||= featureNames(data);
  if (!features.length) throw new MLError("学習に使う列（特徴量）がありません。「Select Columns」で列を選んでください。");
  const rows = data.rows.filter((r) => r[data.target] != null && !(typeof r[data.target] === "number" && Number.isNaN(r[data.target])));
  if (rows.length < 3) throw new MLError("学習に使える行が少なすぎます（目的変数が空でない行が 3 行以上必要です）。");
  classes ||= task === "classification" ? classesOf(data) : null;
  const m = L.fit({ rows, columns: data.columns, features, target: data.target, task, params, classes });
  return { ...m, kind, name: L.name, task, target: data.target, features, classes, learner: { kind, params: { ...params } }, trainSize: rows.length };
}

/** 学習済みモデルで予測 → 評価用の配列 */
export function predictAll(model, rows) {
  const ids = [], actual = [], pred = [], probs = [];
  for (const r of rows) {
    const p = model.predict(r);
    ids.push(r._id); actual.push(r[model.target] ?? null); pred.push(p.value); probs.push(p.probs || null);
  }
  return { ids, actual, pred, probs };
}

export function metricsOf(task, res, classes) {
  const has = res.actual.filter((v) => v != null);
  if (!has.length) return null;
  const idx = res.actual.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  const a = idx.map((i) => res.actual[i]), p = idx.map((i) => res.pred[i]);
  return task === "classification" ? classificationMetrics(a, p, classes, res.probs ? idx.map((i) => res.probs[i]) : null) : regressionMetrics(a, p);
}

/** k 分割交差検証 */
export function crossValidate(kind, params, data, folds = 5, seed = 1) {
  const task = taskOf(data);
  if (!task) throw new MLError("目的変数が設定されていません。「Select Columns」で目的変数を選んでください。");
  const rows = data.rows.filter((r) => r[data.target] != null);
  const k = Math.max(2, Math.min(folds, rows.length));
  const classes = task === "classification" ? classesOf(data) : null;
  const fold = foldAssign(rows.map((r) => r[data.target]), k, seed);
  const out = { ids: new Array(rows.length), actual: new Array(rows.length), pred: new Array(rows.length), probs: new Array(rows.length) };
  for (let f = 0; f < k; f++) {
    const train = rows.filter((_, i) => fold[i] !== f);
    const m = fit(kind, params, { ...data, rows: train }, { classes });
    rows.forEach((r, i) => {
      if (fold[i] !== f) return;
      const p = m.predict(r);
      out.ids[i] = r._id; out.actual[i] = r[data.target]; out.pred[i] = p.value; out.probs[i] = p.probs || null;
    });
  }
  return { ...out, task, classes, metrics: metricsOf(task, out, classes) };
}

/** ホールドアウト検証：層化して train 割合で分け、学習データで学習 → テストデータで評価 */
export function holdout(kind, params, data, ratio = 0.7, seed = 1) {
  const task = taskOf(data);
  if (!task) throw new MLError("目的変数が設定されていません。「Select Columns」で目的変数を選んでください。");
  const rows = data.rows.filter((r) => r[data.target] != null);
  const classes = task === "classification" ? classesOf(data) : null;
  const r = rng(seed), groups = new Map();
  rows.forEach((row, i) => { const key = task === "classification" ? row[data.target] : 0; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(i); });
  const isTrain = new Uint8Array(rows.length);
  for (const idx of groups.values()) {
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const nt = Math.max(1, Math.min(idx.length - 1, Math.round(idx.length * ratio)));
    idx.forEach((ix, j) => (isTrain[ix] = j < nt ? 1 : 0));
  }
  const train = rows.filter((_, i) => isTrain[i]), test = rows.filter((_, i) => !isTrain[i]);
  if (test.length < 2) throw new MLError("テストに回せる行が少なすぎます。学習の割合を下げてください。");
  const m = fit(kind, params, { ...data, rows: train }, { classes });
  const res = predictAll(m, test);
  return { ...res, task, classes, metrics: metricsOf(task, res, classes), trainSize: train.length, testSize: test.length };
}

/** 置換重要度：列の値をシャッフルしたときに成績がどれだけ落ちるか（モデルの種類を問わず使える説明手法） */
export function permutationImportance(kind, params, train, test, { repeats = 3, seed = 7, classes } = {}) {
  const m = fit(kind, params, train, { classes });
  const rows = test.rows.filter((r) => r[m.target] != null);
  if (rows.length < 5) throw new MLError("重要度を測るには、目的変数のある行が 5 行以上必要です。");
  const score = (rs) => {
    const res = predictAll(m, rs), mt = metricsOf(m.task, res, m.classes);
    return m.task === "classification" ? mt.acc : -mt.rmse;
  };
  const base = score(rows), r = rng(seed), out = [];
  for (const f of m.features) {
    const drops = [];
    for (let k = 0; k < repeats; k++) {
      const vals = rows.map((x) => x[f]);
      for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
      drops.push(base - score(rows.map((x, i) => ({ ...x, [f]: vals[i] }))));
    }
    const mean = drops.reduce((a, b) => a + b, 0) / repeats;
    const sd = Math.sqrt(drops.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, repeats - 1));
    out.push({ feature: f, mean, sd });
  }
  out.sort((a, b) => b.mean - a.mean);
  return { task: m.task, base: m.task === "classification" ? base : -base, metric: m.task === "classification" ? "正解率" : "RMSE", items: out, n: rows.length, model: m.name };
}
