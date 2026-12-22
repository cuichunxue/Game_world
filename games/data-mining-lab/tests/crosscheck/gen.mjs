// 第三者検証用：シード付きのダミーデータを生成し、JS 実装の計算結果を JSON に書き出す。
// 照合は check.py（NumPy / SciPy / scikit-learn / pandas）で行う。
// 実行：node games/data-mining-lab/tests/crosscheck/gen.mjs > /tmp/cases.json && python3 games/data-mining-lab/tests/crosscheck/check.py /tmp/cases.json
import { rng } from "../../js/util.js";
import { classificationMetrics, regressionMetrics, rocCurve, foldAssign } from "../../js/ml/common.js";
import { variance, quantile, pearson } from "../../js/ml/stats.js";
import { groupBy, pivot, makeFilter, AGGS } from "../../js/agg.js";
import { evalColumn } from "../../js/expr.js";
import { parseCSV, toCSV, parseNum } from "../../js/csv.js";
import { chi2Rates, welch, anova } from "../../js/ml/signif.js";
import { fitMT, mdOf, chi2Quantile, gammaP } from "../../js/ml/mt.js";
import { fit, crossValidate } from "../../js/ml/learners.js";
import { kmeans } from "../../js/ml/kmeans.js";

const R = rng(20261211);
const gauss = () => { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pick = (a) => a[Math.floor(R() * a.length)];
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
const out = {};

/* 1. 分類の評価指標（同点を含む確率・不均衡クラス） */
out.cls = [];
for (let t = 0; t < 40; t++) {
  const K = pick([2, 2, 3, 4, 6]), n = int(15, 600), classes = Array.from({ length: K }, (_, i) => "c" + i);
  const w = classes.map(() => R() + 0.1);
  const actual = [], probs = [];
  for (let i = 0; i < n; i++) {
    let u = R() * w.reduce((a, b) => a + b), a = 0; while (u > w[a]) { u -= w[a]; a++; }
    actual.push(classes[Math.min(a, K - 1)]);
    const raw = classes.map((_, k) => R() + (k === a ? 0.8 * R() : 0));
    const s = raw.reduce((x, y) => x + y);
    probs.push(raw.map((x) => Math.round((x / s) * (t % 3 === 0 ? 10 : 1000)) / (t % 3 === 0 ? 10 : 1000))); // t%3==0 は同点だらけ
  }
  const pred = probs.map((p) => classes[p.indexOf(Math.max(...p))]);
  const m = classificationMetrics(actual, pred, classes, probs);
  const roc = K === 2 ? rocCurve(probs.map((p) => p[1]), actual.map((a) => a === "c1"), 1e9) : null;
  out.cls.push({ classes, actual, pred, probs, m: { acc: m.acc, precision: m.precision, recall: m.recall, f1: m.f1, f1w: m.f1w, auc: m.auc, logloss: m.logloss, cm: m.cm }, roc });
}

/* 2. 回帰の評価指標（0 を含む実測値） */
out.reg = [];
for (let t = 0; t < 20; t++) {
  const n = int(5, 400), a = [], p = [];
  for (let i = 0; i < n; i++) { const y = R() < 0.05 ? 0 : 1000 * gauss() * (t + 1); a.push(y); p.push(y + 300 * gauss()); }
  out.reg.push({ a, p, m: regressionMetrics(a, p) });
}

/* 3. 基本統計（大きなオフセットを含む＝桁落ちの検査） */
out.stats = [];
for (const off of [0, 1e3, 1e6, 1e9, 1e12]) {
  const x = [], y = [];
  for (let i = 0; i < 500; i++) { const z = gauss(); x.push(off + z); y.push(off + 0.6 * z + 0.8 * gauss()); }
  const s = [...x].sort((a, b) => a - b);
  out.stats.push({ off, x, y, var: variance(x), q: [0.1, 0.25, 0.5, 0.9].map((q) => quantile(s, q)), r: pearson(x.map((v, i) => ({ a: v, b: y[i] })), "a", "b") });
}

/* 4. 集計（欠損入りのキー・値） */
{
  const n = 3000, rows = [];
  for (let i = 0; i < n; i++) rows.push({ _id: i, k1: R() < 0.05 ? null : pick(["東", "西", "南", "北"]), k2: R() < 0.03 ? null : pick(["A", "B", "C"]), v: R() < 0.08 ? null : Math.round(gauss() * 1000) / 10, c: R() < 0.1 ? null : pick(["x", "y", "z", "w"]) });
  const fns = Object.keys(AGGS);
  const specs = fns.map((fn) => ({ fn, col: AGGS[fn].any && fn !== "count" ? "c" : "v" }));
  const g = groupBy(rows, ["k1", "k2"], specs);
  const pv = pivot(rows, "k1", "k2", { fn: "sum", col: "v" }, { totals: true });
  const pm = pivot(rows, "k1", "k2", { fn: "mean", col: "v" }, { totals: true });
  out.agg = { rows: rows.map(({ _id, ...r }) => r), specs, group: g.rows.map(({ _src, ...r }) => r), pivotSum: { cols: pv.columns.map((c) => c.name), rows: pv.rows.map(({ _src, ...r }) => r) }, pivotMean: { cols: pm.columns.map((c) => c.name), rows: pm.rows.map(({ _src, ...r }) => r) } };
  // 絞り込み
  const cols = [{ name: "k1", type: "cat" }, { name: "k2", type: "cat" }, { name: "v", type: "num" }, { name: "c", type: "cat" }];
  const conds = [
    [[{ col: "v", op: "gt", value: "10" }], "and"], [[{ col: "v", op: "between", value: "-5", value2: "5" }], "and"],
    [[{ col: "k1", op: "in", value: "東、西" }, { col: "v", op: "le", value: "0" }], "and"], [[{ col: "k1", op: "eq", value: "南" }, { col: "c", op: "isna" }], "or"],
    [[{ col: "c", op: "ne", value: "x" }], "and"], [[{ col: "v", op: "notna" }, { col: "k2", op: "eq", value: "C" }], "and"],
  ];
  out.filter = conds.map(([c, mode]) => ({ conds: c, mode, idx: rows.map((r, i) => (makeFilter(c, mode, cols)(r) ? i : -1)).filter((i) => i >= 0) }));
}

/* 5. 式（ランダムな式木 → 文字列 → 評価。Python 側で同じ意味論で再評価） */
{
  const rows = Array.from({ length: 60 }, () => ({ a: R() < 0.1 ? null : Math.round(gauss() * 50) / 10, b: R() < 0.1 ? null : int(-5, 5), c: Math.round(R() * 100) / 10 }));
  const cols = ["a", "b", "c"].map((name) => ({ name, type: "num" }));
  // [文字列, 木] を返す。木は Python 側で同じ意味論で評価する
  const gen = (d) => {
    if (d <= 0 || R() < 0.25) { if (R() < 0.6) { const c = pick(["a", "b", "c"]); return [`[${c}]`, ["col", c]]; } const v = pick([0, 1, 2, 3, 0.5, 10, 2.5]); return [String(v), ["num", v]]; }
    const k = R();
    if (k < 0.55) { const op = pick(["+", "-", "*", "/", "%", "^"]), [sa, ta] = gen(d - 1), [sb, tb] = gen(d - 1); return [`(${sa} ${op} ${sb})`, ["bin", op, ta, tb]]; }
    if (k < 0.65) { const [sa, ta] = gen(d - 1); return [`(-${sa})`, ["neg", ta]]; }
    if (k < 0.8) { const f = pick(["abs", "round", "floor", "ceil", "sqrt"]), [sa, ta] = gen(d - 1); return [`${f}(${sa})`, ["fn", f, ta]]; }
    if (k < 0.9) { const g = [gen(d - 1), gen(d - 1), gen(d - 1), gen(d - 1)]; return [`if(${g[0][0]} > ${g[1][0]}, ${g[2][0]}, ${g[3][0]})`, ["if", g[0][1], g[1][1], g[2][1], g[3][1]]]; }
    const f = pick(["min", "max"]), [sa, ta] = gen(d - 1), [sb, tb] = gen(d - 1);
    return [`${f}(${sa}, ${sb})`, ["mm", f, ta, tb]];
  };
  const gens = Array.from({ length: 400 }, () => gen(4));
  const exprs = gens.map((g) => g[0]), trees = gens.map((g) => g[1]);
  const fixed = ["-2^2", "2^3^2", "2^-1", "10 - 2 - 3", "2 * 3 + 4 * 5", "2 + 3 * 4 ^ 2", "7 % 3", "-7 % 3", "7 % -3", "round(2.5)", "round(-2.5)", "round(1.005, 2)", "round(0.125, 2)", "round(-1.005, 2)", "1/0", "null + 1", "if(null > 1, 1, 2)", "(1 > 2) and null", "null and (1 > 2)", "null or (1 < 2)"];
  out.expr = { rows, exprs, trees, vals: exprs.map((e) => evalColumn(e, cols, rows).values), fixed: fixed.map((e) => [e, evalColumn(e, cols, rows.slice(0, 1)).values[0]]) };
}

/* 6. CSV（Python の csv で書いた表を読む／JS で書いた表を Python で読む） */
{
  const pieces = ["abc", "", "日本語", 'say "hi"', "a,b", "改行\nあり", "  空白  ", "1,234", "x\r\ny", '"', ",,", "tab\there", "末尾,"];
  out.csv = Array.from({ length: 30 }, () => {
    const w = int(1, 6), h = int(1, 20);
    const cells = Array.from({ length: h }, () => Array.from({ length: w }, () => pick(pieces)));
    // 1列で全部空の行は CSV 上は空行と区別できないので除く
    const safe = cells.filter((r) => !(r.length === 1 && r[0] === ""));
    return { cells: safe, jsOut: toCSV(safe[0] || ["x"], safe.slice(1)) };
  });
}

/* 7. 数値の読み取り（実務 CSV の表記） */
out.num = ["1,234", "¥1,200", "1200円", "１２３．５", "12%", "(1,000)", "▲1,000", "△500", "−42", "-0.5", "+3", "1e3", "1.2.3", "12,34", "0123", "  7 ", "$ 9.99", "1,234,567.89", "abc", "", "-", "１，０００円", "9007199254740993"].map((s) => [s, parseNum(s)]);

/* 8. MT法（マハラノビス距離・分位点） */
out.mt = [];
for (let t = 0; t < 12; t++) {
  const k = int(2, 12), n = int(k + 5, 400);
  const A = Array.from({ length: k }, () => Array.from({ length: k }, () => gauss()));
  const scale = Array.from({ length: k }, () => 10 ** int(-3, 6)), off = Array.from({ length: k }, () => (R() < 0.3 ? 1e6 : 0) + gauss() * 100);
  const mk = () => { const z = Array.from({ length: k }, () => gauss()); return Object.fromEntries(Array.from({ length: k }, (_, j) => ["x" + j, off[j] + scale[j] * z.reduce((s, zz, i) => s + A[j][i] * zz, 0)])); };
  const unit = Array.from({ length: n }, mk), test = Array.from({ length: 50 }, () => { const r = mk(); r.x0 += scale[0] * 3; return r; });
  const items = Array.from({ length: k }, (_, j) => "x" + j);
  const m = fitMT(unit, items);
  out.mt.push({ k, items, unit, test, md: test.map((r) => mdOf(m, r)), mdUnit: unit.map((r) => mdOf(m, r)), ridge: m.ridge });
}
out.chi2 = [];
for (const p of [0.5, 0.9, 0.95, 0.99, 0.999, 0.9999]) for (const k of [1, 2, 3, 5, 7, 10, 20, 50, 100, 300]) out.chi2.push([p, k, chi2Quantile(p, k)]);
out.gammaP = [];
for (const a of [0.5, 1, 2.5, 10, 50]) for (const x of [0.01, 0.5, 1, 5, 20, 100]) out.gammaP.push([a, x, gammaP(a, x)]);

/* 9. 学習器 */
const mkData = (rows, columns, target) => ({ name: "dummy", rows: rows.map((r, i) => ({ ...r, _id: i })), columns, target });
out.models = {};
{ // 線形回帰：スケールの違う列（微小・巨大）
  const rows = [];
  for (let i = 0; i < 400; i++) { const a = gauss(), b = gauss() * 1e-4, c = 1e6 + gauss() * 1e3, cat = pick(["p", "q", "r"]); rows.push({ a, b, c, cat, y: 3 * a + 20000 * b + 0.002 * c + (cat === "q" ? 5 : cat === "r" ? -2 : 0) + 0.1 * gauss() }); }
  const cols = [{ name: "a", type: "num" }, { name: "b", type: "num" }, { name: "c", type: "num" }, { name: "cat", type: "cat", values: ["p", "q", "r"] }, { name: "y", type: "num" }];
  const m = fit("linreg", {}, mkData(rows, cols, "y"));
  out.models.linreg = { rows, coefs: Object.fromEntries(m.info.coefs.map((c) => [c.name, c.coef])), intercept: m.info.intercept, pred: rows.map((r) => m.predict(r).value) };
}
const clsRows = (n, K, d, seed) => {
  const centers = Array.from({ length: K }, () => Array.from({ length: d }, () => gauss() * 1.5));
  return Array.from({ length: n }, () => { const k = int(0, K - 1); return { ...Object.fromEntries(centers[k].map((c, j) => ["f" + j, c + gauss() * (1 + j * 0.3) + (j === d - 1 ? 1e9 : 0)])), y: "k" + k }; });
};
for (const [name, K] of [["bin", 2], ["multi", 4]]) {
  const rows = clsRows(600, K, 5), cols = [...Array.from({ length: 5 }, (_, j) => ({ name: "f" + j, type: "num" })), { name: "y", type: "cat", values: Array.from({ length: K }, (_, k) => "k" + k) }];
  const data = mkData(rows, cols, "y"), train = { ...data, rows: data.rows.slice(0, 400) }, test = data.rows.slice(400);
  const res = {};
  for (const [kind, params] of [["knn", { k: 7 }], ["logreg", { strength: -2 }], ["tree", { maxDepth: 4, minSamples: 5 }], ["rf", { nTrees: 100, seed: 1 }], ["nb", {}]]) {
    const m = fit(kind, params, train);
    res[kind] = { pred: test.map((r) => m.predict(r).value), probs: test.map((r) => m.predict(r).probs), trainPred: train.rows.map((r) => m.predict(r).value), info: kind === "logreg" ? { lambda: m.info.lambda, iters: m.info.iters } : null };
  }
  const cv = crossValidate("logreg", {}, data, 5, 1);
  const fold = foldAssign(data.rows.map((r) => r.y), 5, 3);
  out.models[name] = { rows, res, foldSizes: Array.from({ length: 5 }, (_, f) => Object.fromEntries(Array.from({ length: K }, (_, k) => ["k" + k, data.rows.filter((r, i) => fold[i] === f && r.y === "k" + k).length]))), cvAcc: cv.metrics.acc };
}
{ // 回帰木：目的変数のスケールを変えても同じ木になるか（1, 1e-6, 1e9 のオフセット）
  const base = Array.from({ length: 300 }, () => { const a = gauss(), b = gauss(); return { a, b, y: (a > 0 ? 3 : -1) + (b > 0.5 ? 2 : 0) + 0.3 * gauss() }; });
  const cols = [{ name: "a", type: "num" }, { name: "b", type: "num" }, { name: "y", type: "num" }];
  const variants = { base: (y) => y, tiny: (y) => y * 1e-6, offset: (y) => y + 1e9, huge: (y) => y * 1e8 };
  out.models.treeScale = Object.fromEntries(Object.entries(variants).map(([k, f]) => {
    const m = fit("tree", { maxDepth: 3, minSamples: 5 }, mkData(base.map((r) => ({ ...r, y: f(r.y) })), cols, "y"));
    return [k, { leaves: m.info.leaves, back: base.map((r) => m.predict(r).value) }];
  }));
  out.models.treeScale.y = base.map((r) => r.y);
}
{ // k-Means
  const X = [];
  for (let c = 0; c < 4; c++) for (let i = 0; i < 150; i++) X.push([c * 4 + gauss(), (c % 2) * 5 + gauss()]);
  const r = kmeans(X, 4, 1);
  out.models.kmeans = { X, inertia: r.inertia, iters: r.iters };
}
{ // 差の検定（気づきの判断に使う）
  const stat = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return { n: a.length, mean: m, var: a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) }; };
  out.signif = { chi2: [], welch: [], anova: [] };
  for (const g of [[[176, 4], [214, 49], [210, 7]], [[50, 10], [60, 15]], [[1000, 300], [1200, 330], [900, 310], [800, 200]], [[100000, 5000], [100000, 5200]]]) { const r = chi2Rates(g.map(([n, k]) => ({ n, k }))); out.signif.chi2.push({ g, x2: r.x2, p: r.p }); }
  for (const [n1, n2, d, s] of [[5, 8, 1, 1], [60, 540, 0.5, 2], [30, 30, 0, 1], [2000, 3000, 0.05, 1], [12, 400, 1.5, 0.3]]) { const a = Array.from({ length: n1 }, () => gauss() * s + d), b = Array.from({ length: n2 }, () => gauss()); const r = welch(stat(a), stat(b)); out.signif.welch.push({ a, b, t: r.t, p: r.p }); }
  for (const [ks, d] of [[[20, 25, 30], 0.4], [[5, 6], 1], [[200, 300, 100, 50], 0.1]]) { const g = ks.map((n, i) => Array.from({ length: n }, () => gauss() + i * d)); const r = anova(g.map(stat)); out.signif.anova.push({ g, F: r.F, p: r.p }); }
}
process.stdout.write(JSON.stringify(out));
