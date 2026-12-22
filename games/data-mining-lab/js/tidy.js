// tidy.js — Excel の帳票にありがちな崩れ（表題・2 段見出し・結合セル・小計・注記・〃・表記ゆれ）を整える。DOM に依存しない
// 方針：確かな手がかりがあるときだけ直し、直したことは必ず記録して画面に出す（File のパネルで「元のまま読む」に戻せる）
import { parseNum, normDate, isNA } from "./csv.js";

const str = (s) => String(s ?? "").trim();
const filled = (r) => r.reduce((a, s) => a + (str(s) !== ""), 0);
const flat = (s) => String(s ?? "").replace(/[\s　]/g, "");
/** いちばん長い行のセルの数（Math.max(...行) は 10 万行を超えると落ちるので使わない） */
const widthOf = (rows) => rows.reduce((a, r) => Math.max(a, r.length), 0);
const headOf = (r) => str(r.find((s) => str(s) !== ""));
const isNumCell = (s) => { const t = str(s); return t !== "" && Number.isFinite(parseNum(t)); };
/** 単位つきも含めて、数値らしいセル（25個・1,200千円） */
const numLike = (s) => isNumCell(s) || /^[+-]?[\d,.]+\s*[^\d\s]{1,3}$/.test(str(s));
const isDateCell = (s) => { const t = str(s); return t !== "" && normDate(t) != null; };

const TOTAL_RE = /^(合計|総計|総合計|小計|累計|total|grandtotal|subtotal)$/i; // どの列にあっても合計行のしるし（空欄を伴うとき）
const TOTAL_HEAD_RE = /^(合計|総計|総合計|小計|累計|計|平均|total|grandtotal|subtotal|sum|average)$/i; // 行の先頭にあるとき
const NOTE_COL = /備考|メモ|注記|注意|コメント|特記|摘要|理由|remark|note|comment/i;
const DITTO = /^(〃|″|々|仝|同上|〃〃)$/;
const UNIT_CELL = /^[(（[［].{1,8}[)）\]］]$/;

/** 見出しの行に数値が並んでいても、1, 2, 3, … や年・月日のような「見出しとしての数字」なら見出しとみなす */
function headerLike(r) {
  const t = r.map(str).filter(Boolean);
  if (!t.length || Number.isFinite(parseNum(t[0]))) return false;
  const nums = t.filter((s) => Number.isFinite(parseNum(s))).map(parseNum);
  const run = nums.length >= 3 && nums.every((v, i) => Number.isInteger(v) && (!i || v === nums[i - 1] + 1));
  const dates = t.filter((s) => normDate(s) != null).length;
  return (!nums.length || run) && (!dates || dates >= 3 && normDate(t[0]) == null);
}

/** セルの配列を整える。何をしたかも返す（何もしなかったときは元の配列をそのまま返す） */
export function cleanCells(cells, header = true) {
  const did = { top: [], totals: [], blank: 0, notes: [], second: 0, repeat: 0, cols: 0, tier: 0, fill: [], ditto: 0, spell: [] };
  let rows = cells;
  /* 1. 表題（見出しより上の行） */
  if (header && cells.length > 2) {
    const counts = cells.slice(0, 200).map(filled).filter((n) => n).sort((a, b) => a - b);
    const usual = counts[Math.floor(counts.length / 2)] || 0; // ふつうの行で埋まっているセルの数
    const need = Math.max(2, usual / 2);
    let h = cells.findIndex((r) => filled(r) >= need);
    // 多段の見出しの上の段（埋まっているセルが少ない）：左端に見出しがあり、その下が空欄
    const c0 = h >= 0 ? cells[h].findIndex((s, j) => !str(s) && cells.slice(Math.max(0, h - 2), h).some((r) => str(r[j]))) : -1;
    if (h > 0 && c0 >= 0 && headerLike(cells[h])) while (h > 0 && filled(cells[h - 1]) >= 2 && headerLike(cells[h - 1]) && (str(cells[h - 1][c0]) || filled(cells[h - 1]) > 2)) h--;
    // 左上だけが空欄の見出し（行番号つきの表・クロス集計）は、表題ではなく見出し
    const corner = cells[0].length > 1 && !str(cells[0][0]) && filled(cells[0]) === cells[0].length - 1;
    if (!corner && h > 0 && h <= 10 && usual >= 2 && headerLike(cells[h])) { did.top = cells.slice(0, h).map((r) => r.map(str).filter(Boolean).join(" ")); rows = cells.slice(h); }
  }
  /* 2. 何も入っていない列（見出しも空） */
  const w0 = widthOf(rows), used = new Uint8Array(w0);
  let left = w0;
  for (const r of rows) { if (!left) break; for (let j = 0; j < r.length; j++) if (!used[j] && str(r[j]) !== "") { used[j] = 1; left--; } }
  if (left && left < w0) { did.cols = left; rows = rows.map((r) => { const o = []; for (let j = 0; j < w0; j++) if (used[j]) o.push(r[j] ?? ""); return o; }); }
  const width = widthOf(rows);

  let head = header ? rows.slice(0, 1) : [], data = header ? rows.slice(1) : rows, rawHeads = head;
  /* 3. 2〜3 段の見出し、見出しの下の単位の行 */
  if (header && data.length > 2 && width > 1) { const t = mergeHeader(rows, width); if (t) { did.tier = t.depth; rawHeads = rows.slice(0, t.depth); head = [t.names]; data = rows.slice(t.depth); } }

  /* 4. ページごとにくり返される見出し・空行・途中から始まる別の表・末尾の注記 */
  const keys = new Set(rawHeads.map((r) => r.map(flat).join("\t")).filter((k) => k.replace(/\t/g, "") && rawHeads.length));
  if (header && width > 1) {
    const body = data.filter((r) => { const k = r.length === width ? r.map(flat).join("\t") : [...r.map(flat), ...new Array(width - r.length).fill("")].join("\t"); return !(keys.has(k) && filled(r) > 1); });
    did.repeat = data.length - body.length;
    if (did.repeat) data = body;
    const cut = secondTable(data, width);
    if (cut >= 0) { did.second = data.length - cut; data = data.slice(0, cut); }
  }
  if (width > 1) { const n = data.length; data = data.filter((r) => filled(r)); did.blank = n - data.length; }
  if (width > 2) {
    let e = data.length;
    while (e > 2 && filled(data[e - 1]) === 1 && !isNumCell(headOf(data[e - 1])) && filled(data[0]) > 2) e--;
    if (e < data.length) { did.notes = data.slice(e).map(headOf); data = data.slice(0, e); }
  }

  /* 5. 合計・小計の行 */
  const seen = new Map(); // 行の先頭の語が何回出てくるか（くり返し出てくる語は、合計ではなく分類の名前とみなす）
  for (const r of data) { const k = headOf(r); seen.set(k, (seen.get(k) || 0) + 1); }
  let labelSet = null;
  const labels = () => (labelSet ||= new Set(data.flatMap((r) => r.slice(0, 3).map(flat))));
  const isTotal = (r) => {
    if (!r.some(numLike)) return false;
    const k = headOf(r), once = seen.get(k) === 1, gap = filled(r) < width;
    if (TOTAL_HEAD_RE.test(flat(k)) && once) return true; // 「合計 | 6 | 9」
    if (once && /[\s　](小計|合計|集計|計)$/.test(k)) return true; // 「A 小計」「A 集計」
    if (once && gap && /(小計|合計|総計|(月|日|週|期|年|年度|課|部|係|班|組|工場|店|社)計)$/.test(k)) return true; // 「A小計 | （空） | 9」「4月計」
    if (once && gap && k.length > 1 && k.endsWith("計") && labels().has(flat(k.slice(0, -1)))) return true; // 「ラインA計」：ラインA が表にあるときだけ（温度計・設計などと区別）
    return gap && r.some((s) => TOTAL_RE.test(flat(s))); // 「A | 小計 | （空） | 9」
  };
  const totals = [], body = [];
  for (const r of data) (isTotal(r) ? totals : body).push(r);
  // 多すぎるときは「合計」という名前の分類とみなして残す
  if (totals.length && totals.length <= Math.max(1, data.length * 0.5) && body.length > 0) { did.totals = totals.map((r) => str(r.find((s) => /計|total|平均|sum|average/i.test(flat(s))) ?? headOf(r))); data = body; }

  /* 6. 結合セルの続き（空欄）・〃・表記ゆれ */
  const own = new Set(); // 書き換えるときだけ行を複製する（渡された配列は変えない）
  const put = (i, j, v) => { if (!own.has(i)) { own.add(i); data[i] = [...data[i]]; while (data[i].length < width) data[i].push(""); } data[i][j] = v; };
  data = [...data];
  if (header) for (const j of mergedColumns(head[0], data, width)) {
    let last = "";
    for (let i = 0; i < data.length; i++) { const v = str(data[i][j]); if (v) last = v; else put(i, j, last); }
    did.fill.push(str(head[0][j]) || `列${j + 1}`);
  }
  for (let j = 0; j < width; j++) {
    for (let i = 1; i < data.length; i++) if (DITTO.test(str(data[i][j])) && str(data[i - 1][j]) && !DITTO.test(str(data[i - 1][j]))) { put(i, j, data[i - 1][j]); did.ditto++; }
    const m = spelling(data, j);
    if (m) {
      for (let i = 0; i < data.length; i++) { const v = str(data[i][j]); if (m.has(v)) put(i, j, m.get(v)); }
      const [a, b] = [...m][0];
      did.spell.push(`${header ? flat(head[0][j]) || `列${j + 1}` : `列${j + 1}`}：${a}→${b}${m.size > 1 ? ` など ${m.size}通り` : ""}`);
    }
  }
  if (!did.top.length && !did.totals.length && !did.blank && !did.notes.length && !did.second && !did.repeat && !did.cols && !did.tier && !did.fill.length && !did.ditto && !did.spell.length) return { rows: cells, removed: null };
  return { rows: [...head, ...data], removed: did };
}

/** 数値がほとんどの列（見出しの段数を見分ける手がかり） */
function numericCols(rows, width) {
  const out = [];
  for (let j = 0; j < width; j++) { let n = 0, m = 0; for (const r of rows) { const s = str(r[j]); if (!s || isNA(s)) continue; m++; if (numLike(s)) n++; } if (m >= 2 && n >= m * 0.8 || (m === 1 && n === 1 && rows.length < 3)) out.push(j); }
  return out;
}

/** 2〜3 段の見出しを 1 行の列名に。手がかり：数値の列なのに、2 行目も文字が入っている */
function mergeHeader(rows, width) {
  const cell = (i, j) => str(rows[i]?.[j]), nums = numericCols(rows.slice(3, 60), width);
  if (!nums.length) return null;
  const textRow = (i) => filled(rows[i] || []) > 0 && nums.every((j) => !cell(i, j) || (!isNumCell(cell(i, j)) && !isNA(cell(i, j)))) && !rows[i].some((s, j) => isDateCell(s) && isDateCell(rows[i + 1]?.[j]));
  if (!textRow(1)) return null;
  // 単位だけの行：「（個）」「(mm)」。ほかの列は空欄
  const units = rows[1].map(str).filter(Boolean);
  if (units.length && units.every((s) => UNIT_CELL.test(s)) && nums.some((j) => cell(1, j))) return { depth: 2, names: Array.from({ length: width }, (_, j) => cell(0, j) + cell(1, j)) };
  const depth = rows.length > 4 && textRow(2) && nums.filter((j) => cell(2, j)).length >= Math.max(1, nums.length / 2) ? 3 : 2;
  const last = depth - 1;
  // 上の段に、横に結合された空欄（下の段には文字がある）か、同じ見出しのくり返しがあること。数値の列はどれかの段に名前があること
  const top = Array.from({ length: width }, (_, j) => cell(0, j)), under = (j) => { for (let i = 1; i <= last; i++) if (cell(i, j)) return true; return false; };
  const gap = top.some((s, j) => !s && j > 0 && under(j)), dup = new Set(top.filter(Boolean)).size < top.filter(Boolean).length;
  if (!(gap || dup) || nums.filter(under).length < Math.min(2, nums.length) || top.some((s, j) => !s && !under(j))) return null;
  const parent = new Array(depth).fill("");
  const names = Array.from({ length: width }, (_, j) => {
    const parts = [];
    for (let i = 0; i < depth; i++) {
      const v = cell(i, j);
      // 空欄は左の見出しの続き。ただし、下の段に何もない見出し（縦に結合された見出し）は右へ続かない
      const below = () => { for (let k = i + 1; k < depth; k++) if (cell(k, j)) return true; return false; };
      if (v) { parent[i] = below() ? v : ""; parts.push(v); for (let k = i + 1; k < depth; k++) parent[k] = ""; } else if (parent[i] && below()) parts.push(parent[i]);
    }
    return [...new Set(parts)].join("_");
  });
  return { depth, names };
}

/** 空行のあとに、数値の列へ文字だけが並ぶ行（別の見出し）があれば、その位置 */
function secondTable(data, width) {
  const nums = numericCols(data.slice(0, 60), width);
  if (nums.length < 1) return -1;
  for (let i = 1; i < data.length - 1; i++) {
    if (filled(data[i - 1])) continue;
    let k = i;
    while (k < data.length && k < i + 4 && filled(data[k]) < 2) k++;
    const r = data[k];
    if (!r || k + 1 >= data.length || filled(r) < 2 || r.some(isNumCell) || !nums.some((j) => str(r[j])) || !data[k + 1].some(isNumCell)) continue;
    return i;
  }
  return -1;
}

/** 縦に結合されたセルの列（左端から続く、見出しの列だけ） */
function mergedColumns(head, data, width) {
  const out = [], n = data.length;
  if (n < 3 || width < 2) return out;
  const block = new Array(n).fill(0); // 左の結合セルのまとまり
  for (let j = 0; j < width - 1; j++) {
    const v = data.map((r) => str(r[j]));
    if (!out.length && v.every((s, i) => s === String(i + 1))) continue; // 「No.」の連番は飛ばす
    if (NOTE_COL.test(str(head[j]))) break;
    const vals = v.filter(Boolean), blanks = n - vals.length;
    if (!v[0] || blanks < n * 0.3 || vals.filter((s) => isNumCell(s) || isNA(s)).length > vals.length * 0.2) break;
    if (vals.length === 1 && (n < 4 || /^[○◯●×✕✓✔レ☆★△■□*＊]$/.test(vals[0]))) break;
    // 結合セルなら、同じ値が続くことも、同じまとまりの中でくり返すこともない（本当の欠損や、まばらなチェックの列と区別する）
    let ok = true, b = -1, seen = new Set();
    for (let i = 0; i < n && ok; i++) {
      if (block[i] !== b) { b = block[i]; seen = new Set(); if (!v[i]) ok = false; }
      if (!v[i]) continue;
      if (seen.has(v[i])) ok = false;
      seen.add(v[i]);
    }
    if (!ok) break;
    // 右側の列がほとんど埋まっていること（空欄だらけの表ではない）
    let c = 0, full = 0;
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 200))) { c++; if (str(data[i][width - 1]) || filled(data[i]) >= (width - j) * 0.5) full++; }
    if (full < c * 0.8) break;
    out.push(j);
    let id = 0;
    for (let i = 0; i < n; i++) { if (v[i]) id++; block[i] = id; }
  }
  return out;
}

/** 全角・半角・空白だけが違う書き方を、標準の書き方（なければ、いちばん多い書き方）にそろえる対応表。違いがなければ null */
const spellKey = (s) => { const t = s.normalize("NFKC").replace(/\s+/g, " ").trim(); return /[^\x00-\x7f]/.test(t) ? t.replace(/ /g, "") : t; };
function spelling(data, j) {
  const cnt = new Map();
  let odd = false;
  for (const r of data) {
    const s = str(r[j]);
    if (!s) continue;
    if (!odd && /[^\x00-\x7f]|\s/.test(s)) odd = true;
    cnt.set(s, (cnt.get(s) || 0) + 1);
    if (cnt.size > 3000) return null; // 文章や ID の列は調べない
  }
  if (!odd || cnt.size < 2) return null;
  const by = new Map(), map = new Map();
  for (const [s, n] of cnt) { if (isNumCell(s) || isDateCell(s)) continue; const k = spellKey(s); (by.get(k) || by.set(k, []).get(k)).push([s, n]); }
  for (const [k, g] of by) if (g.length > 1) { g.sort((a, b) => (b[0] === k) - (a[0] === k) || b[1] - a[1]); for (const [s] of g.slice(1)) map.set(s, g[0][0]); }
  return map.size ? map : null;
}

/** 除いた行の説明（〜を除いて、に続く形） */
export function removedText(m) {
  if (!m) return "";
  const cut = (s) => (s.length > 20 ? s.slice(0, 20) + "…" : s), top = m.top.filter(Boolean), one = (a) => `（${cut(a[0])}${a.length > 1 ? " など" : ""}）`;
  return [m.top.length && `見出しより上の ${m.top.length}行${top.length ? `（${cut(top[0])}）` : ""}`, m.totals.length && `合計の行 ${m.totals.length}行${one(m.totals)}`,
    m.repeat && `くり返しの見出し ${m.repeat}行`, m.second && `下にある別の表 ${m.second}行`, m.notes?.length && `末尾の注記 ${m.notes.length}行${one(m.notes)}`,
    m.blank && `空の行 ${m.blank}行`, m.cols && `空の列 ${m.cols}列`].filter(Boolean).join("、");
}
/** 整えた内容の説明（1 件 1 文）。notes は toTable が値を読み替えたときの説明 */
export function tidyText(m, notes = []) {
  const cut = removedText(m);
  return [cut && `${cut}を除きました。`, m?.tier && `${m.tier}段の見出しを 1行にまとめました。`, m?.fill?.length && `結合セルの続きとみて、空欄を上の値で埋めました（${m.fill.join("・")}）。`,
    m?.ditto && `「〃」「同上」${m.ditto}件を上の値に置き換えました。`, m?.spell?.length && `全角・半角・空白だけが違う書き方をそろえました（${m.spell.slice(0, 3).join("、")}）。`, ...notes].filter(Boolean);
}
