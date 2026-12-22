// engine.js — ワークフローの実行・再計算・取り消し
// WF-05 上流が変わったら下流を自動で再計算 / WF-08 状態表示 / WF-09・10 保存 / WF-11 取り消し・やり直し
import { getDef, canConnect } from "./registry.js";
import { bus, store, clearSelection, clearFilter } from "./store.js";
import { runCV, runTask } from "./ml/remote.js";
import { textSig } from "./util.js";

const nodes = new Map();
let links = [];
let nextNum = 1, linkNum = 1;
const dirty = new Set();
let runToken = 0, scheduled = false;

const STATUS_JA = { idle: "未実行", running: "実行中", done: "完了", error: "エラー" };

function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
function cloneParams(p) {
  const o = {};
  for (const [k, v] of Object.entries(p || {})) o[k] = k.startsWith("$") ? v : clone(v); // $付きは大きな値（CSV本文）なので参照で持つ
  return o;
}
const paramKey = (p) => JSON.stringify(p, (k, v) => (k.startsWith("$") ? (v ? `#${textSig(String(v))}` : v) : v));

/* ---------- ノード・接続 ---------- */
function addNode(type, x, y, params = {}, { id, silent } = {}) {
  const def = getDef(type);
  if (!def) throw new Error("unknown widget " + type);
  if (id) nextNum = Math.max(nextNum, +id.slice(1) + 1);
  else id = "n" + nextNum++;
  const node = { id, num: +id.slice(1), type, def, x, y, params: { ...cloneParams(def.params), ...cloneParams(params) }, state: {}, status: "idle", message: "", outputs: {}, inputs: {} };
  nodes.set(id, node);
  bus.emit("node:add", node);
  invalidate(id);
  if (!silent) commit();
  return node;
}
function removeNode(id, { silent } = {}) {
  const node = nodes.get(id);
  if (!node) return;
  const down = links.filter((l) => l.from === id).map((l) => l.to);
  for (const l of links.filter((l) => l.from === id || l.to === id)) removeLink(l.id, { silent: true });
  nodes.delete(id);
  dirty.delete(id);
  node.def.dispose?.(node);
  bus.emit("node:remove", node);
  down.forEach((d) => invalidate(d));
  if (!silent) commit();
}

function reaches(from, target) {
  const seen = new Set(), stack = [from];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === target) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const l of links) if (l.from === cur) stack.push(l.to);
  }
  return false;
}

/** 接続できるか確認する（WF-04） */
function checkLink(from, fromPort, to, toPort) {
  const a = nodes.get(from), b = nodes.get(to);
  if (!a || !b) return { ok: false, reason: "ウィジェットが見つかりません。" };
  if (from === to) return { ok: false, reason: "同じウィジェットの出力と入力はつなげません。" };
  const op = a.def.outputs.find((p) => p.name === fromPort), ip = b.def.inputs.find((p) => p.name === toPort);
  if (!op || !ip) return { ok: false, reason: "ポートが見つかりません。" };
  const c = canConnect(op.type, ip.type);
  if (!c.ok) return c;
  if (links.some((l) => l.from === from && l.fromPort === fromPort && l.to === to && l.toPort === toPort)) return { ok: false, reason: "すでにつながっています。" };
  if (reaches(to, from)) return { ok: false, reason: "ループになる接続はできません（データが同じ場所をぐるぐる回ってしまいます）。" };
  return { ok: true, ip };
}

function addLink(from, fromPort, to, toPort, { silent } = {}) {
  const c = checkLink(from, fromPort, to, toPort);
  if (!c.ok) return c;
  let replaced = false;
  if (!c.ip.multi) {
    for (const l of links.filter((l) => l.to === to && l.toPort === toPort)) { removeLink(l.id, { silent: true }); replaced = true; }
  }
  const link = { id: "l" + linkNum++, from, fromPort, to, toPort };
  links.push(link);
  bus.emit("link:add", link);
  invalidate(to);
  if (!silent) commit();
  return { ok: true, link, replaced };
}
function removeLink(id, { silent } = {}) {
  const l = links.find((x) => x.id === id);
  if (!l) return;
  links = links.filter((x) => x.id !== id);
  bus.emit("link:remove", l);
  invalidate(l.to);
  if (!silent) commit();
}

function moveNode(id, x, y) {
  const n = nodes.get(id);
  if (!n) return;
  n.x = x; n.y = y;
  bus.emit("node:move", n);
}

/** パラメータの変更。スライダーなどは commit:"debounce" で履歴をまとめる */
function setParams(id, patch, { commit: c = true } = {}) {
  const n = nodes.get(id);
  if (!n) return;
  Object.assign(n.params, patch);
  bus.emit("node:params", n);
  invalidate(id);
  if (c === "debounce") commitSoon(); else if (c) commit();
}

/* ---------- 再計算 ---------- */
function invalidate(id) {
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop();
    if (dirty.has(cur) && cur !== id) continue;
    dirty.add(cur);
    for (const l of links) if (l.from === cur) stack.push(l.to);
  }
  schedule();
}
function schedule() {
  if (scheduled) return;
  scheduled = true;
  // 1フレームにまとめて計算（スライダー連打の積み残しを防ぐ）
  requestAnimationFrame(() => { scheduled = false; runDirty(); });
}
function topo() {
  const indeg = new Map([...nodes.keys()].map((k) => [k, 0]));
  for (const l of links) indeg.set(l.to, (indeg.get(l.to) || 0) + 1);
  const q = [...indeg].filter(([, d]) => d === 0).map(([k]) => k), out = [];
  while (q.length) {
    const k = q.shift();
    out.push(nodes.get(k));
    for (const l of links) if (l.from === k) { indeg.set(l.to, indeg.get(l.to) - 1); if (indeg.get(l.to) === 0) q.push(l.to); }
  }
  return out;
}

function gatherInputs(node) {
  const inputs = {};
  let missing = null;
  for (const ip of node.def.inputs) {
    const ls = links.filter((l) => l.to === node.id && l.toPort === ip.name);
    const vals = [];
    let why = null;
    for (const l of ls) {
      const up = nodes.get(l.from), v = up?.outputs?.[l.fromPort];
      if (v != null) vals.push({ value: v, from: up.id, title: up.def.name + (up.params.label ? `（${up.params.label}）` : ""), node: up });
      else if (up.status === "error") why = `上流の「${up.def.name}」でエラーが起きています。`;
      else if (up.def.outputs.find((p) => p.name === l.fromPort)?.type === "Selection") why = `上流の「${up.def.name}」でまだデータが選ばれていません（グラフや表で選ぶと流れてきます）。`;
      else why ||= `上流の「${up.def.name}」の出力を待っています。`;
    }
    inputs[ip.name] = ip.multi ? vals : vals[0]?.value ?? null;
    if (!ip.optional && !vals.length && !missing) missing = why || `「${ip.name}」の入力をつないでください（${ip.type}）。`;
  }
  return { inputs, missing };
}

function setStatus(node, status, message = "") {
  if (node.status === status && node.message === message) return;
  node.status = status;
  node.message = message;
  bus.emit("node:status", node);
}

function friendly(e) {
  if (e?.name === "MLError" || e?.name === "UserError") return e.message;
  console.error(e);
  return `予期しないエラーが起きました：${e?.message || e}`;
}

const ctx = { runCV, runTask, store, get engine() { return engine; } };

async function runDirty() {
  const token = ++runToken;
  for (const node of topo()) {
    if (token !== runToken) return;
    if (!dirty.has(node.id)) continue;
    const { inputs, missing } = gatherInputs(node);
    node.inputs = inputs;
    if (missing) {
      node.outputs = {};
      dirty.delete(node.id);
      setStatus(node, "idle", missing);
      bus.emit("node:output", node);
      continue;
    }
    setStatus(node, "running");
    try {
      let out = node.def.run(inputs, node.params, node, ctx);
      if (out && typeof out.then === "function") {
        out = await out;
        if (token !== runToken) return;
      }
      node.outputs = out || {};
      dirty.delete(node.id);
      setStatus(node, "done", node.state.note || "");
      bus.emit("node:output", node);
      bus.emit("flow", node);
    } catch (e) {
      if (e?.superseded) return;
      if (token !== runToken) return;
      node.outputs = {};
      dirty.delete(node.id);
      setStatus(node, "error", friendly(e));
      bus.emit("node:output", node);
    }
  }
  bus.emit("engine:idle");
}

/**
 * 元データの中身が入れ替わったとき（貼り直し・読み直し・取り消し）に、前のデータの「行」に付いていた情報を引き継がないようにする。
 * 行 ID は「何行目か」で決まるため、そのままだと先月の手直しや選択が、翌月の同じ行に付いてしまう。
 * セルの編集値は元のデータの印（sig）ごとに取っておき、取り消しで戻したときは編集値も戻す。
 */
function sourceChanged(node, sig) {
  const prev = node.state.dataSig;
  node.state.dataSig = sig;
  if (prev === undefined || prev === sig) return false;
  const lo = node.num * 1e7, hi = lo + 1e7, mine = (id) => +id >= lo && +id < hi, old = {};
  for (const id of Object.keys(store.edits)) if (mine(id)) { old[id] = store.edits[id]; delete store.edits[id]; }
  const stash = (node.state.editStash ||= {});
  stash[prev] = old;
  Object.assign(store.edits, stash[sig] || {});
  const below = [node.id], seen = new Set();
  while (below.length) {
    const id = below.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    nodes.get(id).state.sel = null;
    for (const l of links) if (l.from === id) below.push(l.to);
  }
  if ([...store.selected].some(mine)) clearSelection();
  if (store.filter && [...store.filter.ids].some(mine)) clearFilter();
  const keep = store.groups.filter((g) => ![...g.ids].some(mine));
  if (keep.length !== store.groups.length) { store.groups.splice(0, store.groups.length, ...keep); bus.emit("groups"); }
  bus.emit("changed"); // 編集値の入れ替えも自動保存に反映する
  return true;
}

/* ---------- 保存・取り消し ---------- */
function snapshot() {
  return {
    widgets: [...nodes.values()].map((n) => ({ id: n.id, type: n.type, x: Math.round(n.x), y: Math.round(n.y), params: cloneParams(n.params) })),
    links: links.map(({ from, fromPort, to, toPort }) => ({ from, fromPort, to, toPort })),
  };
}
const hist = { stack: [], index: -1, lastKey: "" };
let commitTimer = 0;
function commit() {
  clearTimeout(commitTimer);
  const s = snapshot();
  const key = JSON.stringify({ w: s.widgets.map((w) => [w.id, w.type, w.x, w.y, paramKey(w.params)]), l: s.links });
  if (key === hist.lastKey) return;
  hist.lastKey = key;
  hist.stack.splice(hist.index + 1);
  hist.stack.push(s);
  if (hist.stack.length > 120) hist.stack.shift();
  hist.index = hist.stack.length - 1;
  bus.emit("history");
  bus.emit("changed");
}
function commitSoon() { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 400); }

/** 状態を差分で反映（開いているパネルや計算結果をできるだけ保つ） */
function applyState(state) {
  const want = new Map((state.widgets || []).map((w) => [w.id, w]));
  for (const id of [...nodes.keys()]) if (!want.has(id) || want.get(id).type !== nodes.get(id).type) removeNode(id, { silent: true });
  for (const w of want.values()) {
    const n = nodes.get(w.id);
    if (!n) { if (getDef(w.type)) addNode(w.type, w.x, w.y, w.params, { id: w.id, silent: true }); continue; }
    if (n.x !== w.x || n.y !== w.y) moveNode(n.id, w.x, w.y);
    if (paramKey(n.params) !== paramKey({ ...n.def.params, ...w.params })) {
      n.params = { ...cloneParams(n.def.params), ...cloneParams(w.params) };
      bus.emit("node:params", n);
      bus.emit("node:reset", n);
      invalidate(n.id);
    }
  }
  const sig = (l) => `${l.from}|${l.fromPort}|${l.to}|${l.toPort}`;
  const wantL = new Set((state.links || []).map(sig));
  for (const l of [...links]) if (!wantL.has(sig(l))) removeLink(l.id, { silent: true });
  const have = new Set(links.map(sig));
  for (const l of state.links || []) if (!have.has(sig(l))) addLink(l.from, l.fromPort, l.to, l.toPort, { silent: true });
}

function undo() {
  if (hist.index <= 0) return false;
  hist.index--;
  restore();
  return true;
}
function redo() {
  if (hist.index >= hist.stack.length - 1) return false;
  hist.index++;
  restore();
  return true;
}
function restore() {
  const s = hist.stack[hist.index];
  applyState(s);
  hist.lastKey = JSON.stringify({ w: s.widgets.map((w) => [w.id, w.type, w.x, w.y, paramKey(w.params)]), l: s.links });
  bus.emit("history");
  bus.emit("changed");
}

function serialize() {
  return { app: "data-mining-lab", version: 1, ...snapshot(), edits: store.edits };
}
function load(state, { resetHistory = false } = {}) {
  store.edits = state.edits && typeof state.edits === "object" ? state.edits : {};
  clearSelection(); clearFilter();
  engine.loading = true; // 読み込み中の追加は「自分で置いた」扱いにしない
  try { applyState(state); } finally { engine.loading = false; }
  for (const n of nodes.values()) if (n.def.source) { delete n.state.dataSig; delete n.state.editStash; invalidate(n.id); } // 読み込んだ編集値は、いま読み込んだデータのもの
  if (resetHistory) { hist.stack = []; hist.index = -1; hist.lastKey = ""; }
  commit();
}
/** 完成済みのワークフロー（サンプル・共有リンク）を開いた直後は「自分で達成」扱いにしない。何か操作したら解除 */
function markPristine() {
  engine.pristine = true;
  const off = bus.on("history", () => { engine.pristine = false; off(); });
}
function clear() {
  for (const id of [...nodes.keys()]) removeNode(id, { silent: true });
  store.edits = {};
  commit();
}

// LK-05 セル編集 → 元データから下流まで再計算
bus.on("edits", () => { for (const n of nodes.values()) if (n.def.source) invalidate(n.id); bus.emit("changed"); });

export const engine = {
  nodes, get links() { return links; }, STATUS_JA, loading: false, pristine: false,
  addNode, removeNode, addLink, removeLink, checkLink, moveNode, setParams, invalidate,
  sourceChanged, commit, commitSoon, undo, redo, serialize, load, clear, snapshot, markPristine,
  canUndo: () => hist.index > 0, canRedo: () => hist.index < hist.stack.length - 1,
  get: (id) => nodes.get(id),
  byType: (type) => [...nodes.values()].filter((n) => n.type === type),
  upstreamOf: (id, port) => links.filter((l) => l.to === id && (!port || l.toPort === port)).map((l) => ({ node: nodes.get(l.from), port: l.fromPort })),
  downstreamOf: (id) => links.filter((l) => l.from === id).map((l) => nodes.get(l.to)),
};
