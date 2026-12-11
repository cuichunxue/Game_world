// ml/learners.js — 学習器の共通入口（学習・予測・交差検証）。Web Worker からも使う
import { MLError, taskOf, featureNames, classesOf, classificationMetrics, regressionMetrics, foldAssign } from "./common.js";
import { fitKNN } from "./knn.js";
import { fitLogReg } from "./logreg.js";
import { fitTree } from "./tree.js";
import { fitLinReg } from "./linreg.js";

export const LEARNERS = {
  knn: { name: "kNN", fit: fitKNN, tasks: ["classification", "regression"] },
  logreg: { name: "ロジスティック回帰", fit: fitLogReg, tasks: ["classification"] },
  tree: { name: "決定木", fit: fitTree, tasks: ["classification", "regression"] },
  linreg: { name: "線形回帰", fit: fitLinReg, tasks: ["regression"] },
};
const TASK_JA = { classification: "分類（カテゴリを当てる）", regression: "回帰（数値を当てる）" };

/** 学習。features を省略すると目的変数以外のすべての列を使う */
export function fit(kind, params, data, { classes, features } = {}) {
  const L = LEARNERS[kind];
  const task = taskOf(data);
  if (!task) throw new MLError("目的変数が設定されていません。「Select Columns」で当てたい列（目的変数）を選んでください。");
  if (!L.tasks.includes(task)) {
    throw new MLError(`${L.name}は${L.tasks.map((t) => TASK_JA[t]).join("・")}に使います。目的変数「${data.target}」は${task === "regression" ? "数値" : "カテゴリ"}なので、${task === "regression" ? "線形回帰・kNN・決定木" : "kNN・ロジスティック回帰・決定木"}を使ってください。`);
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
  return task === "classification" ? classificationMetrics(a, p, classes) : regressionMetrics(a, p);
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
