// csv.js — CSV の読み込みと型推定（DOM に依存しない。テストと Worker からも使える）
// 実務の CSV に対応：BOM・引用符内の改行・区切り文字の自動判定・Shift_JIS・桁区切り（1,234）・通貨（¥1,200 / 1200円）・
// 全角数字・会計の負数（(1,000)・▲1,000）・パーセント・日付（2024/1/5 → 2024-01-05 に正規化）
import { FOCUS_WORDS } from "./util.js";

export class DataError extends Error { name = "UserError"; }

const NA = new Set(["", "na", "n/a", "nan", "null", "none", "?", "-", "－", "欠損", "ー", "−", "―", "–", "—", "#n/a", "#value!", "#div/0!", "#ref!", "#name?", "#num!", "#null!"]);
export const isNA = (s) => { const t = String(s).trim(); return NA.has(t.toLowerCase()) || /^#{2,}$/.test(t); }; // ### は Excel で列幅が足りないときの表示
/** 数値・日付の列でだけ「値なし」とみなす書き方（判定の列などでは意味のある分類かもしれない） */
const SOFT_NA = /^(未測定|未計測|未入力|未記入|未実施|未定|欠測|測定不能|測定不可|測定なし|データなし|…+|‥|\.{2,}|[/／・*＊]|n\.?d\.?)$/i;

/** 文字コードを自動判定して文字列に（UTF-8 で読めなければ Excel の日本語 CSV＝Shift_JIS とみなす） */
export function decodeCSV(buf, encoding = "auto") {
  if (encoding !== "auto") {
    try { return { text: new TextDecoder(encoding.toLowerCase()).decode(buf), encoding }; } catch { /* 下で自動判定 */ }
  }
  const b = new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, Math.min(2, buf.byteLength)); // Excel の「Unicode テキスト」は UTF-16
  if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(buf), encoding: "UTF-16LE" };
  if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(buf), encoding: "UTF-16BE" };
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
  const part = text.slice(0, 20000), all = part.split(/\r?\n/).filter((l) => l.trim());
  // 引用符の中の改行（Excel のセル内改行）では行を分けない
  const recs = [""];
  let q = false;
  for (const c of part) { if (c === '"') q = !q; if (c === "\n" && !q) recs.push(""); else recs[recs.length - 1] += c; }
  const lines = (q && text.length <= 20000 ? all : recs.filter((l) => l.trim())).slice(0, 20);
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
const YM_RE = /^(\d{4})(?:年(\d{1,2})月|[-/](\d{2}))$/; // 2026年4月・2026/04
const ERA = { 令和: 2018, 平成: 1988, 昭和: 1925, 大正: 1911, R: 2018, H: 1988, S: 1925, T: 1911 };
const ERA_RE = /^(令和|平成|昭和|大正|[RHST](?=\d{1,2}[./年]))\s?(\d{1,2}|元)[-/.年](?=\d)/i;
const collator = new Intl.Collator("ja", { numeric: true });
const NOYEAR_RE = /^(\d{1,2}月\d{1,2}日|\d{1,2}\/\d{1,2})$/; // 年のない日付（4月1日・4/1）
const pad = (x) => String(x).padStart(2, "0");
/** 和暦 → 西暦、曜日（水）・全角数字を取り除く */
function plainDate(raw) {
  const s = Z2H(String(raw).trim()).replace(/／/g, "/").replace(/\s*[(（][日月火水木金土](?:曜日?)?(?:・祝|祝)?[)）]/, "").replace(/\s*[日月火水木金土]曜日?$/, "");
  return s.replace(ERA_RE, (_, e, y) => { const k = ERA[e] ?? ERA[e.toUpperCase()]; return `${k + (y === "元" ? 1 : +y)}${/年\s*$/.test(_) ? "年" : _.at(-1)}`; }).replace(/([年月])\s+/g, "$1");
}
/** 日付らしい文字列を YYYY-MM-DD（時刻があれば YYYY-MM-DD HH:MM、年月だけなら YYYY-MM）にそろえる。日付でなければ null */
export function normDate(raw) {
  const s = String(raw).trim();
  if (s.length < 5 || !/\d|元/.test(s) || /^[\d.,+-]+$/.test(s) && !/^\d{4}[-.]\d/.test(s)) return null;
  const t = plainDate(s), m = DATE_RE.exec(t);
  if (!m) { const y = YM_RE.exec(t), mo = y && +(y[2] ?? y[3]); return y && mo >= 1 && mo <= 12 && +y[1] >= 1868 ? `${y[1]}-${pad(mo)}` : null; }
  const [, y, mo, d, hh, mm] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  if (dt.getUTCMonth() !== +mo - 1 || dt.getUTCDate() !== +d) return null; // 2月30日などの存在しない日付
  if (hh != null && (+hh > 23 || +mm > 59)) return null;
  return `${y}-${pad(mo)}-${pad(d)}` + (hh != null ? ` ${pad(hh)}:${mm}` : "");
}
/** 日付の列名のとき：20260401 や Excel の通し番号（46113）を日付に */
const DATE_NAME = /(日付|年月日|月日|日時|[^\s]日|^日|date)$/i;
function packedDate(s) {
  const m = /^(19|20)(\d{2})(\d{2})(\d{2})$/.exec(s);
  if (m) return normDate(`${m[1]}${m[2]}-${m[3]}-${m[4]}`);
  if (/^[34]\d{4}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + +s * 864e5).toISOString().slice(0, 10);
  return null;
}

/* 単位つきの数値（12個・3.5mm）。型番（10A など）と紛れないよう、よく使う単位だけ */
const UNITS = new Set("個 件 本 枚 台 人 名 回 箱 袋 缶 束 巻 冊 部 点 社 店 校 戸 棟 室 席 食 杯 匹 頭 羽 坪 倍 歩 票 通 組 セット ロット ケース パレット 時間 分 秒 日 日間 週間 か月 ヶ月 カ月 ヵ月 年 歳 才 度 円 千円 万円 百万円 億円 % kg g mg t トン mm cm m km μm µm nm °C ℃ 度C L ℓ l mL ml dL kL cc m2 m3 m² m³ kW kWh W V mV mA Hz kHz MHz rpm MPa kPa Pa hPa N kN N・m N·m dB ppm ppb pt min h hr sec s ms".split(" "));
function splitUnit(raw) {
  const s = Z2H(String(raw).trim()), m = /^([+-]?|[▲△])([\d,.]+)\s*([^\d\s.,].*)$/.exec(s);
  if (!m) return null;
  const u = m[3].trim(), k = UNITS.has(u) ? u : u.normalize("NFKC"), v = parseNum(m[1] + m[2]);
  return UNITS.has(k) && Number.isFinite(v) ? { v, u: k } : null;
}

// 識別子（コード・番号）とみなす列名。数値の大小に意味がないので、カテゴリとして扱い、モデルには使わない
const ID_RE = [/(?<![a-z])(id|no|code)\.?$/i, /^id([_\s-]|$)/i, /^no([_\s-]*\d*)\.?$/i, /(番号|コード|ＩＤ)$/];
const ID_NAME = { test: (n) => ID_RE.some((r) => r.test(n.trim())) };
/** 先頭が 0 の整数（郵便番号・社員番号「007」など）や 16 桁以上の数字（カード番号など）は、数値にすると情報が壊れる */
const isCodeLike = (s) => { const t = Z2H(s); return /^0\d+$/.test(t) || /^\d{16,}$/.test(t); };

export { cleanCells, removedText, tidyText } from "./tidy.js";

/** 1 行目がすべて数値＝見出しではなくデータらしい（年だけが並ぶ見出し「2019, 2020, …」は除く） */
export function looksHeaderless(cells) {
  const v = (cells[0] || []).map(parseNum);
  return cells.length > 1 && v.length > 1 && v.every(Number.isFinite) && !v.every((x) => Number.isInteger(x) && x >= 1900 && x <= 2100);
}

/** 見出しのセル内改行を取り除く（英単語のあいだは空白にする） */
const headName = (s) => String(s ?? "").trim().replace(/([\x21-\x7e])\s*[\r\n]+\s*(?=[\x21-\x7e])/g, "$1 ").replace(/\s*[\r\n]+\s*/g, "");

/** 型を推定してデータ形式 {columns, rows} に変換。tidy なら単位・未測定・文字の混入を読み替え、その説明を notes に入れる */
export function toTable(cells, header = true, tidy = true) {
  if (!cells.length) throw new DataError("ファイルが空です。");
  const width = cells.reduce((a, r) => Math.max(a, r.length), 0);
  let names = header ? cells[0].map((s, i) => headName(s) || `列${i + 1}`) : Array.from({ length: width }, (_, i) => `列${i + 1}`);
  while (names.length < width) names.push(`列${names.length + 1}`);
  const seen = {};
  names = names.map((n) => ((seen[n] = (seen[n] || 0) + 1) > 1 ? `${n}_${seen[n]}` : n));
  const body = header ? cells.slice(1) : cells, notes = [];
  if (!body.length) throw new DataError("データの行がありません（見出し行だけです）。");
  // 見出しが空の先頭列に 0 か 1 からの連番があるとき（pandas や R の書き出し）は、行番号なので分析に使わない
  const rowNo = header && !String(cells[0][0] ?? "").trim() && width > 1 && body.length > 1 && [0, 1].some((s) => body.every((r, i) => (r[0] ?? "").trim() === String(i + s)));
  const read = []; // 列ごとの読み方（文字列 → 値）
  const columns = names.map((name, j) => {
    read[j] = (s) => (isNA(s) ? null : s);
    if (j === 0 && rowNo) return { name, type: "cat", values: body.map((r) => r[0].trim()), ignore: true };
    const cnt = new Map();
    for (const r of body) { const s = (r[j] ?? "").trim(); if (!isNA(s)) cnt.set(s, (cnt.get(s) || 0) + 1); }
    const uniq = [...cnt.keys()], isId = ID_NAME.test(name), isNumber = (s) => Number.isFinite(parseNum(s)) && !isCodeLike(s);
    const dateCol = (f, vals) => { read[j] = (s) => (isNA(s) ? null : f(s)); return { name, type: "cat", date: true, ignore: true, ...(vals || {}) }; };
    if (uniq.length && !isId) {
      if (DATE_NAME.test(name) && uniq.length > 1 && uniq.every((s) => packedDate(s))) return dateCol(packedDate);
      if (uniq.every(isNumber)) { read[j] = (s) => (isNA(s) ? null : parseNum(s)); return { name, type: "num" }; }
      const isDate = (s) => normDate(s) || DATE_RE.test(plainDate(s)); // 形が日付なら、2月30日のような誤記があっても日付の列とみなす（その値は欠損）
      if (uniq.every(isDate)) return dateCol(normDate);
      if (tidy) {
        const hard = uniq.filter((s) => !SOFT_NA.test(s));
        if (hard.length && hard.length < uniq.length && hard.every(isDate)) return dateCol(normDate);
        // 単位：書かれている単位が 1 種類だけのとき
        const units = new Set();
        let nNum = 0, nOdd = 0, all = 0, digits = false;
        const odd = [];
        for (const s of hard) {
          const n = cnt.get(s), sp = isNumber(s) ? null : splitUnit(s);
          all += n;
          if (sp) units.add(sp.u);
          if (sp || isNumber(s)) nNum += n; else { nOdd += n; odd.push(s); if (/[\d０-９]|^[A-Za-z]$/.test(s)) digits = true; }
        }
        // 数値の列に少しだけ混ざった文字（「故障中」など）は欠損に。数字を含む書き方（約100・10A）や英字 1 文字のコードは、値を失うので触らない
        const soft = uniq.length - hard.length;
        if (nNum >= 2 && units.size <= 1 && (!nOdd || (!digits && nNum >= 10 && nOdd <= all * 0.1))) {
          const u = [...units][0], lost = [...odd, ...uniq.filter((s) => SOFT_NA.test(s))];
          if (u) notes.push(`「${name}」の単位「${u}」を外して数値にしました。`);
          if (lost.length) notes.push(`「${name}」の数値でない値を欠損にしました（${lost.slice(0, 3).join("、")}${lost.length > 3 ? " など" : ""} ${lost.reduce((a, s) => a + cnt.get(s), 0)}件）。`);
          read[j] = (s) => { if (isNA(s)) return null; const v = isNumber(s) ? parseNum(s) : splitUnit(s)?.v; return Number.isFinite(v) ? v : null; };
          return { name, type: "num", ...(u ? { unit: u } : {}) };
        }
        if (nNum >= 5 && nNum >= all * 0.8 && !soft && units.size <= 1) notes.push(`「${name}」は「${odd[0]}」のような書き方が混ざっているため、文字として読んでいます。`);
        else if (nNum === all && units.size > 1) notes.push(`「${name}」は単位が混ざっているため（${[...units].slice(0, 3).join("、")}）、文字として読んでいます。`);
      }
    }
    // 種類が非常に多い列（名前・ID）は、日本語の順で並べると時間がかかるので単純な順にする
    const values = uniq.length > 5000 ? uniq.sort() : uniq.sort(collator.compare), col = { name, type: "cat", values };
    // 判定のような 2 値は「OK・NG」の順にそろえる。色は順番で決まるので、どのグラフでも NG が目立つ色（オレンジ）になる
    if (values.length === 2 && FOCUS_WORDS.includes(values[0]) && !FOCUS_WORDS.includes(values[1])) values.reverse();
    if (values.length > 30 && values.length > body.length * 0.6) col.ignore = true; // 名前・ID のような列はモデルに使わない
    if (isId && values.length > Math.min(30, body.length * 0.5)) col.ignore = true; // 「顧客ID」「社員番号」など
    if (values.length > 5 && values.every((s) => NOYEAR_RE.test(s))) col.ignore = true; // 年のない日付
    return col;
  });
  const rows = body.map((r) => {
    const o = {};
    for (let j = 0; j < columns.length; j++) o[columns[j].name] = read[j]((r[j] ?? "").trim());
    return o;
  });
  for (const c of columns) if (c.date) c.values = [...new Set(rows.map((r) => r[c.name]).filter((v) => v != null))].sort();
  return { columns, rows, notes };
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
