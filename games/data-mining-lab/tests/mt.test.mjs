// MT法（マハラノビス・タグチ法）の自動テスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { invert, chi2Quantile, normQuantile, fitMT, mdOf, contributions, orthogonalArray, itemSelection, snLarger } from "../js/ml/mt.js";
import { aucBinary } from "../js/ml/common.js";
import { loadSample } from "../data/samples.js";

const close = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

test("逆行列：A·A⁻¹ = I、特異行列は null", () => {
  const A = [[4, 2, 0.5], [2, 3, 1], [0.5, 1, 2]], B = invert(A);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) close(A[i].reduce((s, v, k) => s + v * B[k][j], 0), i === j ? 1 : 0, 1e-9);
  assert.equal(invert([[1, 2], [2, 4]]), null);
});

test("分位点：標準正規とカイ二乗の既知値", () => {
  close(normQuantile(0.975), 1.959964, 1e-5);
  close(normQuantile(0.01), -2.326348, 1e-5);
  close(chi2Quantile(0.99, 10), 23.2093, 1e-3);
  close(chi2Quantile(0.99, 5), 15.0863, 1e-3);
  close(chi2Quantile(0.999, 7), 24.3219, 1e-3);
  close(chi2Quantile(0.95, 1), 3.8415, 1e-3);
  close(chi2Quantile(0.99, 60), 88.3794, 1e-3);
});

test("単位空間の MD² の平均はおよそ 1、寄与の合計は MD²", () => {
  const d = loadSample("factory");
  const unit = d.rows.filter((r) => r["判定"] === "正常");
  const items = ["回転数", "電流", "温度", "圧力", "振動", "流量", "湿度"];
  const m = fitMT(unit, items);
  assert.equal(m.k, 7);
  const avg = unit.reduce((s, r) => s + mdOf(m, r), 0) / unit.length;
  close(avg, (unit.length - 1) / unit.length, 1e-6);
  const row = d.rows.find((r) => r["判定"] === "異常");
  close(contributions(m, row).reduce((s, c) => s + c.contrib, 0), mdOf(m, row), 1e-9);
});

test("製造ラインの異常を MD² で見分けられる（AUC と検出率）", () => {
  const d = loadSample("factory");
  const unit = d.rows.filter((r) => r["判定"] === "正常");
  const m = fitMT(unit, ["回転数", "電流", "温度", "圧力", "振動", "流量", "湿度"]);
  const md = d.rows.map((r) => mdOf(m, r)), lab = d.rows.map((r) => r["判定"] === "異常");
  const auc = aucBinary(md, lab);
  assert.ok(auc > 0.95, `AUC ${auc}`);
  const thr = chi2Quantile(0.99, m.k) / m.k;
  const pos = lab.filter(Boolean).length, tp = md.filter((v, i) => lab[i] && v > thr).length;
  const fp = md.filter((v, i) => !lab[i] && v > thr).length;
  assert.ok(tp / pos > 0.8, `検出率 ${tp / pos}`);
  assert.ok(fp / (lab.length - pos) < 0.03, `誤報率 ${fp / (lab.length - pos)}`);
});

test("直交表は各2列の水準の組み合わせが均等（直交性）", () => {
  for (const k of [3, 7, 11, 20]) {
    const { N, runs } = orthogonalArray(k);
    assert.ok(N >= k + 1);
    for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) {
      const cnt = [0, 0, 0, 0];
      runs.forEach((r) => cnt[(r[a] ? 0 : 2) + (r[b] ? 0 : 1)]++);
      assert.deepEqual(cnt, [N / 4, N / 4, N / 4, N / 4]);
    }
  }
});

test("項目選択：ノイズ項目（湿度）の利得は低く、SN 比が改善する", () => {
  const d = loadSample("factory");
  const unit = d.rows.filter((r) => r["判定"] === "正常"), abn = d.rows.filter((r) => r["判定"] === "異常");
  const s = itemSelection(unit, abn, ["回転数", "電流", "温度", "圧力", "振動", "流量", "湿度"]);
  assert.equal(s.oa.N, 8);
  const g = Object.fromEntries(s.gains.map((x) => [x.item, x.gain]));
  assert.ok(g["湿度"] < 0.5, `湿度の利得 ${g["湿度"]}`);
  assert.ok(Math.max(...Object.values(g)) > 1);
  assert.ok(!s.best.includes("湿度"));
  assert.ok(s.snBest >= s.snAll - 0.5, `${s.snBest} vs ${s.snAll}`);
});

test("多重共線性・一定の列・欠損でも NaN にならない", () => {
  const rows = Array.from({ length: 50 }, (_, i) => ({ a: i, b: i * 2, c: 5, d: i % 7 === 0 ? null : Math.sin(i) }));
  const m = fitMT(rows, ["a", "b", "c", "d"]);
  assert.deepEqual(m.dropped, ["c"]);
  assert.ok(m.ridge || m.collinear.length);
  for (const r of rows) assert.ok(Number.isFinite(mdOf(m, r)));
  assert.equal(snLarger([]), -Infinity);
});
