// 日本の現場の Excel の崩れ方（結合セル・多段見出し・小計・注記・〃・和暦・単位・表記ゆれ など）を正しく読めるか
import { test } from "node:test";
import assert from "node:assert/strict";
import { C } from "./fixtures/excel-cases.mjs";
import { parseCSV, cleanCells, toTable, tidyText, decodeCSV } from "../js/csv.js";

for (const [name, [text, g]] of Object.entries(C)) test(name, () => {
  const cells = parseCSV(text).rows, before = JSON.stringify(cells), c = cleanCells(cells), d = toTable(c.rows);
  assert.equal(JSON.stringify(cells), before, "渡した配列を書き換えない");
  const v = (n) => d.rows.map((r) => r[n]), type = (n) => { const x = d.columns.find((q) => q.name === n); return x?.date ? "date" : x?.type; };
  assert.equal(d.rows.length, g.n);
  assert.deepEqual(d.columns.map((x) => x.name), g.cols);
  for (const [n, s] of Object.entries(g.sum || {})) { assert.equal(type(n), "num", n); assert.ok(Math.abs(v(n).reduce((a, b) => a + (b ?? 0), 0) - s) < 1e-6, n); }
  for (const [n, m] of Object.entries(g.cat || {})) { const q = {}; for (const x of v(n)) q[x] = (q[x] || 0) + 1; assert.deepEqual(q, m); }
  for (const [n, t] of Object.entries(g.type || {})) assert.equal(type(n), t, n);
  for (const [n, x] of Object.entries(g.first || {})) if (x) assert.equal(v(n)[0], x);
  for (const [n, k] of Object.entries({ ...g.na, ...g.nafill })) assert.equal(v(n).filter((x) => x == null).length, k, n);
  if (g.clean) assert.equal(c.removed, null);
});
test("直したことは文章で伝え、「元のまま読む」では何も読み替えない", () => {
  const cells = parseCSV("実績表\t\t\r\nライン\t日\t数\r\nA\t1日\t3個\r\n\t2日\t4個\r\n\t3日\t5個\r\nB\t1日\t6個\r\n\t2日\t7個\r\n合計\t\t25個\r\n").rows, c = cleanCells(cells), t = toTable(c.rows);
  const s = tidyText(c.removed, t.notes).join("");
  for (const w of ["実績表", "合計", "結合セル", "単位「個」"]) assert.ok(s.includes(w), w);
  const raw = toTable(cells, true, false);
  assert.equal(raw.rows.length, 7);
  assert.equal(raw.notes.length, 0);
});
test("Excel の「Unicode テキスト」（UTF-16）を読む", () => {
  const u = new Uint8Array(Buffer.from("\ufeffライン\t数\r\nＡ\t1", "utf16le"));
  assert.equal(decodeCSV(u.buffer).text.replace(/^\ufeff/, "").slice(0, 3), "ライン");
});
