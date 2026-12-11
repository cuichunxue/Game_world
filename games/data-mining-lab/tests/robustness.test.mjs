// 頑健性テスト（ファジング）：意地悪なダミーデータを大量に作り、全機能に通す。
// 合格条件：利用者向けのエラー（UserError / MLError）か、有限の数値・欠損を返すこと。クラッシュ・NaN・Infinity は不合格。
import { test } from "node:test";
import assert from "node:assert/strict";
import { rng } from "../js/util.js";
import { parseCSV, toTable, toCSV } from "../js/csv.js";
import { groupBy, pivot, makeFilter, AGGS, OPS } from "../js/agg.js";
import { evalColumn } from "../js/expr.js";
import { fit, crossValidate, holdout, permutationImportance, predictAll, LEARNERS } from "../js/ml/learners.js";
import { fitMT, mdOf, itemSelection, contributions } from "../js/ml/mt.js";
import { kmeans } from "../js/ml/kmeans.js";
import { buildEncoder } from "../js/ml/common.js";

const R = rng(4242);
const pick = (a) => a[Math.floor(R() * a.length)];
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
const OK_ERR = new Set(["UserError", "MLError", "ExprError"]);
const failures = [];
const finiteOrNull = (v) => v == null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v);

function guard(label, f) {
  try { return f(); } catch (e) {
    if (OK_ERR.has(e.name)) return undefined;
    failures.push(`${label}: ${e.name}: ${e.message}`.slice(0, 300));
    return undefined;
  }
}
function checkVals(label, vals) {
  for (const v of vals) if (!finiteOrNull(v)) { failures.push(`${label}: 不正な値 ${v}`); return; }
}

/** 意地悪なセル値 */
const NASTY = ["", "NA", "-", "?", "null", "#DIV/0!", "1e308", "-1e308", "1e-320", "0", "-0", "1,234", "▲5", "(3)", "12%", "¥100", "１２", "abc", "日本語", " ", '"q"', "a,b", "改行\nx", "2024/02/30", "2024-01-01", "9007199254740993", "007", "Infinity", "NaN", "true"];
function randomTable() {
  const w = int(1, 7), h = int(1, 120);
  const kinds = Array.from({ length: w }, () => pick(["num", "num", "cat", "nasty", "const", "allna", "id", "bigcat"]));
  const names = Array.from({ length: w }, (_, j) => pick([`c${j}`, `列${j}`, "dup", "", "a b", "[x]"]));
  const cats = ["赤", "青", "緑", "黄"];
  const rows = Array.from({ length: h }, (_, i) => kinds.map((k) => {
    if (R() < 0.08) return "";
    if (k === "num") return String(Math.round((R() - 0.5) * 10 ** int(-3, 9) * 1000) / 1000);
    if (k === "cat") return pick(cats);
    if (k === "nasty") return pick(NASTY);
    if (k === "const") return "5";
    if (k === "allna") return "";
    if (k === "id") return String(i);
    return "v" + int(0, h);
  }));
  return toCSV(names, rows);
}

test("ファジング：ランダムな CSV 250 表 × 全機能（クラッシュ・NaN なし）", () => {
  let tables = 0, fits = 0;
  for (let t = 0; t < 250; t++) {
    const text = randomTable();
    const parsed = guard("parseCSV", () => parseCSV(text));
    if (!parsed) continue;
    const tbl = guard("toTable", () => toTable(parsed.rows));
    if (!tbl) continue;
    tables++;
    for (const c of tbl.columns) if (c.type === "num") checkVals(`toTable ${c.name}`, tbl.rows.map((r) => r[c.name]));
    const rows = tbl.rows.map((r, i) => ({ ...r, _id: i }));
    const cols = tbl.columns;
    const nums = cols.filter((c) => c.type === "num").map((c) => c.name), cats = cols.filter((c) => c.type === "cat").map((c) => c.name);

    // 集計・ピボット・絞り込み
    const keys = cats.slice(0, int(0, Math.min(2, cats.length)));
    const specs = Object.keys(AGGS).map((fn) => ({ fn, col: AGGS[fn].any ? cats[0] || nums[0] : nums[0] })).filter((s) => s.col || s.fn === "count");
    const g = guard("groupBy", () => groupBy(rows, keys, specs, cols));
    if (g) for (const r of g.rows) checkVals("groupBy", Object.values(r).filter((v) => !Array.isArray(v)));
    if (cats.length >= 2 && nums.length) guard("pivot", () => pivot(rows, cats[0], cats[1], { fn: "mean", col: nums[0] }, { totals: true }));
    const anyCol = pick(cols);
    for (const op of Object.keys(OPS)) guard(`filter ${op}`, () => rows.filter(makeFilter([{ col: anyCol.name, op, value: pick(["1", "赤", "x", "", "1、2"]), value2: "10" }], "and", cols)));

    // 列の計算
    for (const ex of ["[" + anyCol.name + "] * 2", "len([" + anyCol.name + "])", "if(isnull([" + anyCol.name + "]), 0, 1)", "round([" + anyCol.name + "] / 3, 2)", "concat([" + anyCol.name + "], \"!\")", "year([" + anyCol.name + "])", "[" + anyCol.name + "] % 0", "log([" + anyCol.name + "])", "[" + anyCol.name + "] ^ 400"]) {
      const r = guard(`expr ${ex}`, () => evalColumn(ex, cols, rows));
      if (r) checkVals(`expr ${ex}`, r.values);
    }

    // 学習器（目的変数をランダムに選ぶ）
    const usable = cols.filter((c) => !c.date);
    if (usable.length >= 2 && rows.length >= 1) {
      const target = pick(usable).name;
      const data = { name: "fuzz", columns: cols, rows, target };
      for (const kind of Object.keys(LEARNERS)) {
        const params = kind === "rf" ? { nTrees: 8 } : kind === "knn" ? { k: int(1, 9) } : {};
        const m = guard(`fit ${kind}`, () => fit(kind, params, data));
        if (m) {
          fits++;
          const res = guard(`predict ${kind}`, () => predictAll(m, rows));
          if (res) {
            checkVals(`predict ${kind}`, res.pred);
            for (const p of res.probs) if (p) checkVals(`probs ${kind}`, p);
          }
        }
        if (R() < 0.3) {
          const cv = guard(`cv ${kind}`, () => crossValidate(kind, params, data, int(2, 6), 1));
          if (cv?.metrics) for (const [mk, mv] of Object.entries(cv.metrics)) if (typeof mv === "number") checkVals(`cv ${kind} ${mk}`, [mv]);
          guard(`holdout ${kind}`, () => holdout(kind, params, data, 0.7, 1));
        }
      }
      if (R() < 0.2) guard("perm", () => permutationImportance("tree", {}, data, data, { repeats: 2 }));
    }

    // MT法・k-Means
    if (nums.length) {
      const items = nums.slice(0, 6);
      const m = guard("fitMT", () => fitMT(rows, items));
      if (m && m.k) {
        checkVals("mdOf", rows.map((r) => mdOf(m, r)));
        guard("contrib", () => contributions(m, rows[0]));
        if (rows.length > 4) guard("itemSelection", () => itemSelection(rows.slice(0, rows.length >> 1), rows.slice(rows.length >> 1), items));
      }
      const enc = guard("encoder", () => buildEncoder(rows, cols, items, true));
      if (enc && rows.length) {
        const X = rows.map((r) => enc.encode(r));
        const km = guard("kmeans", () => kmeans(X, int(1, 5), 1));
        if (km) checkVals("kmeans inertia", [km.inertia]);
      }
    }
  }
  assert.ok(tables > 150, `解析できた表が少なすぎる（${tables}）`);
  assert.ok(fits > 200, `学習できた回数が少なすぎる（${fits}）`);
  assert.deepEqual(failures.slice(0, 15), []);
});

test("境界ケース：1行・2行・全部欠損・1クラスだけ・全部同じ値", () => {
  failures.length = 0;
  const cols = [{ name: "x", type: "num" }, { name: "y", type: "cat", values: ["a", "b"] }, { name: "z", type: "num" }];
  const cases = {
    "1行": [{ x: 1, y: "a", z: 1 }],
    "2行": [{ x: 1, y: "a", z: 1 }, { x: 2, y: "b", z: 2 }],
    "x がすべて欠損": Array.from({ length: 20 }, (_, i) => ({ x: null, y: i % 2 ? "a" : "b", z: i })),
    "1クラスだけ": Array.from({ length: 20 }, (_, i) => ({ x: i, y: "a", z: i * 2 })),
    "全部同じ値": Array.from({ length: 20 }, () => ({ x: 3, y: "a", z: 3 })),
    "クラス b が1件": Array.from({ length: 20 }, (_, i) => ({ x: i, y: i === 3 ? "b" : "a", z: -i })),
  };
  for (const [name, rs] of Object.entries(cases)) {
    const rows = rs.map((r, i) => ({ ...r, _id: i }));
    for (const target of ["y", "z"]) {
      const data = { name, columns: cols, rows, target };
      for (const kind of Object.keys(LEARNERS)) {
        const m = guard(`${name}/${target}/${kind}`, () => fit(kind, { nTrees: 5 }, data));
        if (m) checkVals(`${name}/${target}/${kind}`, rows.map((r) => m.predict(r).value));
        guard(`${name}/${target}/${kind} cv`, () => crossValidate(kind, { nTrees: 5 }, data, 5));
        guard(`${name}/${target}/${kind} holdout`, () => holdout(kind, { nTrees: 5 }, data, 0.7));
      }
    }
    const m = guard(`${name} MT`, () => fitMT(rows, ["x", "z"]));
    if (m?.k) checkVals(`${name} MT`, rows.map((r) => mdOf(m, r)));
  }
  assert.deepEqual(failures.slice(0, 15), []);
});
