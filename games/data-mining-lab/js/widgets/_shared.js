// widgets/_shared.js — ウィジェット共通の小道具
// データ形式: { name, columns:[{ name, type:"num"|"cat", values? }], rows:[{ _id, ...列 }], target, raw }
import { store } from "../store.js";
import { h, esc } from "../util.js";

/** 元データの行IDの基準（ウィジェットごとに重ならない一意な行ID） */
export const idBase = (node) => node.num * 1e7;

/** 元データを作る（LK-05 のセル編集を反映） */
export function sourceData(node, name, columns, rawRows, target) {
  const base = idBase(node), edits = store.edits;
  const rows = rawRows.map((r, i) => {
    const id = base + i, e = edits[id];
    return e ? { ...r, ...e, _id: id } : { ...r, _id: id };
  });
  return { name, columns, rows, target: target || null, raw: true, source: node.id };
}

export function subset(data, ids) {
  if (!data || !ids) return null;
  const rows = data.rows.filter((r) => ids.has(r._id));
  return rows.length ? { ...data, rows, isSelection: true } : null;
}
/** 自分のビューで選んだ行を Selection 出力にする */
export const selectionOut = (node, data) => subset(data, node.state.sel);

export const numCols = (d) => (d ? d.columns.filter((c) => c.type === "num").map((c) => c.name) : []);
export const catCols = (d) => (d ? d.columns.filter((c) => c.type === "cat").map((c) => c.name) : []);
export const colOpts = (names, none) => [...(none ? [{ value: "", label: none }] : []), ...names.map((n) => ({ value: n, label: n }))];

export function emptyView(view, msg = "左の入力にデータをつなぐと、ここに結果が出ます。") {
  view.innerHTML = `<div class="pn-empty"><span aria-hidden="true">🔌</span><p>${esc(msg)}</p></div>`;
}
export function dataBadge(d) {
  if (!d) return "";
  return `${d.rows.length.toLocaleString()}行 × ${d.columns.length}列`;
}

/** 選択や連動の操作ヒント */
export const SELECT_HINT = "クリック：選択　Shift：追加　Alt：除外　Esc：解除";

/** ある列の値を軸として使える候補（数値列を優先） */
export function pickDefault(names, prefer = [], skip = []) {
  for (const p of prefer) if (names.includes(p)) return p;
  return names.find((n) => !skip.includes(n)) || names[0] || "";
}

export const div = (cls, html = "") => h("div", { class: cls, html });
