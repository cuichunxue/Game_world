// csv.js — CSV の読み込みと型推定（DOM に依存しない。テストと Worker からも使える）
// 実務の CSV に対応：BOM・引用符内の改行・区切り文字の自動判定・Shift_JIS・桁区切り（1,234）・通貨（¥1,200 / 1200円）・
// 全角数字・会計の負数（(1,000)・▲1,000）・パーセント・日付（2024/1/5 → 2024-01-05 に正規化）

export class DataError extends Error { name = "UserError"; }

const NA = new Set(["", "na", "n/a", "nan", "null", "none", "?", "-", "－", "欠損", "#n/a", "#value!", "#div/0!"]);
export const isNA = (s) => NA.has(String(s).trim().toLowerCase());

/** 文字コードを自動判定して文字列に（UTF-8 で読めなければ Excel の日本語 CSV＝Shift_JIS とみなす） */
export function decodeCSV(buf, encoding = "auto") {
  if (encoding !== "auto") {
    try { return { text: new TextDecoder(encoding.toLowerCase()).decode(buf), encoding }; } catch { /* 下で自動判定 */ }
  }
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, ""), encoding: "UTF-8" }; }
  catch { return { text: new TextDecoder("shift_jis").decode(buf), encoding: "Shift_JIS" }; }
}

/** CSV を行の配列に分解（ダブルクォート・改行入りの値に対応） */
export function parseCSV(text, delim = "auto") {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (delim === "auto") delim = sniffDelimiter(text);
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"' && field === "") q = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); if (row.length > 1 || row[0] !== "") rows.push(row); }
  return { rows, delim };
}

/** 最初の数行で、列数がいちばん安定する区切り文字を選ぶ */
export function sniffDelimiter(text) {
  const lines = text.slice(0, 20000).split(/\r?\n/).filter((l) => l.trim()).slice(0, 20);
  let best = ",", bestScore = -1;
  for (const d of [",", "\t", ";", "|"]) {
    const counts = lines.map((l) => splitCount(l, d));
    const first = counts[0] || 0;
    if (!first) continue;
    const same = counts.filter((c) => c === first).length;
    const score = same * 1000 + first;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}
function splitCount(line, d) {
  let n = 0, q = false;
  for (const c of line) { if (c === '"') q = !q; else if (c === d && !q) n++; }
  return n;
}

const Z2H = (s) => (!/[^\x00-\x7f]/.test(s) ? s : s.replace(/[０-９．，－＋％]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[−ー]/g, (c, i) => (i === 0 ? "-" : c)));
/** 文字列 → 数値（数値でなければ NaN）。¥・円・%・桁区切り・全角数字に対応 */
export function parseNum(raw) {
  if (typeof raw === "number") return raw;
  let s = Z2H(String(raw).trim());
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); } // 会計表記 (1,200)
  else if (/^[▲△]/.test(s)) { neg = true; s = s.slice(1).trim(); } // 会計表記 ▲1,200・△1,200（日本の決算書・帳票）
  s = s.replace(/^[¥￥$€£]\s*/, "").replace(/\s*(円|%|％)$/, "");
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return NaN;
  const v = Number(s);
  return neg ? -v : v;
}

const DATE_RE = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
/** 日付らしい文字列を YYYY-MM-DD（時刻があれば YYYY-MM-DD HH:MM）にそろえる。日付でなければ null */
export function normDate(raw) {
  const m = DATE_RE.exec(String(raw).trim());
  if (!m) return null;
  const [, y, mo, d, hh, mm] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  if (dt.getUTCMonth() !== +mo - 1 || dt.getUTCDate() !== +d) return null; // 2月30日などの存在しない日付
  if (hh != null && (+hh > 23 || +mm > 59)) return null;
  const p = (x) => String(x).padStart(2, "0");
  return `${y}-${p(mo)}-${p(d)}` + (hh != null ? ` ${p(hh)}:${mm}` : "");
}

// 識別子（コード・番号）とみなす列名。数値の大小に意味がないので、カテゴリとして扱い、モデルには使わない
const ID_RE = [/(?<![a-z])(id|no|code)\.?$/i, /^id([_\s-]|$)/i, /^no([_\s-]*\d*)\.?$/i, /(番号|コード|ＩＤ)$/];
const ID_NAME = { test: (n) => ID_RE.some((r) => r.test(n.trim())) };
/** 先頭が 0 の整数（郵便番号・社員番号「007」など）や 16 桁以上の数字（カード番号など）は、数値にすると情報が壊れる */
const isCodeLike = (s) => { const t = Z2H(s); return /^0\d+$/.test(t) || /^\d{16,}$/.test(t); };

/* ---------- Excel の表にありがちな「データではない行」を取り除く ---------- */
const TOTAL_RE = /^(合計|総計|総合計|小計|累計|total|grandtotal|subtotal)$/i; // どの列にあっても合計行のしるし（空欄を伴うとき）
const TOTAL_HEAD_RE = /^(合計|総計|総合計|小計|累計|計|平均|total|grandtotal|subtotal|sum|average)$/i; // 行の先頭にあるとき
/** いちばん長い行のセルの数（Math.max(...行) は 10 万行を超えると落ちるので使わない） */
const widthOf = (rows) => rows.reduce((a, r) => Math.max(a, r.length), 0);
const filled = (r) => r.reduce((a, s) => a + (String(s ?? "").trim() !== ""), 0);
/** セルの配列から、表題行（見出しより上）・合計行・空行を除く。何を除いたかも返す */
export function cleanCells(cells, header = true) {
  const removed = { top: [], totals: [], blank: 0 };
  let rows = cells;
  if (header && cells.length > 2) {
    const counts = cells.slice(0, 200).map(filled).filter((n) => n).sort((a, b) => a - b);
    const usual = counts[Math.floor(counts.length / 2)] || 0; // ふつうの行で埋まっているセルの数
    const need = Math.max(2, usual / 2);
    const h = cells.findIndex((r) => filled(r) >= need);
    // 見出しらしい行（数値や日付を含まない）が見つかったときだけ、その上を表題とみなす
    // 左上だけが空欄の見出し（行番号つきの表・クロス集計）は、表題ではなく見出し
    const corner = cells[0].length > 1 && !String(cells[0][0] ?? "").trim() && filled(cells[0]) === cells[0].length - 1;
    const isHead = !corner && h > 0 && h <= 10 && cells[h].every((s) => { const t = String(s ?? "").trim(); return !t || (!Number.isFinite(parseNum(t)) && !normDate(t)); });
    if (isHead && usual >= 2) { removed.top = cells.slice(0, h).map((r) => r.map((s) => String(s ?? "").trim()).filter(Boolean).join(" ")); rows = cells.slice(h); }
  }
  const head = header ? rows.slice(0, 1) : [], width = widthOf(rows);
  const data = header ? rows.slice(1) : rows;
  const flat = (s) => String(s ?? "").replace(/[\s　]/g, "");
  const headOf = (r) => String(r.find((s) => String(s ?? "").trim() !== "") ?? "").trim();
  const seen = new Map(); // 行の先頭の語が何回出てくるか（くり返し出てくる語は、合計ではなく分類の名前とみなす）
  for (const r of data) { const k = headOf(r); seen.set(k, (seen.get(k) || 0) + 1); }
  const isTotal = (r, n) => {
    if (!r.some((s) => { const t = String(s ?? "").trim(); return t && Number.isFinite(parseNum(t)); })) return false;
    const k = headOf(r), once = seen.get(k) === 1, gap = n < width;
    if (TOTAL_HEAD_RE.test(flat(k)) && once) return true; // 「合計 | 6 | 9」
    if (once && /[\s　](小計|合計|集計)$/.test(k)) return true; // 「A 小計」「A 集計」
    if (once && gap && /(小計|合計|総計)$/.test(k)) return true; // 「A小計 | （空） | 9」
    return gap && r.some((s) => TOTAL_RE.test(flat(s))); // 「A | 小計 | （空） | 9」
  };
  const body = [], totals = [];
  let blank = 0;
  for (const r of data) {
    const n = filled(r);
    if (!n && width > 1) blank++;
    else (isTotal(r, n) ? totals : body).push(r);
  }
  // 多すぎるときは「合計」という名前の分類とみなして残す
  const drop = totals.length && totals.length <= Math.max(1, data.length * 0.3) && body.length > 0;
  removed.blank = blank;
  if (drop) removed.totals = totals.map(headOf);
  const out = drop ? body : data.filter((r) => filled(r) || width <= 1);
  if (!removed.top.length && !removed.totals.length && !blank) return { rows: cells, removed: null };
  return { rows: [...head, ...out], removed };
}
/** 除いた行の説明文 */
export function removedText(m) {
  if (!m) return "";
  const cut = (s) => (s.length > 20 ? s.slice(0, 20) + "…" : s);
  const top = m.top.filter(Boolean);
  return [m.top.length && `見出しより上の ${m.top.length}行${top.length ? `（${cut(top[0])}）` : ""}`, m.totals.length && `合計の行 ${m.totals.length}行（${cut(m.totals[0])}${m.totals.length > 1 ? " など" : ""}）`, m.blank && `空の行 ${m.blank}行`].filter(Boolean).join("、");
}

/** 1 行目がすべて数値＝見出しではなくデータらしい（年だけが並ぶ見出し「2019, 2020, …」は除く） */
export function looksHeaderless(cells) {
  const v = (cells[0] || []).map(parseNum);
  return cells.length > 1 && v.length > 1 && v.every(Number.isFinite) && !v.every((x) => Number.isInteger(x) && x >= 1900 && x <= 2100);
}

/** 型を推定してデータ形式 {columns, rows} に変換 */
export function toTable(cells, header = true) {
  if (!cells.length) throw new DataError("ファイルが空です。");
  const width = widthOf(cells);
  let names = header ? cells[0].map((s, i) => s.trim() || `列${i + 1}`) : Array.from({ length: width }, (_, i) => `列${i + 1}`);
  while (names.length < width) names.push(`列${names.length + 1}`);
  const seen = {};
  names = names.map((n) => ((seen[n] = (seen[n] || 0) + 1) > 1 ? `${n}_${seen[n]}` : n));
  const body = header ? cells.slice(1) : cells;
  if (!body.length) throw new DataError("データの行がありません（見出し行だけです）。");
  // 見出しが空の先頭列に 0 か 1 からの連番があるとき（pandas や R の書き出し）は、行番号なので分析に使わない
  const rowNo = header && !String(cells[0][0] ?? "").trim() && width > 1 && body.length > 1 && [0, 1].some((s) => body.every((r, i) => (r[0] ?? "").trim() === String(i + s)));
  const columns = names.map((name, j) => {
    if (j === 0 && rowNo) return { name, type: "cat", values: body.map((r) => r[0].trim()), ignore: true };
    let num = true, date = true, any = false;
    const uniq = new Set();
    for (const r of body) {
      const s = (r[j] ?? "").trim();
      if (isNA(s)) continue;
      any = true;
      uniq.add(s);
      if (num && (!Number.isFinite(parseNum(s)) || isCodeLike(s))) num = false;
      if (date && !normDate(s) && !DATE_RE.test(s)) date = false; // 形が日付なら、2月30日のような誤記があっても日付の列とみなす（その値は欠損）
      if (!num && !date && uniq.size > 5000) break;
    }
    if (num && any && !ID_NAME.test(name)) return { name, type: "num" };
    if (date && any) return { name, type: "cat", date: true, ignore: true }; // 日付は「列の計算」で年・月などに分けて使う
    const values = [...uniq].sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));
    const col = { name, type: "cat", values };
    if (values.length > 30 && values.length > body.length * 0.6) col.ignore = true; // 名前・ID のような列はモデルに使わない
    if (ID_NAME.test(name) && values.length > Math.min(30, body.length * 0.5)) col.ignore = true; // 「顧客ID」「社員番号」など
    return col;
  });
  const rows = body.map((r) => {
    const o = {};
    columns.forEach((c, j) => {
      const s = (r[j] ?? "").trim();
      o[c.name] = isNA(s) ? null : c.type === "num" ? parseNum(s) : c.date ? normDate(s) : s;
    });
    return o;
  });
  for (const c of columns) if (c.date) c.values = [...new Set(rows.map((r) => r[c.name]).filter((v) => v != null))].sort();
  return { columns, rows };
}

const TARGET_NAMES = ["目的変数", "target", "label", "survived", "生存", "正解", "species", "種類", "y", "class", "クラス"] // 前にあるものほど優先;
export function guessTarget(columns) {
  for (const n of TARGET_NAMES) { const c = columns.find((x) => x.name.toLowerCase() === n && !x.ignore); if (c) return c.name; }
  const last = columns[columns.length - 1];
  return last && last.type === "cat" && !last.ignore && last.values.length <= 10 ? last.name : "";
}

/** 当てたい列が 0/1 だけの数値なら、カテゴリ（flag 付き）に変えて分類として扱う。集計などでは flagAsNum で数値に戻して使う */
export function flagTarget(d) {
  const c = d.columns.find((x) => x.name === d.target);
  if (c?.type !== "num") return d;
  const seen = new Set();
  for (const r of d.rows) { const v = r[c.name]; if (v == null) continue; if (v !== 0 && v !== 1) return d; seen.add(v); }
  if (seen.size < 2) return d;
  return { ...d, columns: d.columns.map((x) => (x === c ? { name: c.name, type: "cat", values: ["0", "1"], flag: true } : x)), rows: d.rows.map((r) => (r[c.name] == null ? r : { ...r, [c.name]: String(r[c.name]) })) };
}
const numView = new WeakMap();
/** flagTarget で分類にした 0/1 の列を、数値として見る（平均＝割合、合計＝件数。同じデータには同じ結果を返す） */
export function flagAsNum(d) {
  const fs = d?.columns.filter((c) => c.flag && c.type === "cat") || [];
  if (!fs.length) return d;
  if (!numView.has(d)) numView.set(d, { ...d, columns: d.columns.map((c) => (fs.includes(c) ? { name: c.name, type: "num", flag: true } : c)), rows: d.rows.map((r) => { const o = { ...r }; for (const c of fs) o[c.name] = r[c.name] == null ? null : parseNum(r[c.name]); return o; }) });
  return numView.get(d);
}

/* ---------- 書き出し ---------- */
const cell = (v) => {
  if (v == null || (typeof v === "number" && Number.isNaN(v))) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** 見出しと行（配列の配列）→ CSV 文字列（Excel で文字化けしないよう BOM 付き） */
export function toCSV(header, rows) {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
/** データ形式 → CSV */
export function dataToCSV(d, rows = d.rows) {
  const cols = d.columns.map((c) => c.name);
  return toCSV(cols, rows.map((r) => cols.map((c) => r[c])));
}
