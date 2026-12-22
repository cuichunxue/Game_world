// panel.js — WF-12 ウィジェットのパネル（ダブルクリックで開く浮動ウィンドウ。複数並べて連動を見られる）
import { engine } from "./engine.js";
import { bus, store, select, clearSelection, modeFromEvent, setFilter, clearFilter } from "./store.js";
import { h, esc } from "./util.js";
import { helpBtn } from "./glossary.js";
import { CATEGORIES, getDef } from "./registry.js";
import { suggestionsFor } from "./assist.js";
import { saveImage } from "./export.js";

const panels = new Map(); // nodeId → { win, inst, body }
let layer = null, zTop = 10, cascade = 0;

export function initPanels(el) {
  layer = el;
  bus.on("node:output", (n) => { const p = panels.get(n.id); if (p) { safe(() => p.inst?.update?.()); renderNext(p, n); syncExports(p); } });
  bus.on("node:status", (n) => { const p = panels.get(n.id); if (p) status(p, n); });
  bus.on("node:reset", (n) => { if (panels.has(n.id)) rebuild(n); });
  bus.on("node:remove", (n) => closePanel(n.id));
  const refresh = () => { for (const [id, p] of panels) renderNext(p, engine.get(id)); };
  bus.on("link:add", refresh);
  bus.on("link:remove", refresh);
}

/** 書き出しボタン：CSV はパネルが exportCSV を持つとき、画像はグラフが表示されているとき */
const chartOf = (p) => p.inst?.chartEl?.() || [...p.body.querySelectorAll(".pn-chart")].find((el) => el.offsetWidth && el.querySelector("svg, canvas"));
function syncExports(p) {
  const out = p.inst?.canExport ? p.inst.canExport() : !!p.inst?.exportCSV;
  p.win.querySelector(".pn-csv").hidden = !out;
  requestAnimationFrame(() => { p.win.querySelector(".pn-img").hidden = !chartOf(p); });
}

/** 次のおすすめ（つないで開く）— 初心者の「次に何をつなぐ？」を解消 */
function renderNext(p, node) {
  const bar = p.win.querySelector(".pn-next");
  if (!bar || !node) return;
  const list = suggestionsFor(node);
  bar.hidden = !list.length;
  bar.innerHTML = "";
  if (!list.length) return;
  bar.append(h("span", { class: "nx-label" }, "次はこれ →"), ...list.map((s) => {
    const d = getDef(s.type);
    const b = h("button", { type: "button", class: "nx-btn" + (s.existing ? " on" : ""), title: s.existing ? `つながっている ${d.name} を開く` : `${d.name} を追加して自動でつなぎ、開きます` },
      h("span", { "aria-hidden": "true" }, d.icon), h("b", {}, s.why), h("small", {}, s.existing ? "開く" : d.name));
    b.addEventListener("click", () => bus.emit("suggest", { node, type: s.type, toPort: s.toPort }));
    return b;
  }));
}
const safe = (fn) => { try { fn(); } catch (e) { console.error(e); } };

function status(p, n) {
  p.win.querySelector(".pn-status").className = `pn-status s-${n.status}`;
  p.win.querySelector(".pn-status").textContent = engine.STATUS_JA[n.status];
  const msg = p.win.querySelector(".pn-msg");
  msg.hidden = !n.message || n.status === "done";
  msg.className = `pn-msg m-${n.status}`;
  msg.textContent = (n.status === "error" ? "⚠ " : "ℹ ") + (n.message || "");
}

/** パネルに渡す API */
function makeApi(node, body) {
  const offs = [];
  return {
    node, engine, store, body,
    get params() { return node.params; },
    get inputs() { return node.inputs || {}; },
    get outputs() { return node.outputs || {}; },
    set(patch, commit = true) { engine.setParams(node.id, patch, { commit }); },
    on(evt, fn) { offs.push(bus.on(evt, fn)); },
    /** ビューでの選択 → 選択ストア＋このウィジェットの Selection 出力 */
    selectRows(ids, e, data) {
      if (!ids || (!ids.length && modeFromEvent(e) === "new")) { clearSelection(node.id); node.state.sel = null; }
      else {
        select(ids, { mode: modeFromEvent(e), source: node.id, data });
        node.state.sel = new Set(data.rows.filter((r) => store.selected.has(r._id)).map((r) => r._id));
        if (!node.state.sel.size) node.state.sel = null;
      }
      engine.invalidate(node.id);
      bus.emit("user:select", { node, count: store.selected.size, data });
    },
    filter(ids, label) { if (ids) setFilter(ids, label, node.id); else clearFilter(node.id); },
    _offs: offs,
  };
}

export function openPanel(node, pos) {
  if (!node) return;
  const existing = panels.get(node.id);
  if (existing) { focus(existing.win); return existing; }
  // 開きすぎて重なり合わないよう、画面の広さに応じて一番うしろのパネルから閉じる
  const max = innerWidth < 760 ? 1 : innerWidth < 1500 ? 3 : 4;
  while (panels.size >= max) {
    const [oldId] = [...panels].sort((a, b) => (+a[1].win.style.zIndex || 0) - (+b[1].win.style.zIndex || 0))[0];
    closePanel(oldId);
  }
  const def = node.def;
  const cat = CATEGORIES.find((c) => c.id === def.category);
  const body = h("div", { class: "pn-body" });
  const win = h("section", { class: "panel", role: "dialog", "aria-label": `${def.name} のパネル`, tabindex: "-1", style: { "--cat": cat?.color } },
    h("header", { class: "pn-head" },
      h("span", { class: "pn-icon", "aria-hidden": "true" }, def.icon),
      h("h3", {}, def.name),
      h("span", { class: "pn-status" }),
      def.help ? helpBtn(def.help) : null,
      h("button", { type: "button", class: "pn-exp pn-csv", hidden: true, title: "結果を CSV で保存（Excel で開けます）" }, "⤓ CSV"),
      h("button", { type: "button", class: "pn-exp pn-img", hidden: true, title: "グラフを PNG 画像で保存" }, "📷"),
      h("button", { type: "button", class: "pn-close", "aria-label": "閉じる", title: "閉じる（Esc）" }, "×")),
    h("p", { class: "pn-desc" }, def.desc),
    h("div", { class: "pn-msg", hidden: true }),
    body,
    h("footer", { class: "pn-next", hidden: true }));
  layer.append(win);
  const size = def.panelSize || [560, 420];
  const W = Math.min(pos?.w || size[0], innerWidth - 24), H = Math.min(pos?.h || size[1], innerHeight - 90);
  win.style.width = W + "px"; win.style.height = H + "px";
  const el = document.querySelector(`.node[data-id="${node.id}"]`)?.getBoundingClientRect();
  let x = el ? el.right + 24 : 260 + cascade * 26, y = el ? el.top - 40 : 80 + cascade * 26;
  if (x + W > innerWidth - 8) x = Math.max(8, (el ? el.left - W - 24 : innerWidth - W - 12));
  if (x < 8) x = Math.max(8, innerWidth - W - 12);
  x = Math.max(8, Math.min(innerWidth - W - 8, x)); // ノードが画面外でもパネルは画面内に
  y = Math.max(64, Math.min(innerHeight - H - 8, y));
  if (pos) { x = pos.x; y = pos.y; }
  // 既存のパネルとぴったり重ならないようにずらす
  for (let i = 0; !pos && i < 8 && [...panels.values()].some((p) => Math.abs(p.win.offsetLeft - x) < 40 && Math.abs(p.win.offsetTop - y) < 40); i++) { x = Math.max(8, Math.min(innerWidth - W - 8, x - 32)); y = Math.min(innerHeight - 60, y + 32); }
  cascade = (cascade + 1) % 6;
  win.style.left = x + "px"; win.style.top = y + "px";
  focus(win);

  const api = makeApi(node, body);
  const p = { win, body, api, inst: null };
  panels.set(node.id, p);
  safe(() => { p.inst = def.renderPanel?.(body, api) || null; p.inst?.update?.(); });
  status(p, node);
  renderNext(p, node);
  syncExports(p);
  win.querySelector(".pn-csv").addEventListener("click", () => safe(() => p.inst?.exportCSV?.()));
  win.querySelector(".pn-img").addEventListener("click", () => {
    const el = chartOf(p);
    if (el) saveImage(el, def.name, { title: `${def.name}${node.state.badge ? "　" + node.state.badge : ""}` }).catch((e) => bus.emit("toast", { msg: "画像を保存できませんでした：" + e.message, type: "error" }));
  });

  // ドラッグで移動
  const head = win.querySelector(".pn-head");
  head.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    const sx = e.clientX - win.offsetLeft, sy = e.clientY - win.offsetTop;
    const mv = (ev) => { win.style.left = Math.max(-W + 80, Math.min(innerWidth - 80, ev.clientX - sx)) + "px"; win.style.top = Math.max(52, Math.min(innerHeight - 40, ev.clientY - sy)) + "px"; };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  win.addEventListener("pointerdown", () => focus(win), true);
  win.querySelector(".pn-close").addEventListener("click", () => closePanel(node.id));
  win.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.target.closest("input,select,textarea")) { e.stopPropagation(); closePanel(node.id); document.querySelector(`.node[data-id="${node.id}"]`)?.focus(); } });
  bus.emit("panel:open", node);
  return p;
}

function rebuild(node) {
  const p = panels.get(node.id);
  if (!p) return;
  safe(() => p.inst?.destroy?.());
  p.api._offs.forEach((f) => f());
  p.body.innerHTML = "";
  p.api = makeApi(node, p.body);
  safe(() => { p.inst = node.def.renderPanel?.(p.body, p.api) || null; p.inst?.update?.(); });
}

export function closePanel(id) {
  const p = panels.get(id);
  if (!p) return;
  safe(() => p.inst?.destroy?.());
  p.api._offs.forEach((f) => f());
  p.win.remove();
  panels.delete(id);
  if (store.filter?.source === id) clearFilter(id);
}
export function closeAllPanels() { for (const id of [...panels.keys()]) closePanel(id); }
/** 開いているパネル（手前にあるものから）と、その中のグラフ */
export const openCharts = () => [...panels].sort((a, b) => (+b[1].win.style.zIndex || 0) - (+a[1].win.style.zIndex || 0)).map(([id, p]) => ({ node: engine.get(id), win: p.win, chart: chartOf(p) || null })).filter((c) => c.node?.status === "done");
export const isOpen = (id) => panels.has(id);
function focus(win) { win.style.zIndex = ++zTop; }

/** 浮動ウィンドウ（グループ比較など、ウィジェット以外の表示用） */
export function floatWindow(title, content, { width = 520, height = 380 } = {}) {
  const win = h("section", { class: "panel float", role: "dialog", "aria-label": title, style: { width: width + "px", height: height + "px", left: Math.max(8, (innerWidth - width) / 2) + "px", top: "90px" } },
    h("header", { class: "pn-head" }, h("h3", {}, title), h("button", { type: "button", class: "pn-close", "aria-label": "閉じる" }, "×")),
    content);
  layer.append(win);
  focus(win);
  const close = () => { win.remove(); win.onclose?.(); };
  win.querySelector(".pn-close").onclick = close;
  win.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  win.querySelector(".pn-close").focus();
  return { win, close };
}
export { esc };
