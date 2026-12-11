// store.js — 選択ストア・イベントバス
// すべてのビューは選択・ホバー・絞り込みをここに書き込み、変更通知を受けて自分を再描画する。
// ホバー（一時的な強調）と選択（確定した強調）は別の状態として持つ。
import { pal } from "./util.js";

const listeners = new Map();
export const bus = {
  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, new Set());
    listeners.get(evt).add(fn);
    return () => listeners.get(evt)?.delete(fn);
  },
  emit(evt, payload) {
    for (const fn of [...(listeners.get(evt) || [])]) {
      try { fn(payload); } catch (e) { console.error(`[bus:${evt}]`, e); }
    }
  },
};

export const store = {
  selected: new Set(), // 確定した選択（行IDの Set）
  selSource: null, // 選択したウィジェット ID
  hover: null, // ホバー中の行ID
  hoverSource: null,
  filter: null, // { ids:Set, label, source } — 表やグラフで絞り込んだ範囲
  universe: null, // { ids:Array, data } — 「N件中」の N
  mode: "new", // 新規 / 追加 / 除外
  groups: [], // { name, color, ids:Set }
  edits: {}, // 行ID → { 列名: 値 }（LK-05 セル編集）
};

/** Shift = 追加、Alt = 除外、それ以外はツールバーのモード */
export function modeFromEvent(e) {
  if (e?.shiftKey) return "add";
  if (e?.altKey) return "remove";
  return store.mode;
}

/**
 * 選択を変更する
 * @param ids 対象の行ID
 * @param opts.mode new|add|remove
 * @param opts.source 操作したウィジェット
 * @param opts.data 母集団になるデータ（「N件中」の表示用）
 */
export function select(ids, { mode = "new", source = null, data = null } = {}) {
  const s = store.selected;
  if (mode === "new") { s.clear(); for (const id of ids) s.add(id); }
  else if (mode === "add") for (const id of ids) s.add(id);
  else if (mode === "remove") for (const id of ids) s.delete(id);
  if (data) store.universe = { ids: data.rows.map((r) => r._id), data };
  store.selSource = source;
  bus.emit("selection", { source });
}
export function clearSelection(source = null) {
  if (!store.selected.size) return false;
  store.selected.clear();
  store.selSource = source;
  bus.emit("selection", { source });
  return true;
}
export function invertSelection() {
  if (!store.universe) return;
  const next = store.universe.ids.filter((id) => !store.selected.has(id));
  select(next, { mode: "new", source: "invert" });
}
export function setHover(id, source = null) {
  if (store.hover === id) return;
  store.hover = id;
  store.hoverSource = source;
  bus.emit("hover", { source });
}
export function setFilter(ids, label, source) {
  store.filter = ids ? { ids: ids instanceof Set ? ids : new Set(ids), label, source } : null;
  bus.emit("filter", { source });
}
export function clearFilter(source) {
  if (!store.filter) return false;
  if (source && store.filter.source !== source) return false;
  store.filter = null;
  bus.emit("filter", { source });
  return true;
}
export function setMode(m) { store.mode = m; bus.emit("mode", m); }

/* ---------- ビュー側の共通ヘルパー ---------- */

/** データとの共通部分があるときだけ集合を有効にする（別データの選択で全部消えないように） */
function intersects(set, rows) {
  if (!set || !set.size || !rows?.length) return false;
  for (const r of rows) if (set.has(r._id)) return true;
  return false;
}
/** このビューで表示する行（他のビューの絞り込みを反映。自分が作った絞り込みは自分には適用しない） */
export function viewRows(rows, nodeId) {
  const f = store.filter;
  if (!f || f.source === nodeId || !intersects(f.ids, rows)) return rows;
  return rows.filter((r) => f.ids.has(r._id));
}
export function isFiltered(rows, nodeId) {
  const f = store.filter;
  return !!(f && f.source !== nodeId && intersects(f.ids, rows));
}
/** このデータに関係する選択（無関係なら null） */
export function activeSelection(rows) {
  return intersects(store.selected, rows) ? store.selected : null;
}

/* ---------- グループ ---------- */
export function saveGroup(name) {
  if (!store.selected.size) return null;
  const g = { name, slot: (store.groups.length + 4) % 8, color: pal((store.groups.length + 4) % 8), ids: new Set(store.selected), data: store.universe?.data || null };
  store.groups.push(g);
  bus.emit("groups");
  return g;
}
export function removeGroup(i) { store.groups.splice(i, 1); bus.emit("groups"); }
export function groupOf(id) {
  for (const g of store.groups) if (g.ids.has(id)) return g;
  return null;
}

/* ---------- セル編集（LK-05）：元データに反映して下流を再計算 ---------- */
export function setEdit(id, col, value) {
  (store.edits[id] ||= {})[col] = value;
  bus.emit("edits", { id, col });
}

/** 散布図の軸や色分けを指定する依頼（LK-04 / 相関ヒートマップ） */
export function requestAxis(spec) { bus.emit("axis", spec); }
