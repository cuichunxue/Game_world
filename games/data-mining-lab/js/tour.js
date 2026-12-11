// tour.js — ED-01 ガイドツアー：サンプルデータで最初のワークフローを作るまでを吹き出しで案内（いつでもスキップ・再開）
import { bus } from "./store.js";
import { engine } from "./engine.js";
import { h, lsGet, lsSet } from "./util.js";

const KEY = "dml:tour";
const nodeOf = (type) => document.querySelector(`.node[data-type="${type}"]`);
const pal = (type) => document.querySelector(`.pal-item[data-type="${type}"]`);
const linked = (a, b) => engine.links.some((l) => engine.get(l.from)?.type === a && engine.get(l.to)?.type === b);

const STEPS = [
  { text: "ようこそ「データ発見ラボ」へ！🧪<br>サンプルデータを使って、<b>表とグラフが連動する分析の流れ</b>を一緒に作りましょう（3分ほど）。", next: "はじめる" },
  { text: "左のパレットから <b>サンプルデータ</b> をキャンバスへドラッグしてください。<br><small>クリック（スマホはタップ）でも置けます。</small>", target: () => pal("sample"), done: () => !!nodeOf("sample"), on: "node:add" },
  { text: "次は <b>Data Table</b>（表）を置きましょう。", target: () => pal("table"), done: () => !!nodeOf("table"), on: "node:add" },
  { text: "サンプルデータの<b>右の ●（出力）</b>から、Data Table の<b>左の ●（入力）</b>までドラッグして、線でつなぎます。", target: () => nodeOf("sample"), done: () => linked("sample", "table"), on: "link:add" },
  { text: "線の上を光の粒が流れましたね ✨<br><b>Data Table をダブルクリック</b>して表を開きましょう。", target: () => nodeOf("table"), on: "panel:open", done: (n) => n?.type === "table" },
  { text: "今度は <b>Scatter Plot</b>（散布図）を置いて、サンプルデータからつなぎます。", target: () => (nodeOf("scatter") ? nodeOf("sample") : pal("scatter")), done: () => linked("sample", "scatter"), on: "link:add" },
  { text: "<b>Scatter Plot をダブルクリック</b>して開き、点を<b>ドラッグで囲んで</b>みましょう。<br>表の行も一緒に光ります。これが<b>グラフと表の連動</b>です！", target: () => nodeOf("scatter"), on: "user:select", done: (e) => e?.node?.type === "scatter" && e.count > 0 },
  { text: "いよいよ予測です 🤖<br><b>kNN</b> を置いて、サンプルデータからつなぎます。", target: () => (nodeOf("knn") ? nodeOf("sample") : pal("knn")), done: () => linked("sample", "knn"), on: "link:add" },
  { text: "<b>Test & Score</b> を置き、<br>① サンプルデータ → Test & Score の <b>Data</b><br>② kNN → Test & Score の <b>Model</b><br>の2本をつなぎます。", target: () => (nodeOf("testscore") ? nodeOf("knn") : pal("testscore")), on: "score", done: () => true },
  { text: "🎉 成績が出ました！<b>Test & Score をダブルクリック</b>して正解率を見てみよう。<br>そのまま <b>kNN を開いて k のスライダー</b>を動かすと、成績と決定境界がその場で変わります。", target: () => nodeOf("testscore"), next: "ガイドを終える" },
];

let bubble = null, step = 0, off = null, hl = null;

function place() {
  if (!bubble) return;
  const s = STEPS[step], t = s.target?.();
  hl?.classList.remove("tour-target");
  hl = t || null;
  hl?.classList.add("tour-target");
  const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
  if (!t) { bubble.style.left = (innerWidth - bw) / 2 + "px"; bubble.style.top = Math.max(80, (innerHeight - bh) / 2) + "px"; bubble.dataset.arrow = ""; return; }
  const r = t.getBoundingClientRect();
  let x = r.right + 16, y = r.top + r.height / 2 - 40, arrow = "left";
  if (x + bw > innerWidth - 10) { x = Math.max(10, r.left - bw - 16); arrow = "right"; }
  if (x < 10) { x = Math.max(10, Math.min(innerWidth - bw - 10, r.left)); y = r.bottom + 14; arrow = "top"; }
  bubble.style.left = x + "px";
  bubble.style.top = Math.max(64, Math.min(innerHeight - bh - 10, y)) + "px";
  bubble.dataset.arrow = arrow;
}

function show() {
  off?.();
  off = null;
  const s = STEPS[step];
  lsSet(KEY, { step, done: false });
  bubble.querySelector(".tb-text").innerHTML = s.text;
  bubble.querySelector(".tb-count").textContent = `${step + 1} / ${STEPS.length}`;
  const nb = bubble.querySelector(".tb-next");
  nb.hidden = !s.next;
  nb.textContent = s.next || "";
  bubble.querySelector(".tb-wait").hidden = !!s.next;
  requestAnimationFrame(place);
  if (s.on) {
    // すでに満たしているならすぐ次へ
    if (s.done && !["panel:open", "user:select", "score"].includes(s.on) && s.done()) { setTimeout(advance, 400); return; }
    off = bus.on(s.on, (e) => { if (s.done(e)) setTimeout(advance, 450); });
  }
}
function advance() {
  if (!bubble) return;
  if (step >= STEPS.length - 1) return finish();
  step++;
  show();
}
function finish(skipped = false) {
  off?.();
  off = null;
  hl?.classList.remove("tour-target");
  bubble?.remove();
  bubble = null;
  lsSet(KEY, { step: skipped ? step : 0, done: true, skipped });
  if (!skipped) bus.emit("tour:done");
}

export function startTour(fromStart = false, startAt = 0) {
  if (bubble) finish(true);
  const saved = lsGet(KEY, {});
  step = fromStart || saved.done ? startAt : saved.step || 0;
  bubble = h("div", { class: "tour", role: "dialog", "aria-label": "ガイドツアー", "aria-live": "polite" },
    h("div", { class: "tb-text" }),
    h("div", { class: "tb-foot" },
      h("span", { class: "tb-count" }),
      h("span", { class: "tb-wait" }, "⏳ 操作を待っています"),
      h("button", { type: "button", class: "mini-btn tb-skip" }, "スキップ"),
      h("button", { type: "button", class: "btn primary tb-next" }, "次へ")));
  document.body.append(bubble);
  bubble.querySelector(".tb-next").addEventListener("click", advance);
  bubble.querySelector(".tb-skip").addEventListener("click", () => { finish(true); bus.emit("toast", { msg: "ガイドはいつでも上の「🧭 ガイド」から再開できます。" }); });
  show();
}
export const tourSeen = () => !!lsGet(KEY, null);
addEventListener("resize", () => requestAnimationFrame(place));
bus.on("node:move", () => requestAnimationFrame(place));
bus.on("panel:open", () => requestAnimationFrame(place));
