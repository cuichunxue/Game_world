// 計算の中核（CSV・式・集計・評価指標・学習器）の自動テスト。実行： node --test games/data-mining-lab/tests/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV, toTable, parseNum, normDate, sniffDelimiter, toCSV, decodeCSV } from "../js/csv.js";
import { compile, evalColumn } from "../js/expr.js";
import { groupBy, pivot, makeFilter, AGGS } from "../js/agg.js";
import { classificationMetrics, regressionMetrics, aucBinary, rocCurve, foldAssign } from "../js/ml/common.js";
import { fit, crossValidate, holdout, permutationImportance, predictAll } from "../js/ml/learners.js";
import { loadSample } from "../data/samples.js";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const withIds = (rows) => rows.map((r, i) => ({ ...r, _id: i }));

/* ---------- CSV ---------- */
test("数値の読み取り：桁区切り・通貨・全角・会計表記", () => {
  assert.equal(parseNum("1,234"), 1234);
  assert.equal(parseNum("¥1,200"), 1200);
  assert.equal(parseNum("1200円"), 1200);
  assert.equal(parseNum("１２３．５"), 123.5);
  assert.equal(parseNum("12%"), 12);
  assert.equal(parseNum("(1,000)"), -1000);
  assert.equal(parseNum("-3.5e2"), -350);
  assert.ok(Number.isNaN(parseNum("1,23")));   // 桁区切りとして不正
  assert.ok(Number.isNaN(parseNum("abc")));
  assert.ok(Number.isNaN(parseNum("1.2.3")));
});
test("日付の正規化", () => {
  assert.equal(normDate("2024/1/5"), "2024-01-05");
  assert.equal(normDate("2024年3月9日"), "2024-03-09");
  assert.equal(normDate("2024-12-31 9:05"), "2024-12-31 09:05");
  assert.equal(normDate("2024/13/1"), null);
  assert.equal(normDate("abc"), null);
});
test("CSV の分解：引用符・改行・区切り文字の自動判定", () => {
  const { rows, delim } = parseCSV('a,b,c\n"x, y","say ""hi""",3\r\n"multi\nline",,5\n');
  assert.equal(delim, ",");
  assert.deepEqual(rows, [["a", "b", "c"], ["x, y", 'say "hi"', "3"], ["multi\nline", "", "5"]]);
  assert.equal(sniffDelimiter("a\tb\tc\n1\t2\t3"), "\t");
  assert.equal(sniffDelimiter("a;b\n1,5;2,5\n3,1;4,2"), ";");
  assert.deepEqual(parseCSV("身長,備考\n170,5'10\"").rows[1], ["170", "5'10\""]); // 値の途中の引用符はそのまま
});
test("型の推定：数値・カテゴリ・日付・ID 風・欠損", () => {
  const t = toTable(parseCSV("id,売上,店舗,日付\n1,\"1,200\",渋谷,2024/1/1\n2,NA,新宿,2024/1/2\n3,¥800,渋谷,2024/2/1").rows, true);
  const c = Object.fromEntries(t.columns.map((x) => [x.name, x]));
  assert.equal(c["売上"].type, "num");
  assert.equal(c["店舗"].type, "cat");
  assert.deepEqual(c["店舗"].values, ["渋谷", "新宿"].sort((a, b) => a.localeCompare(b, "ja")));
  assert.equal(c["日付"].date, true);
  assert.deepEqual(t.rows.map((r) => r["売上"]), [1200, null, 800]);
  assert.equal(t.rows[1]["日付"], "2024-01-02");
});
test("CSV 書き出し：BOM・引用符のエスケープ", () => {
  const s = toCSV(["a", "b"], [["x,y", 'q"'], [null, 3]]);
  assert.ok(s.startsWith("﻿"));
  assert.equal(s.slice(1), 'a,b\r\n"x,y","q"""\r\n,3\r\n');
  const back = parseCSV(s).rows;
  assert.deepEqual(back[1], ["x,y", 'q"']);
});
test("文字コード：Shift_JIS を自動判定", () => {
  const sjis = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x2c, 0x31]); // 「日本,1」
  const r = decodeCSV(sjis.buffer);
  assert.equal(r.encoding, "Shift_JIS");
  assert.equal(r.text, "日本,1");
  assert.equal(decodeCSV(new TextEncoder().encode("﻿a,b").buffer).text, "a,b");
});

/* ---------- 式 ---------- */
test("式：四則演算・優先順位・累乗・単項マイナス", () => {
  const cols = ["売上", "客数", "単価 (円)"];
  const ev = (s, r) => compile(s, cols).fn(r);
  const r = { 売上: 1000, 客数: 8, "単価 (円)": 125 };
  assert.equal(ev("[売上] / [客数]", r), 125);
  assert.equal(ev("売上 - 客数 * 10", r), 920);
  assert.equal(ev("(売上 - 客数) * 2", r), 1984);
  assert.equal(ev("-2^2", r), -4);
  assert.equal(ev("2^3^2", r), 512);
  assert.equal(ev("[単価 (円)] * 2", r), 250);
  assert.equal(ev("10 % 4", r), 2);
});
test("式：欠損の伝わり方・ゼロ除算・比較・論理", () => {
  const cols = ["a", "b", "s"];
  const ev = (src, r) => compile(src, cols).fn(r);
  assert.equal(ev("a + b", { a: 1, b: null }), null);
  assert.equal(ev("a / b", { a: 1, b: 0 }), null);
  assert.equal(ev("ifnull(b, 0) + a", { a: 1, b: null }), 1);
  assert.equal(ev("a >= 2 and b < 5", { a: 3, b: 1 }), true);
  assert.equal(ev("a > 5 or b = 1", { a: 3, b: 1 }), true);
  assert.equal(ev("not (a > 5)", { a: 3 }), true);
  assert.equal(ev('if(a > 2, "大", "小")', { a: 3 }), "大");
  assert.equal(ev('s + "様"', { s: "山田" }), "山田様");
  assert.equal(ev("s = 「東京」", { s: "東京" }), true);
});
test("式：関数（数値・文字・日付）", () => {
  const cols = ["x", "d", "s"];
  const ev = (src, r) => compile(src, cols).fn(r);
  assert.equal(ev("round(x, 2)", { x: 3.14159 }), 3.14);
  close(ev("log(x)", { x: Math.E }), 1);
  assert.equal(ev("sqrt(x)", { x: -1 }), null);
  assert.equal(ev("max(x, 3, 10)", { x: 5 }), 10);
  assert.equal(ev("year(d)", { d: "2024-05-17" }), 2024);
  assert.equal(ev("month(d)", { d: "2024-05-17" }), 5);
  assert.equal(ev("weekday(d)", { d: "2024-05-17" }), "金");
  assert.equal(ev("ym(d)", { d: "2024-05-17" }), "2024-05");
  assert.equal(ev('days(d, "2024-05-01")', { d: "2024-05-17" }), 16);
  assert.equal(ev("bin(x, 10)", { x: 37 }), 30);
  assert.equal(ev('contains(s, "株式")', { s: "株式会社A" }), true);
  assert.equal(ev("len(s)", { s: "あいう" }), 3);
});
test("式：エラーは分かる言葉で・危険な名前は使えない", () => {
  assert.throws(() => compile("[ない列] + 1", ["a"]), /列「ない列」が見つかりません/);
  assert.throws(() => compile("a +", ["a"]), /途中で終わって/);
  assert.throws(() => compile("foo(1)", ["a"]), /関数「foo」はありません/);
  assert.throws(() => compile("constructor(1)", ["a"]), /関数「constructor」はありません/);
  assert.throws(() => compile("a; alert(1)", ["a"]), /使えない文字/);
  assert.throws(() => compile("round()", ["a"]), /引数の数/);
});
test("式：列の型の推定（真偽値は はい/いいえ）", () => {
  const rows = [{ a: 1 }, { a: 5 }, { a: null }];
  const n = evalColumn("a * 2", ["a"], rows);
  assert.equal(n.column.type, "num");
  assert.deepEqual(n.values, [2, 10, null]);
  const b = evalColumn("a > 2", ["a"], rows);
  assert.equal(b.column.type, "cat");
  assert.deepEqual(b.values, ["いいえ", "はい", null]);
});

/* ---------- 集計 ---------- */
const sales = withIds([
  { 店: "A", 月: "1月", 売上: 100, 客: 10 }, { 店: "A", 月: "1月", 売上: 50, 客: 4 }, { 店: "A", 月: "2月", 売上: 30, 客: null },
  { 店: "B", 月: "1月", 売上: 80, 客: 8 }, { 店: "B", 月: "2月", 売上: null, 客: 2 }, { 店: null, 月: "2月", 売上: 10, 客: 1 },
]);
test("グループ集計：件数・合計・平均・欠損キー・元の行ID", () => {
  const g = groupBy(sales, ["店"], [{ fn: "count" }, { col: "売上", fn: "sum" }, { col: "売上", fn: "mean" }, { col: "客", fn: "nonnull" }]);
  const by = Object.fromEntries(g.rows.map((r) => [r["店"], r]));
  assert.equal(by.A["件数"], 3);
  assert.equal(by.A["売上の合計"], 180);
  assert.equal(by.A["売上の平均"], 60);
  assert.equal(by.A["客の件数（欠損除く）"], 2);
  assert.equal(by.B["売上の合計"], 80);
  assert.equal(by["（欠損）"]["件数"], 1);
  assert.deepEqual(by.A._src, [0, 1, 2]);
  assert.equal(g.columns.find((c) => c.name === "売上の合計").type, "num");
});
test("集計関数：中央値・四分位・標準偏差・最頻値", () => {
  close(AGGS.median.f([1, 3, 2, null, 4]), 2.5);
  close(AGGS.p25.f([1, 2, 3, 4, 5]), 2);
  close(AGGS.std.f([2, 4, 4, 4, 5, 5, 7, 9]), 2.138089935299395);
  assert.equal(AGGS.mode.f(["a", "b", "b", null]), "b");
  assert.equal(AGGS.sum.f([null, null]), null);
});
test("ピボット：合計は元データから集計（平均でも正しい）", () => {
  const p = pivot(sales, "店", "月", { col: "売上", fn: "mean" });
  const A = p.rows.find((r) => r["店"] === "A"), T = p.rows.find((r) => r["店"] === "合計");
  assert.equal(A["1月"], 75);
  assert.equal(A["2月"], 30);
  assert.equal(A["合計"], 60);
  close(T["合計"], 54);         // (100+50+30+80+10)/5
  close(T["1月"], 230 / 3);
  assert.throws(() => pivot(sales, "店", "売上", { fn: "count" }, { maxCols: 2 }), /多すぎます/);
});
test("行の絞り込み：数値・文字・欠損・AND/OR", () => {
  const cols = [{ name: "店", type: "cat" }, { name: "売上", type: "num" }, { name: "客", type: "num" }];
  const run = (conds, mode = "and") => sales.filter(makeFilter(conds, mode, cols)).map((r) => r._id);
  assert.deepEqual(run([{ col: "売上", op: "ge", value: "80" }]), [0, 3]);
  assert.deepEqual(run([{ col: "売上", op: "between", value: "30", value2: "80" }]), [1, 2, 3]);
  assert.deepEqual(run([{ col: "店", op: "eq", value: "A" }, { col: "客", op: "isna" }]), [2]);
  assert.deepEqual(run([{ col: "店", op: "eq", value: "B" }, { col: "売上", op: "lt", value: "20" }], "or"), [3, 4, 5]);
  assert.deepEqual(run([{ col: "店", op: "in", value: "A、B" }, { col: "売上", op: "gt", value: "60" }]), [0, 3]);
  assert.throws(() => run([{ col: "売上", op: "gt", value: "abc" }]), /数値ではありません/);
});

/* ---------- 評価指標 ---------- */
test("分類の指標：適合率・再現率・F1・混同行列", () => {
  const m = classificationMetrics(["a", "a", "a", "b", "b", "c"], ["a", "a", "b", "b", "c", "c"], ["a", "b", "c"]);
  close(m.acc, 4 / 6);
  const a = m.perClass[0], b = m.perClass[1];
  close(a.precision, 1); close(a.recall, 2 / 3); close(a.f1, 0.8);
  close(b.precision, 0.5); close(b.recall, 0.5);
  close(m.precision, (1 + 0.5 + 0.5) / 3);
  assert.deepEqual(m.cm, [[2, 1, 0], [0, 1, 1], [0, 0, 1]]);
});
test("AUC と ROC 曲線（既知の値）", () => {
  close(aucBinary([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1]), 0.75);
  close(aucBinary([0.5, 0.5, 0.5, 0.5], [0, 1, 0, 1]), 0.5); // 同点は 0.5
  close(aucBinary([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0]), 1);
  assert.equal(aucBinary([0.2, 0.3], [1, 1]), null);
  const roc = rocCurve([0.1, 0.4, 0.35, 0.8], [0, 0, 1, 1]);
  assert.deepEqual(roc[0], { fpr: 0, tpr: 0, thr: Infinity });
  assert.deepEqual(roc.at(-1).fpr, 1); assert.deepEqual(roc.at(-1).tpr, 1);
  const m = classificationMetrics(["n", "n", "p", "p"], ["n", "p", "n", "p"], ["n", "p"], [[0.9, 0.1], [0.6, 0.4], [0.65, 0.35], [0.2, 0.8]]);
  close(m.auc, 0.75);
  assert.ok(m.logloss > 0);
});
test("回帰の指標：RMSE・MAE・R²・MAPE", () => {
  const m = regressionMetrics([3, -0.5, 2, 7], [2.5, 0, 2, 8]);
  close(m.rmse, Math.sqrt(0.375)); close(m.mae, 0.5); close(m.r2, 0.9486081370449679);
  close(m.mape, (0.5 / 3 + 1 + 0 + 1 / 7) / 4);
});
test("層化 k 分割：各分割にクラスが均等に入る", () => {
  const labels = [...Array(30).fill("a"), ...Array(15).fill("b")];
  const f = foldAssign(labels, 5);
  for (let k = 0; k < 5; k++) {
    const a = labels.filter((l, i) => l === "a" && f[i] === k).length, b = labels.filter((l, i) => l === "b" && f[i] === k).length;
    assert.equal(a, 6); assert.equal(b, 3);
  }
});

/* ---------- 学習器 ---------- */
const iris = loadSample("iris"), rent = loadSample("rent"), titanic = loadSample("titanic");
for (const [kind, params, min] of [["rf", { nTrees: 40 }, 0.9], ["nb", {}, 0.9], ["tree", { maxDepth: 3 }, 0.9], ["knn", { k: 5 }, 0.9], ["logreg", {}, 0.9]]) {
  test(`分類：${kind} の交差検証の正解率 ≥ ${min}（アヤメ）`, () => {
    const r = crossValidate(kind, params, iris, 5);
    assert.ok(r.metrics.acc >= min, `acc=${r.metrics.acc}`);
    assert.ok(r.metrics.auc > 0.95, `auc=${r.metrics.auc}`);
  });
}
test("回帰：ランダムフォレストと線形回帰（家賃）", () => {
  const rf = crossValidate("rf", { nTrees: 30 }, rent, 3), lr = crossValidate("linreg", {}, rent, 3);
  assert.ok(rf.metrics.r2 > 0.8, `rf r2=${rf.metrics.r2}`);
  assert.ok(lr.metrics.r2 > 0.9, `lr r2=${lr.metrics.r2}`);
});
test("ランダムフォレスト：同じシードなら同じ結果・OOB 評価・重要度の合計 1", () => {
  const a = fit("rf", { nTrees: 20, seed: 3 }, titanic), b = fit("rf", { nTrees: 20, seed: 3 }, titanic);
  const pa = predictAll(a, titanic.rows.slice(0, 50)).pred, pb = predictAll(b, titanic.rows.slice(0, 50)).pred;
  assert.deepEqual(pa, pb);
  assert.ok(a.info.oob.acc > 0.65, `oob=${a.info.oob.acc}`);
  close(Object.values(a.info.importance).reduce((s, v) => s + v, 0), 1, 1e-6);
});
test("欠損を含むデータでも学習・予測できる（タイタニック風：年齢が欠損）", () => {
  assert.ok(titanic.rows.some((r) => r["年齢"] == null));
  for (const kind of ["rf", "nb", "tree", "knn", "logreg"]) {
    const r = crossValidate(kind, kind === "rf" ? { nTrees: 15 } : {}, titanic, 3);
    assert.ok(r.metrics.acc > 0.65, `${kind} acc=${r.metrics.acc}`);
  }
});
test("ホールドアウト：層化して分割し、テスト行だけで評価", () => {
  const r = holdout("nb", {}, iris, 0.7);
  assert.equal(r.trainSize + r.testSize, 150);
  assert.equal(r.testSize, 45);
  assert.ok(r.metrics.acc > 0.85);
});
test("置換重要度：アヤメでは花びらの列が上位", () => {
  const r = permutationImportance("rf", { nTrees: 20 }, iris, iris, { repeats: 2 });
  assert.ok(r.items[0].feature.startsWith("花びら"), r.items.map((x) => x.feature).join());
});
test("目的変数がない・型が合わないときは分かるエラー", () => {
  assert.throws(() => fit("rf", {}, { ...iris, target: null }), /目的変数が設定されていません/);
  assert.throws(() => fit("nb", {}, rent), /分類/);
});
test("グループ集計：カテゴリの決まった順番に並ぶ・欠損は最後", () => {
  const cols = [{ name: "店", type: "cat", values: ["B", "A"] }];
  const g = groupBy(sales, ["店"], [{ fn: "count" }], cols);
  assert.deepEqual(g.rows.map((r) => r["店"]), ["B", "A", "（欠損）"]);
});
test("ランダムフォレスト：1万行でも実用的な速さ（2秒以内）", () => {
  const t = performance.now();
  fit("rf", { nTrees: 50 }, loadSample("big"));
  assert.ok(performance.now() - t < 2000, `${Math.round(performance.now() - t)}ms`);
});
