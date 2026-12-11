// challenges.js — ED-02 チャレンジ：お題を用意し、達成条件を自動で判定する
import { bus } from "./store.js";
import { lsGet, lsSet, toast, confetti, esc } from "./util.js";
import { award } from "./badges.js";
import { engine } from "./engine.js";

const KEY = "dml:challenges";
let titanicRoot = null;

export const CHALLENGES = [
  {
    id: "iris", icon: "🌸", title: "アヤメの種類を予測しよう",
    goal: "「アヤメ」データで、交差検証の正解率 90% 以上を出す。",
    hint: "サンプルデータ（アヤメ）→ kNN、サンプルデータ → Test & Score の Data、kNN → Test & Score の Model とつなぎます。",
  },
  {
    id: "titanic", icon: "🚢", title: "生存率に一番効く要素は？",
    goal: "「タイタニック風」データで決定木を作り、木のいちばん上の質問に使われた列を答える。",
    hint: "サンプルデータで「タイタニック風」を選び、決定木につないでダブルクリック。いちばん上の四角を見てみよう。",
    quiz: ["客室クラス", "性別", "年齢", "同乗家族数", "運賃", "乗船港"],
  },
  {
    id: "rent", icon: "🏠", title: "家賃をズバリ当てよう",
    goal: "「家賃」データで、交差検証の RMSE（平均のズレ）を 1.0 万円以下にする。",
    hint: "数値を当てる「回帰」です。線形回帰がおすすめ。Test & Score の RMSE を見ましょう。",
  },
  {
    id: "cluster", icon: "🎯", title: "答えを見ずに花を分けよう",
    goal: "k-Means（k=3）で「アヤメ」を分け、種類との一致度 80% 以上にする。",
    hint: "サンプルデータ（アヤメ）→ k-Means。k を 3 にして、パネルの「一致度」を見ます。▶ 再生で中心点の動きも見られます。",
  },
  {
    id: "miss", icon: "🔍", title: "まちがい探し",
    goal: "Confusion Matrix で、誤分類されたデータ（✗ のセル）を取り出す。",
    hint: "Test & Score → Confusion Matrix とつなぎ、✗ のセルをクリック。Data Table を開いておくと行が光ります。",
  },
  {
    id: "whatif", icon: "🔄", title: "予測をひっくり返せ",
    goal: "What-if でスライダーを動かして、モデルの予測を変える。",
    hint: "サンプルデータ → What-if の Data、モデル → What-if の Model とつなぎ、スライダーを動かします。",
  },
  {
    id: "big", icon: "🗻", title: "1万行を探検しよう",
    goal: "「1万行データ」の散布図で、500 件以上をドラッグで囲んで選ぶ。",
    hint: "サンプルデータで「1万行データ」を選び、Scatter Plot につないで開きます。",
  },
];

export const done = () => lsGet(KEY, {});
export function complete(id) {
  if (engine.pristine) return; // サンプル・共有リンクを開いただけでは達成にしない
  const d = done();
  if (d[id]) return;
  d[id] = Date.now();
  lsSet(KEY, d);
  const c = CHALLENGES.find((x) => x.id === id);
  confetti(120);
  const next = CHALLENGES.find((x) => !d[x.id]);
  toast(`<span class="badge-toast"><b>${c.icon}</b><span>チャレンジ達成！<strong>${esc(c.title)}</strong>${next ? `<small>次のおすすめ：${next.icon} ${esc(next.title)}（上の🚩から）</small>` : "<small>全チャレンジ制覇！おめでとう 🎉</small>"}</span></span>`, { html: true, type: "badge", ms: 5200 });
  award("challenger");
  if (CHALLENGES.every((x) => d[x.id])) award("challenge-all");
  bus.emit("challenge:done", c);
}

export function initChallenges() {
  bus.on("score", ({ pred }) => {
    if (pred.kind !== "cv") return;
    const ok = pred.models.filter((m) => m.metrics);
    if (pred.data.name === "アヤメ" && pred.target === "種類" && ok.some((m) => m.metrics.acc >= 0.9)) complete("iris");
    if (pred.data.name === "家賃" && pred.task === "regression" && ok.some((m) => m.metrics.rmse <= 1.0)) complete("rent");
  });
  bus.on("model:trained", ({ model }) => {
    if (model.kind === "tree" && model.trainData?.name === "タイタニック風" && model.info.root.split) titanicRoot = model.info.root.split.feature;
  });
  bus.on("kmeans:done", ({ purity, data, k }) => { if (data.name === "アヤメ" && k === 3 && purity >= 0.8) complete("cluster"); });
  bus.on("cm:misclick", () => complete("miss"));
  bus.on("whatif:flip", () => complete("whatif"));
  bus.on("user:select", ({ data, count }) => { if (data?.name === "1万行データ" && count >= 500) complete("big"); });
}

/** チャレンジ一覧の HTML（クイズの回答もここで） */
export function renderChallenges(el) {
  const d = done();
  el.innerHTML = `<p class="pn-note">${Object.keys(d).length} / ${CHALLENGES.length} 達成。条件を満たすと自動で判定されます。</p><ul class="chal">${CHALLENGES.map((c) => `<li class="${d[c.id] ? "done" : ""}">
    <span class="ci">${c.icon}</span><div><h4>${esc(c.title)} ${d[c.id] ? '<span class="ok">✔ 達成</span>' : ""}</h4><p>${esc(c.goal)}</p>
    <div class="ch-act"><button type="button" class="mini-btn primary" data-start="${c.id}">▶ やってみる</button><details><summary>ヒント</summary><p>${esc(c.hint)}</p></details></div>
    ${c.quiz && !d[c.id] ? `<div class="quiz" data-q="${c.id}">${c.quiz.map((o) => `<label><input type="radio" name="q-${c.id}" value="${esc(o)}">${esc(o)}</label>`).join("")}<button type="button" class="mini-btn" data-answer="${c.id}">答える</button><span class="qmsg" role="status"></span></div>` : ""}
  </div></li>`).join("")}</ul>`;
  el.querySelectorAll("[data-start]").forEach((b) => b.addEventListener("click", () => bus.emit("challenge:start", CHALLENGES.find((x) => x.id === b.dataset.start))));
  el.querySelectorAll("[data-answer]").forEach((b) => b.addEventListener("click", () => {
    const box = b.closest(".quiz"), v = box.querySelector("input:checked")?.value, msg = box.querySelector(".qmsg");
    if (!v) { msg.textContent = "答えを選んでください。"; return; }
    if (!titanicRoot) { msg.textContent = "まず「タイタニック風」データで決定木を作って、木を見てみよう。"; return; }
    if (v === titanicRoot) { complete("titanic"); renderChallenges(el); }
    else msg.textContent = `残念！ 木のいちばん上を見てみよう（決定木のパネルで確認できます）。`;
  }));
}
