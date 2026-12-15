// 第三者検証で見つかった不具合の再発防止テスト（1件ずつ、再現条件そのものをテストにしている）
import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../js/util.js";
import { parseCSV, toTable, parseNum, normDate } from "../js/csv.js";
import { evalColumn } from "../js/expr.js";
import { pearson } from "../js/ml/stats.js";
import { regressionMetrics } from "../js/ml/common.js";
import { fit } from "../js/ml/learners.js";

const R = rng(99);
const gauss = () => Math.sqrt(-2 * Math.log(R() || 1e-12)) * Math.cos(2 * Math.PI * R());
const ev = (src, row = {}) => evalColumn(src, Object.keys(row).map((name) => ({ name, type: "num" })), [row]).values[0];

test("V-01 ナイーブベイズ：1e9 のような大きな値の列でも確率が NaN にならない（分散の桁落ち）", () => {
  const rows = Array.from({ length: 300 }, (_, i) => { const k = i % 2; return { _id: i, t: 1.7e9 + k * 3 + gauss(), y: k ? "b" : "a" }; });
  const m = fit("nb", {}, { rows, columns: [{ name: "t", type: "num" }, { name: "y", type: "cat", values: ["a", "b"] }], target: "y" });
  const acc = rows.filter((r) => m.predict(r).value === r.y).length / rows.length;
  for (const r of rows.slice(0, 20)) assert.ok(m.predict(r).probs.every(Number.isFinite));
  assert.ok(acc > 0.9, `正解率 ${acc}`);
});

test("V-02 相関係数：大きなオフセットのある列でも正しい（桁落ち）", () => {
  const rows = Array.from({ length: 500 }, () => { const z = gauss(); return { a: 1e9 + z, b: 1e9 + z + 0.5 * gauss() }; });
  const base = pearson(rows.map((r) => ({ a: r.a - 1e9, b: r.b - 1e9 })), "a", "b");
  assert.ok(Math.abs(pearson(rows, "a", "b") - base) < 1e-6);
});

test("V-03 線形回帰：桁の違う列（1e-4 と 1e6）が混ざっても係数が正しい", () => {
  const rows = Array.from({ length: 400 }, (_, i) => { const a = gauss(), b = gauss() * 1e-4, c = 1e6 + gauss() * 1e3; return { _id: i, a, b, c, y: 3 * a + 20000 * b + 0.002 * c + 0.01 * gauss() }; });
  const m = fit("linreg", {}, { rows, columns: ["a", "b", "c", "y"].map((name) => ({ name, type: "num" })), target: "y" });
  const co = Object.fromEntries(m.info.coefs.map((c) => [c.name, c.coef]));
  assert.ok(Math.abs(co.a - 3) < 0.01 && Math.abs(co.b / 20000 - 1) < 0.01 && Math.abs(co.c / 0.002 - 1) < 0.01, JSON.stringify(co));
});

test("V-04 回帰木：目的変数の単位（×1e-6・+1e9）で木が変わらない", () => {
  const base = Array.from({ length: 300 }, (_, i) => { const a = gauss(); return { _id: i, a, y: (a > 0 ? 3 : -1) + 0.3 * gauss() }; });
  const cols = [{ name: "a", type: "num" }, { name: "y", type: "num" }];
  const leaves = (f) => fit("tree", { maxDepth: 3 }, { rows: base.map((r) => ({ ...r, y: f(r.y) })), columns: cols, target: "y" }).info.leaves;
  const L = leaves((y) => y);
  assert.equal(leaves((y) => y * 1e-6), L);
  assert.equal(leaves((y) => y + 1e9), L);
});

test("V-05 式：四捨五入と MOD は Excel と同じ、欠損と真偽は SQL と同じ3値論理", () => {
  assert.equal(ev("round(-2.5)"), -3);
  assert.equal(ev("round(1.005, 2)"), 1.01);
  assert.equal(ev("round(2.675, 2)"), 2.68);
  assert.equal(ev("-7 % 3"), 2);
  assert.equal(ev("7 % -3"), -2);
  assert.equal(ev("null and (1 > 2)"), "いいえ");
  assert.equal(ev("null or (1 < 2)"), "はい");
  assert.equal(ev("null and (1 < 2)"), null);
});

test("V-06 数値の読み取り：決算書の ▲・△ は負の数", () => {
  assert.equal(parseNum("▲1,000"), -1000);
  assert.equal(parseNum("△ 500"), -500);
  assert.equal(parseNum("▲１，２００円"), -1200);
});

test("V-07 CSV の型推定：先頭 0 のコード・16 桁以上の番号・ID 列・存在しない日付", () => {
  const t = toTable(parseCSV("社員番号,郵便番号,カード番号,顧客ID,日付,売上\n007,0600001,1234567890123456789,1,2024/02/30,100\n012,1000005,1234567890123456790,2,2024/02/28,200\n").rows);
  const col = (n) => t.columns.find((c) => c.name === n);
  assert.deepEqual(t.rows.map((r) => r["社員番号"]), ["007", "012"]);
  assert.deepEqual(t.rows.map((r) => r["郵便番号"]), ["0600001", "1000005"]);
  assert.notEqual(t.rows[0]["カード番号"], t.rows[1]["カード番号"]);
  for (const n of ["社員番号", "郵便番号", "カード番号", "顧客ID"]) assert.ok(col(n).type === "cat" && col(n).ignore, n);
  assert.ok(col("日付").date);
  assert.deepEqual(t.rows.map((r) => r["日付"]), [null, "2024-02-28"]);
  assert.equal(col("売上").type, "num");
  assert.equal(normDate("2023-02-29"), null);
  assert.equal(normDate("2024-02-29"), "2024-02-29");
  assert.equal(normDate("2024-01-01 25:00"), null);
});

test("V-08 回帰の指標：定義できない R² は NaN ではなく null", () => {
  const m = regressionMetrics([5, 5, 5], [4, 5, 6]);
  assert.equal(m.r2, null);
  assert.ok(Number.isFinite(m.rmse));
  assert.equal(regressionMetrics([], []).rmse, null);
});

// Excel からコピーした範囲（タブ区切り・セル内改行は引用符・表示形式のまま）を貼り付けて読めること
test("Excel の貼り付け（タブ区切り）を読み込める", async () => {
  const { parseCSV, toTable } = await import("../js/csv.js");
  const text = '日付\t店舗\t売上\t前年比\t備考\r\n2026/1/5\t渋谷\t"1,234"\t5%\t"複数行の\r\nメモ"\r\n2026/1/6\t新宿\t▲300\t-2%\t\r\n2026/1/7\t渋谷\t2,000\t12%\t通常\r\n';
  const { rows, delim } = parseCSV(text);
  assert.equal(delim, "\t");
  const t = toTable(rows, true);
  assert.equal(t.rows.length, 3);
  assert.deepEqual(t.rows.map((r) => r["売上"]), [1234, -300, 2000]);
  assert.deepEqual(t.rows.map((r) => r["前年比"]), [5, -2, 12]);
  assert.equal(t.rows[0]["備考"], "複数行の\r\nメモ");
  assert.equal(t.rows[1]["備考"], null);
});
