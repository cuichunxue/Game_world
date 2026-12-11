// ml/tasks.js — Worker で実行する計算（画面側でも同じ関数を使える）
import { crossValidate, fit, predictAll, metricsOf, holdout, permutationImportance } from "./learners.js";

export const TASKS = {
  holdout: (a) => holdout(a.kind, a.params, a.data, a.ratio, a.seed),
  perm: (a) => permutationImportance(a.kind, a.params, a.train, a.test, { repeats: a.repeats, classes: a.classes }),
  cv: (a) => crossValidate(a.kind, a.params, a.data, a.folds, a.seed),
  /** 学習データで学習して、別のデータを予測する */
  fitpredict: (a) => {
    const m = fit(a.kind, a.params, a.train, { classes: a.classes });
    const res = predictAll(m, a.test.rows);
    return { ...res, task: m.task, classes: m.classes, metrics: metricsOf(m.task, res, m.classes) };
  },
};
