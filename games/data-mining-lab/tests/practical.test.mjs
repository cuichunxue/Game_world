// 実務での使い方（Excel の表の貼り付け・翌月分への差し替え・気づき）の回帰テスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV, toTable, cleanCells, removedText, guessTarget } from "../js/csv.js";
import { textSig, rng } from "../js/util.js";
import { analyze, focusClass } from "../js/insight.js";
import { baseline } from "../js/ml/common.js";
import { chi2Rates, welch, anova } from "../js/ml/signif.js";
import { barData } from "../js/charts/bardata.js";

const clean = (t, header = true) => cleanCells(parseCSV(t).rows, header);

test("表題行・空行・合計行を除き、数値の列は数値になる", () => {
  const c = clean("3月 不良集計表\t\t\r\n\t\t\r\n日付\tライン\t不良数\r\n2026/3/1\tA\t2\r\n2026/3/2\tB\t5\r\n\t\t\r\n合計\t\t7\r\n");
  assert.deepEqual(c.removed.totals, ["合計"]);
  assert.equal(c.removed.top.length, 2);
  assert.equal(c.removed.blank, 1);
  const t = toTable(c.rows);
  assert.deepEqual(t.columns.map((x) => [x.name, x.type]), [["日付", "cat"], ["ライン", "cat"], ["不良数", "num"]]);
  assert.equal(t.rows.length, 2);
  assert.match(removedText(c.removed), /3月 不良集計表/);
});
test("合計行のいろいろな書き方", () => {
  const head = "ライン\t区分\t個数\r\nA\t昼\t1\r\nA\t夜\t2\r\nB\t昼\t3\r\nB\t夜\t4\r\nC\t昼\t5\r\nC\t夜\t6\r\n";
  for (const r of ["合計\t\t21", "総 計\t\t21", "A 小計\t\t3", "A 集計\t\t3", "A\t小計\t", "Total\t\t21", "平均\t\t3.5"].filter((r) => /\d/.test(r))) assert.equal(clean(head + r).removed?.totals.length, 1, r);
  assert.equal(clean("店\t1月\t2月\r\nA\t1\t2\r\nB\t3\t4\r\nC\t3\t4\r\n合計\t7\t10").removed.totals.length, 1, "空欄のないクロス表");
});
test("本物のデータは除かない", () => {
  const same = (t, h) => { const cells = parseCSV(t).rows, c = cleanCells(cells, h); assert.equal(c.removed, null); assert.equal(c.rows, cells); };
  same("評価\t点\t備考\r\n平均\t3\t\r\n良い\t5\t\r\n平均\t3\ta\r\n悪い\t1\t\r\n平均\t2\tb\r\n"); // 「平均」が分類の名前
  same("名前\t評価\t点\t備考\r\nx\t平均\t3\t\r\ny\t良い\t5\t\r\nz\t悪い\t1\tb"); // 途中の列の「平均」と空欄
  same("\t1月\t2月\r\nA\t1\t2\r\nB\t3\t4\r\n"); // 左上が空欄の見出し
  same("a\t\t\t\r\n1\t2\t3\t4\r\n5\t6\t7\t8\r\n"); // 見出しがほとんど空：次の行は数値なので見出しとみなさない
  same("値\r\n1\r\n2\r\n3");
  same("x\ty\r\n1\t2\r\n3\t4", false);
});
test("文字列の印：長さと先頭が同じでも、中身が違えば別になる", () => {
  const a = "日付\t値\n" + "2026/3/1\t10\n".repeat(500), b = a.slice(0, -3) + "19\n";
  assert.equal(a.length, b.length);
  assert.notEqual(textSig(a), textSig(b));
  assert.equal(textSig(a), textSig("日付\t値\n" + "2026/3/1\t10\n".repeat(500)));
});

/** ライン B だけ不良が多く、温度も高い製造データ */
function factory(effect, seed = 7, n = 600) {
  const R = rng(seed), rows = [];
  for (let i = 0; i < n; i++) {
    const ln = "ABC"[Math.floor(R() * 3)], ng = R() < (effect && ln === "B" ? 0.25 : 0.05);
    rows.push({ _id: i, "ライン": ln, "作業者": "佐鈴田高"[Math.floor(R() * 4)], "温度": 180 + (R() - 0.5) * 6 + (effect && ng ? 3 : 0), "圧力": 5 + R(), "判定": ng ? "NG" : "OK" });
  }
  return { columns: [{ name: "ライン", type: "cat", values: ["A", "B", "C"] }, { name: "作業者", type: "cat", values: [..."佐鈴田高"] }, { name: "温度", type: "num" }, { name: "圧力", type: "num" }, { name: "判定", type: "cat", values: ["NG", "OK"] }], rows, target: "判定" };
}
test("気づき：仕込んだ原因（ライン B・温度）を先頭に、割合つきで示す", () => {
  const r = analyze(factory(true)).filter((x) => x.kind);
  assert.deepEqual(new Set(r.map((x) => x.col)), new Set(["ライン", "温度"]));
  assert.match(r.find((x) => x.col === "ライン").text, /<b>B：\d/);
});
test("気づき：差のないデータでは、めったに差があると言わない", () => {
  let hits = 0;
  for (let s = 1; s <= 200; s++) hits += analyze(factory(false, s * 31)).filter((x) => x.kind).length > 0;
  assert.ok(hits <= 10, `200 回中 ${hits} 回`); // 名目は割合・平均それぞれ 1% 以下
});
test("気づき：注目する値と、数値の目的変数", () => {
  assert.equal(focusClass([{ t: "OK" }, { t: "NG" }, { t: "NG" }], "t"), "NG");
  assert.equal(focusClass([{ t: "x" }, { t: "x" }, { t: "y" }], "t"), "y");
  assert.equal(focusClass([{ t: "x" }, { t: "z" }, { t: "y" }], "t"), null);
  const R = rng(3), rows = Array.from({ length: 300 }, (_, i) => ({ _id: i, "店": "渋新池"[i % 3], "売上": 100 + (i % 3) * 20 + R() * 30 }));
  const a = analyze({ columns: [{ name: "店", type: "cat", values: [..."渋新池"] }, { name: "売上", type: "num" }], rows, target: "売上" });
  assert.equal(a[0].col, "店");
  assert.ok(analyze({ columns: [{ name: "<img>", type: "cat", values: ["a", "b"] }], rows: rows.map((r, i) => ({ _id: i, "<img>": "ab"[+(i % 9 === 0)] })), target: "<img>" }).every((x) => !x.text.includes("<img>")), "列名をエスケープする");
});
test("検定は、当てにならないときや差がないときに null・大きな p を返す", () => {
  assert.equal(chi2Rates([{ n: 10, k: 0 }, { n: 10, k: 1 }]), null);
  assert.equal(chi2Rates([{ n: 10, k: 0 }, { n: 10, k: 0 }]), null);
  assert.ok(Math.abs(chi2Rates([{ n: 100, k: 20 }, { n: 100, k: 20 }]).p - 1) < 1e-12);
  assert.equal(welch({ n: 5, mean: 1, var: 0 }, { n: 5, mean: 1, var: 0 }), null);
  assert.equal(anova([{ n: 5, mean: 1, var: 0 }, { n: 5, mean: 2, var: 0 }]), null);
});
test("比べる基準：多数派だけを答えた場合の正解率", () => {
  assert.deepEqual(baseline({ perClass: [{ cls: "NG", support: 60 }, { cls: "OK", support: 540 }] }), { cls: "OK", acc: 0.9 });
  assert.equal(baseline({ rmse: 1 }), null);
});
test("棒グラフ：日付・年月は途中を抜かずに全期間を出し、ふつうの分類は「その他」にまとめる", () => {
  const p = { x: "x", fn: "count", y: "", group: "", kind: "bar", sort: "label", top: 20 };
  const mk = (vals, extra = {}) => ({ columns: [{ name: "x", type: "cat", values: vals, ...extra }], rows: vals.map((v, i) => ({ _id: i, x: v })) });
  const days = Array.from({ length: 28 }, (_, i) => `2026-03-${String(i + 1).padStart(2, "0")}`);
  assert.deepEqual(barData(mk(days, { date: true }), p, null).cats, days);
  assert.equal(barData(mk(Array.from({ length: 30 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`)), p, null).cats.length, 30);
  assert.equal(barData(mk(Array.from({ length: 30 }, (_, i) => "商品" + i)), p, null).cats.length, 21);
});

test("レポート：結論・期間・根拠を自動で組み、元データの行や HTML を混ぜない", async () => {
  const { buildReport, reportHTML, rateTable } = await import("../js/report.js");
  const d = factory(true);
  d.columns.push({ name: "日付", type: "cat", date: true, ignore: true, values: ["2026-03-01", "2026-03-28"] }, { name: "氏名", type: "cat", ignore: true, values: [] });
  d.rows.forEach((r, i) => { r["日付"] = i % 2 ? "2026-03-28" : "2026-03-01"; r["氏名"] = i === 3 ? null : `秘密${i}さん`; });
  const r = buildReport(d, { fileName: "<b>3月.csv", total: 700, tidy: ["合計の行 1行（合計）を除きました。"], edits: 2 });
  assert.equal(r.title, "「判定＝NG」の要因分析");
  assert.match(r.conclusion, /次の 2点です[\s\S]*・ライン：B の割合が/);
  assert.deepEqual(r.meta.find((x) => x[0] === "期間"), ["期間", "2026-03-01 〜 2026-03-28"]);
  assert.equal(r.notes.length, 3);
  r.evidence = r.evidence.map((x, i) => ({ id: "e" + i, head: x.short, html: x.kind === "rate" ? rateTable(x) : "" }));
  const html = reportHTML({ ...r, date: "2026年3月31日", next: "<script>x</script>", extra: [] });
  assert.ok(!html.includes("秘密") && !html.includes("<script>") && !html.includes("<b>3月") && !/undefined|NaN/.test(html));
  assert.ok(!/(src|href)="?https?:/.test(html), "外部のファイルを読まない");
});
test("レポート：差がない・目的変数がないデータでも作れる", async () => {
  const { buildReport } = await import("../js/report.js");
  assert.match(buildReport(factory(false, 5)).conclusion, /見つかりませんでした/);
  const r = buildReport({ ...factory(true), target: null });
  assert.deepEqual([r.title, r.conclusion, r.evidence.length], ["データ分析レポート", "", 0]);
});

/* ---------- 公開データでの検証（2026-12）で見つかった不具合 ---------- */
test("15 万行でも読み込める（行数ぶんの引数を一度に渡さない）", () => {
  const cells = [["a", "b"], ...Array.from({ length: 150000 }, (_, i) => [String(i % 7), "x"])];
  assert.equal(toTable(cleanCells(cells).rows).rows.length, 150000);
});
test("見出しのない行番号の列は分析に使わない。左上が空の表の見出しは表題とみなさない", async () => {
  const t = toTable(cleanCells(parseCSV(",x\n0,5\n1,7\n2,6").rows).rows);
  assert.deepEqual(t.columns.map((c) => [c.name, c.type, !!c.ignore]), [["列1", "cat", true], ["x", "num", false]]);
  assert.equal(toTable(parseCSV(",x\n5,5\n9,7").rows).columns[0].type, "num");
});
test("列名：「No rearrest」は番号の列ではない。目的変数は survived を class より優先", () => {
  const t = toTable(parseCSV("No rearrest,No.,class,survived\n5,1,1st,yes\n7,2,2nd,no").rows);
  assert.deepEqual(t.columns.map((c) => c.type), ["num", "cat", "cat", "cat"]);
  assert.equal(guessTarget(t.columns), "survived");
});
test("ISO 形式の日時（Z・時差つき）を日付として読む", async () => {
  const { normDate } = await import("../js/csv.js");
  assert.equal(normDate("2013-01-01T05:00:00Z"), "2013-01-01 05:00");
  assert.equal(normDate("2013-01-01 05:00:00.123+09:00"), "2013-01-01 05:00");
});
test("見出しのない表に気づく（年だけの見出しは除く）", async () => {
  const { looksHeaderless } = await import("../js/csv.js");
  const f = (t) => looksHeaderless(parseCSV(t).rows);
  assert.deepEqual([f("0.4,0.3\n0.5,0.2"), f("2019,2020\n5,6"), f("a,1\n5,6"), f(",1\n5,6")], [true, false, false, false]);
});
test("0/1 の目的変数は分類として扱い、集計では平均＝割合として使える", async () => {
  const { flagTarget, flagAsNum } = await import("../js/csv.js");
  const mk = (v) => ({ target: "y", columns: [{ name: "y", type: "num" }], rows: v.map((y, i) => ({ _id: i, y })) });
  const d = flagTarget(mk([0, 1, 1, null]));
  assert.deepEqual([d.columns[0].type, d.rows.map((r) => r.y)], ["cat", ["0", "1", "1", null]]);
  assert.deepEqual(flagAsNum(d).rows.map((r) => r.y), [0, 1, 1, null]);
  assert.equal(flagAsNum(d), flagAsNum(d));
  for (const v of [[0, 1, 2], [1, 1], [0.5, 1]]) assert.equal(flagTarget(mk(v)).columns[0].type, "num");
});
test("気づき：0/1 やほとんど同じ値の列を、外れ値と言わない", () => {
  const rows = Array.from({ length: 200 }, (_, i) => ({ _id: i, f: i % 10 ? 0 : 1, g: i % 20 ? 5 : i }));
  assert.ok(!analyze({ target: null, columns: [{ name: "f", type: "num" }, { name: "g", type: "num" }], rows }).some((x) => /外れ値/.test(x.text)));
});
test("kNN：同じ距離の行が多い表でも、行の並び順で答えが変わらない", async () => {
  const { fitKNN } = await import("../js/ml/knn.js");
  const rows = Array.from({ length: 100 }, (_, i) => ({ s: i % 2 ? "男" : "女", y: i % 2 ? (i < 80 ? "no" : "yes") : i < 20 ? "no" : "yes" }));
  const go = (rs) => { const m = fitKNN({ rows: rs, columns: [{ name: "s", type: "cat", values: ["女", "男"] }], features: ["s"], target: "y", task: "classification", params: { k: 5 }, classes: ["no", "yes"] }); return ["男", "女"].map((s) => m.predict({ s }).probs[1].toFixed(6)); };
  assert.deepEqual(go(rows), ["0.200000", "0.800000"]);
  assert.deepEqual(go([...rows].reverse()), go(rows));
});
