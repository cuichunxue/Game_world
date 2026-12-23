// 「目的から始める」の見本：開いた直後に、原因と変化の文章が必ず出ること
import test from "node:test";
import assert from "node:assert/strict";
import { dailyReportSample } from "../js/trial.js";

test("見本の製造日報は毎回同じで、形がそろっている", () => {
  const t = dailyReportSample();
  assert.equal(t, dailyReportSample());
  const rows = t.split("\n").map((l) => l.split("\t"));
  assert.ok(rows.length > 300 && rows.every((r) => r.length === 6));
});
test("見本では、ラインB の不良率だけが 6 月中旬から上がる", () => {
  const rows = dailyReportSample().split("\n").slice(1).map((l) => l.split("\t"));
  const rate = (line, from, to) => { const r = rows.filter((x) => x[1] === line && x[0] >= from && x[0] < to); return r.reduce((a, x) => a + +x[5], 0) / r.reduce((a, x) => a + +x[4], 0); };
  assert.ok(rate("B", "2026/06/20", "2026/08/01") > 2 * rate("B", "2026/04/01", "2026/06/10"));
  for (const l of ["A", "C"]) assert.ok(Math.abs(rate(l, "2026/06/20", "2026/08/01") - rate(l, "2026/04/01", "2026/06/10")) < 0.005);
});
