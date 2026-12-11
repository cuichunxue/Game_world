// badges.js — ED-03 バッジ：チャレンジ達成や初めての操作で獲得し、localStorage に記録する
import { engine } from "./engine.js";
import { bus, store } from "./store.js";
import { lsGet, lsSet, toast, esc } from "./util.js";

const KEY = "dml:badges";
export const BADGES = [
  { id: "first-widget", icon: "🧱", name: "はじめの一歩", desc: "ウィジェットをキャンバスに置いた" },
  { id: "first-link", icon: "🔗", name: "つなぐ人", desc: "はじめて線でつないだ" },
  { id: "first-select", icon: "🖱️", name: "探検家", desc: "グラフや表でデータを選んだ" },
  { id: "first-model", icon: "🤖", name: "モデル職人", desc: "はじめてモデルを学習した" },
  { id: "first-score", icon: "🏁", name: "採点係", desc: "交差検証で成績を測った" },
  { id: "acc90", icon: "💯", name: "90%クラブ", desc: "正解率 90% 以上を出した" },
  { id: "record", icon: "🏅", name: "記録更新", desc: "モデル比較で最高記録を更新した" },
  { id: "kmeans", icon: "🎯", name: "グループ発見", desc: "k-Means の動きを再生した" },
  { id: "tree", icon: "🌳", name: "木を育てた", desc: "決定木の成長を再生した" },
  { id: "whatif", icon: "🔄", name: "もしも博士", desc: "What-if で予測を変えた" },
  { id: "misclick", icon: "🔍", name: "まちがい探し", desc: "混同行列から誤分類を取り出した" },
  { id: "group", icon: "🎨", name: "グループ名人", desc: "選んだデータをグループとして保存した" },
  { id: "edit", icon: "✏️", name: "書き換え", desc: "表のセルを編集した" },
  { id: "help", icon: "📖", name: "物知り", desc: "用語ヘルプを 5 回開いた" },
  { id: "save", icon: "💾", name: "記録係", desc: "ワークフローを JSON で保存した" },
  { id: "insight", icon: "💡", name: "ひらめき", desc: "「気づき」からグラフを開いた" },
  { id: "tour", icon: "🧭", name: "ガイド修了", desc: "ガイドツアーを最後まで終えた" },
  { id: "challenger", icon: "🚩", name: "チャレンジャー", desc: "チャレンジを 1 つ達成した" },
  { id: "challenge-all", icon: "👑", name: "チャレンジ王", desc: "すべてのチャレンジを達成した" },
];

export const earned = () => lsGet(KEY, {});
export function award(id) {
  const got = earned();
  if (got[id]) return false;
  const b = BADGES.find((x) => x.id === id);
  if (!b) return false;
  got[id] = Date.now();
  lsSet(KEY, got);
  toast(`<span class="badge-toast"><b>${b.icon}</b><span>バッジ獲得！<strong>${esc(b.name)}</strong><small>${esc(b.desc)}</small></span></span>`, { html: true, type: "badge", ms: 3600 });
  bus.emit("badge", b);
  return true;
}

export function initBadges() {
  let helps = 0;
  bus.on("node:add", () => { if (!engine.loading) award("first-widget"); });
  bus.on("link:add", () => { if (!engine.loading) award("first-link"); });
  bus.on("user:select", ({ count }) => count && award("first-select"));
  bus.on("model:trained", () => { if (!engine.pristine) award("first-model"); });
  bus.on("score", ({ pred }) => {
    if (pred.kind !== "cv" || engine.pristine) return;
    award("first-score");
    if (pred.models.some((m) => m.metrics?.acc >= 0.9)) award("acc90");
  });
  bus.on("record", () => { if (!engine.pristine) award("record"); });
  bus.on("kmeans:play", () => award("kmeans"));
  bus.on("tree:grown", () => award("tree"));
  bus.on("whatif:flip", () => award("whatif"));
  bus.on("cm:misclick", () => award("misclick"));
  bus.on("groups", () => store.groups.length && award("group"));
  bus.on("user:edit", () => award("edit"));
  bus.on("help", () => { if (++helps >= 5) award("help"); });
  bus.on("saved", () => award("save"));
  bus.on("insight:open", () => award("insight"));
  bus.on("tour:done", () => award("tour"));
}

export function badgesHTML() {
  const got = earned();
  return `<p class="pn-note">${Object.keys(got).length} / ${BADGES.length} 個獲得</p><ul class="badges">${BADGES.map((b) => `<li class="${got[b.id] ? "got" : ""}"><span class="bi">${got[b.id] ? b.icon : "🔒"}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></li>`).join("")}</ul>`;
}
