// 「何で比べるか（率）」と「いつから変わったか」
import { test } from "node:test";
import assert from "node:assert/strict";
import { ratioOf, shareOf, byRatio, byTime } from "../js/measure.js";
import { analyze } from "../js/insight.js";
import { buildReport, rateTable } from "../js/report.js";
import { barData, autoBar, barLabel } from "../js/charts/bardata.js";
import { parseCSV, cleanCells, toTable } from "../js/csv.js";
import { rng, gauss } from "../js/util.js";

const col = (name, type = "num", x = {}) => ({ name, type, ...x });
const day = (t) => `2026-04-${String(t + 1).padStart(2, "0")}`;
/** 日報：lines = { 名前: { q:生産数, p:(日)=>不良率 } } */
function daily(lines, seed = 1, T = 28) {
  const r = rng(seed), g = () => gauss(r), rows = [];
  for (const [l, { q, p }] of Object.entries(lines)) for (let t = 0; t < T; t++) {
    const n = q + Math.floor(r() * q * 0.1), e = n * p(t);
    rows.push({ _id: rows.length, ライン: l, 日付: day(t), 生産数: n, 不良数: Math.max(0, Math.round(e + g() * Math.sqrt(e))) });
  }
  return { columns: [col("ライン", "cat", { values: Object.keys(lines) }), col("日付", "cat", { date: true, values: [] }), col("生産数"), col("不良数")], rows, target: "不良数" };
}
const strip = (s) => s.replace(/<[^>]+>/g, "");

test("生産量が多いだけのラインを「悪い」と言わず、不良率で比べる", () => {
  const d = daily({ A: { q: 3000, p: () => 0.014 }, B: { q: 1000, p: () => 0.025 }, C: { q: 1000, p: () => 0.02 } });
  for (const target of ["不良数", null]) {
    const x = analyze({ ...d, target }).find((v) => v.kind === "rate");
    assert.match(strip(x.text), /最も高いのは B：2\.\d%、最も低いのは A：1\.\d%/);
    assert.ok(!analyze({ ...d, target }).some((v) => v.kind === "groupmean"));
  }
  const r = buildReport(d, {});
  assert.equal(r.title, "「不良率」の要因分析");
  assert.match(r.conclusion, /B の不良率/);
  assert.match(rateTable(r.evidence.find((v) => v.kind === "rate")), /生産数.*不良数.*不良率/);
});
test("率は「合計÷合計」で、行ごとの率の平均ではない", () => {
  const rows = [{ 店: "a", 検査数: 100, 不良数: 50 }, { 店: "a", 検査数: 900, 不良数: 0 }, { 店: "b", 検査数: 10, 不良数: null }];
  const d = { columns: [col("店", "cat", { values: ["a", "b"] }), col("検査数"), col("不良数")], rows: rows.map((r, _id) => ({ _id, ...r })), target: null };
  const p = autoBar(d, { x: "店", fn: "", top: 20, sort: "label" }), b = barData(d, p, null);
  assert.equal(p.fn, "share");
  assert.equal(barLabel(p), "不良率（%）");
  assert.deepEqual(b.series[0].values.map((v) => v.v), [5, null]);
});
test("率にする組は、名前と値の両方で確かめる", () => {
  const mk = (cols, rows, target = null) => ({ columns: cols.map((c) => col(c)), rows, target });
  const f = (cols, a, b, t) => ratioOf(mk(cols, [{ [cols[0]]: a, [cols[1]]: b }, { [cols[0]]: a, [cols[1]]: b }], t));
  assert.equal(f(["不良数（個）", "生産数（個）"], 3, 10).how, "不良数（個）÷生産数（個）");
  assert.equal(f(["NG数", "検査数"], 3, 10).name, "NG率");
  assert.equal(f(["返品数", "出荷数"], 3, 10).name, "返品率");
  const g = f(["不良数", "良品数"], 2, 8);
  assert.equal(g.how, "不良数÷（良品数＋不良数）");
  assert.equal(g.n({ 不良数: 2, 良品数: 8 }), 10);
  assert.equal(f(["不良数", "生産数"], 11, 10), null, "分子が分母を超える");
  assert.equal(f(["不良数", "生産数"], 1.5, 10), null, "整数でない（重量など）");
  assert.equal(f(["不良数", "温度"], 1, 10), null);
  assert.equal(f(["4月_不良数", "5月_生産数"], 1, 10), null, "別の月どうしは組にしない");
  assert.equal(f(["不良数", "生産数"], 1, 10, "生産数"), null, "ほかの列を調べているときは使わない");
});
test("変わった時期と、変わったグループを言う", () => {
  const d = daily({ A: { q: 1000, p: () => 0.02 }, B: { q: 1000, p: (t) => (t >= 15 ? 0.07 : 0.02) }, C: { q: 1000, p: () => 0.02 } });
  const [x] = byTime(d);
  assert.match(strip(x.text), /^ライン B の不良率が、2026年4月16日ごろから上がっています/);
  assert.deepEqual([x.act.params.x, x.act.params.group, x.act.params.fn], ["日付", "ライン", "share"]);
  const all = byTime(daily({ A: { q: 1000, p: (t) => (t >= 15 ? 0.02 : 0.05) }, B: { q: 1000, p: (t) => (t >= 15 ? 0.02 : 0.05) } }))[0];
  assert.match(strip(all.text), /^全体 の不良率が、.*下がって/, "全部のラインで起きたことは、全体の話として言う");
});
test("なだらかな変化は「ごろから」と言わない", () => {
  assert.match(byTime(daily({ A: { q: 5000, p: (t) => 0.02 + t * 0.002 }, B: { q: 5000, p: (t) => 0.02 + t * 0.002 } }))[0].text, /期間を通して<b>上がる傾向/);
});
test("差も変化もないデータでは、めったに言わない（200 回）", () => {
  let t = 0, g = 0;
  for (let s = 1; s <= 200; s++) { const d = daily({ A: { q: 500, p: () => 0.03 }, B: { q: 1500, p: () => 0.03 }, C: { q: 900, p: () => 0.03 } }, s * 17); t += byTime(d).length; g += byRatio(d, ratioOf(d)).length; }
  assert.ok(t <= 6 && g <= 6, `時期 ${t}・率 ${g}`);
});
test("期間が短い・日付がない・すべて 0 のときは黙る", () => {
  assert.equal(byTime(daily({ A: { q: 900, p: (t) => (t > 3 ? 0.2 : 0.02) } }, 1, 7)).length, 0);
  const d = daily({ A: { q: 900, p: () => 0 } });
  assert.equal(byTime(d).length + byRatio(d, ratioOf(d)).length, 0);
  assert.equal(byTime({ ...d, columns: d.columns.filter((c) => !c.date) }).length, 0);
});
test("判定は OK・NG の順にそろえ、割合のグラフは NG の割合を描く", () => {
  const d = toTable(cleanCells(parseCSV("ライン,判定\nA,NG\nA,OK\nB,OK\nB,OK\n").rows).rows);
  assert.deepEqual(d.columns[1].values, ["OK", "NG"]);
  const v = { ...d, target: "判定" };
  assert.equal(shareOf(v).name, "「判定＝NG」の割合");
  assert.deepEqual(barData(v, autoBar(v, { x: "ライン", fn: "share", sort: "label", top: 20 }), null).series[0].values.map((x) => x.v), [50, 0]);
});
test("棒グラフの「おまかせ」：日付なら推移。件数が全部同じ棒になるグラフは出さない。選んだ設定は変えない", () => {
  const d = toTable(cleanCells(parseCSV("年月,売上\n2026年1月,5\n2026年2月,7\n2026年3月,6\n").rows).rows), z = { ...d, target: null };
  const p = autoBar(z, { x: "", fn: "", kind: "" });
  assert.deepEqual([p.x, p.fn, p.y, p.kind], ["年月", "sum", "売上", "line"]);
  const q = autoBar(z, { x: "年月", fn: "count", kind: "bar" });
  assert.deepEqual([q.fn, q.kind], ["count", "bar"]);
});
test("種類が非常に多い列を当てたい列にしても固まらない", () => {
  const rows = Array.from({ length: 20000 }, (_, i) => ({ _id: i, t: "k" + (i % 8000), a: i % 97, b: i % 89 }));
  const s = Date.now();
  analyze({ columns: [col("t", "cat", { values: [...new Set(rows.map((r) => r.t))] }), col("a"), col("b")], rows, target: "t" });
  assert.ok(Date.now() - s < 2500);
});
