// glossary.js — ED-04 用語ヘルプ（「？」アイコン → 図解付きのやさしい説明）
import { h, esc, pal } from "./util.js";
import { bus } from "./store.js";

const C = [pal(0), pal(1), "#0aac23", "#dc3c3d"]; // 系列色（固定順）と状態色（good / critical）
const FIG = {
  mt: `<svg viewBox="0 0 220 110" width="220" height="110"><ellipse cx="90" cy="58" rx="62" ry="22" transform="rotate(-30 90 58)" fill="${C[0]}" opacity=".15" stroke="${C[0]}"/>${[[60,80],[75,68],[90,60],[100,50],[115,42],[82,70],[105,52],[70,74],[120,36],[95,58]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="${C[0]}"/>`).join("")}<path d="M150 74l5-8 5 8z" fill="${C[1]}"/><text x="162" y="74" font-size="10" fill="currentColor">異常（MD²大）</text><text x="20" y="104" font-size="10" fill="currentColor">楕円＝単位空間（正常のまとまり）</text></svg>`,
  cv: `<svg viewBox="0 0 220 96" width="220" height="96">${[0, 1, 2, 3, 4].map((r) => [0, 1, 2, 3, 4].map((c) => `<rect x="${40 + c * 34}" y="${6 + r * 18}" width="32" height="14" rx="3" fill="${c === r ? C[1] : C[0]}" opacity="${c === r ? 1 : 0.35}"/>`).join("") + `<text x="34" y="${17 + r * 18}" text-anchor="end" font-size="10" fill="currentColor">${r + 1}回目</text>`).join("")}</svg><div class="fig-legend"><span style="color:${C[0]}">■</span>学習に使う　<span style="color:${C[1]}">■</span>テストに使う</div>`,
  overfit: `<svg viewBox="0 0 220 100" width="220" height="100"><path d="M10 90H210M10 90V8" stroke="currentColor" fill="none"/><path d="M14 70C60 40 120 30 206 22" stroke="${C[0]}" stroke-width="3" fill="none"/><path d="M14 72C60 45 100 40 130 48S180 70 206 82" stroke="${C[1]}" stroke-width="3" fill="none"/><text x="150" y="18" font-size="10" fill="currentColor">学習データの成績</text><text x="140" y="96" font-size="10" fill="currentColor">新しいデータの成績</text><text x="16" y="12" font-size="9" fill="currentColor">良い</text><text x="160" y="62" font-size="9" fill="currentColor">→ 複雑にしすぎ</text></svg>`,
  cm: `<svg viewBox="0 0 200 110" width="200" height="110"><text x="120" y="10" font-size="10" text-anchor="middle" fill="currentColor">予測</text><text x="10" y="70" font-size="10" fill="currentColor" transform="rotate(-90 10 70)">正解</text><rect x="70" y="16" width="48" height="40" fill="${C[2]}"/><rect x="122" y="16" width="48" height="40" fill="${C[3]}" opacity=".5"/><rect x="70" y="60" width="48" height="40" fill="${C[3]}" opacity=".5"/><rect x="122" y="60" width="48" height="40" fill="${C[2]}"/><text x="94" y="41" text-anchor="middle" font-size="11" fill="#fff">当たり</text><text x="146" y="85" text-anchor="middle" font-size="11" fill="#fff">当たり</text><text x="146" y="41" text-anchor="middle" font-size="11">はずれ</text><text x="94" y="85" text-anchor="middle" font-size="11">はずれ</text></svg>`,
  knn: `<svg viewBox="0 0 200 100" width="200" height="100"><circle cx="100" cy="50" r="34" fill="none" stroke="currentColor" stroke-dasharray="4 3"/>${[[80, 40, 0], [115, 35, 0], [110, 66, 1], [90, 62, 0], [140, 80, 1], [40, 30, 1], [160, 30, 0], [60, 80, 1]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="6" fill="${C[c]}"/>`).join("")}<text x="100" y="54" text-anchor="middle" font-size="16">❓</text></svg><div class="fig-legend">近くの k 個の多数決で決める（この図は k=4 → 青）</div>`,
  std: `<svg viewBox="0 0 220 70" width="220" height="70"><path d="M10 30H210" stroke="currentColor"/><text x="10" y="22" font-size="10" fill="currentColor">身長 150〜190</text><path d="M10 60H210" stroke="currentColor"/><text x="10" y="54" font-size="10" fill="currentColor">体重 40〜90</text><path d="M120 12v56" stroke="${C[1]}" stroke-dasharray="3 3"/><text x="124" y="44" font-size="10" fill="currentColor">平均0・ばらつき1にそろえる</text></svg>`,
  onehot: `<svg viewBox="0 0 220 74" width="220" height="74"><text x="6" y="20" font-size="11" fill="currentColor">性別</text><text x="6" y="40" font-size="11" fill="currentColor">女性</text><text x="6" y="60" font-size="11" fill="currentColor">男性</text><text x="60" y="40" font-size="14" fill="currentColor">→</text><text x="90" y="20" font-size="11" fill="currentColor">性別=女性　性別=男性</text><text x="110" y="40" font-size="11" fill="currentColor">1</text><text x="170" y="40" font-size="11" fill="currentColor">0</text><text x="110" y="60" font-size="11" fill="currentColor">0</text><text x="170" y="60" font-size="11" fill="currentColor">1</text></svg>`,
  corr: `<svg viewBox="0 0 220 70" width="220" height="70">${[0, 1, 2].map((k) => `<g transform="translate(${8 + k * 72},4)"><rect width="64" height="56" rx="6" fill="none" stroke="currentColor" opacity=".4"/>${Array.from({ length: 12 }, (_, i) => { const x = 6 + i * 4.6, y = k === 0 ? 50 - i * 4 + ((i * 7) % 5) : k === 2 ? 8 + i * 4 - ((i * 5) % 4) : 10 + ((i * 37) % 40); return `<circle cx="${x}" cy="${y}" r="2.4" fill="${C[k]}"/>`; }).join("")}<text x="32" y="68" font-size="9" text-anchor="middle" fill="currentColor">${["r ≈ +1", "r ≈ 0", "r ≈ −1"][k]}</text></g>`).join("")}</svg>`,
  boundary: `<svg viewBox="0 0 200 90" width="200" height="90"><path d="M0 0H200V90H0Z" fill="${C[0]}" opacity=".18"/><path d="M90 0C110 30 80 60 120 90H200V0Z" fill="${C[1]}" opacity=".25"/>${[[30, 20, 0], [50, 60, 0], [70, 30, 0], [140, 20, 1], [160, 60, 1], [130, 70, 1]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="5" fill="${C[c]}"/>`).join("")}</svg>`,
  tree: `<svg viewBox="0 0 200 96" width="200" height="96"><rect x="60" y="4" width="80" height="22" rx="6" fill="none" stroke="currentColor"/><text x="100" y="19" font-size="10" text-anchor="middle" fill="currentColor">花びら ≤ 2.5？</text><path d="M80 26L40 56M120 26L160 56" stroke="currentColor"/><text x="48" y="40" font-size="9" fill="currentColor">はい</text><text x="140" y="40" font-size="9" fill="currentColor">いいえ</text><rect x="4" y="58" width="74" height="22" rx="6" fill="${C[0]}" opacity=".7"/><text x="41" y="73" font-size="10" text-anchor="middle" fill="#fff">setosa</text><rect x="122" y="58" width="74" height="22" rx="6" fill="none" stroke="currentColor"/><text x="159" y="73" font-size="10" text-anchor="middle" fill="currentColor">さらに質問…</text></svg>`,
  kmeans: `<svg viewBox="0 0 200 90" width="200" height="90">${[[30, 30], [45, 50], [55, 25], [140, 30], [160, 45], [150, 20], [90, 70], [100, 80], [80, 78]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="5" fill="${C[Math.floor(i / 3)]}"/>`).join("")}${[[43, 35], [150, 32], [90, 76]].map(([x, y], i) => `<path d="M${x - 6} ${y - 6}l12 12m0-12l-12 12" stroke="${C[i]}" stroke-width="3"/>`).join("")}</svg><div class="fig-legend">✕ = 中心点。近い中心点の仲間に分け、中心を動かす、をくり返す</div>`,
};

export const GLOSSARY = {
  "交差検証": { body: "データを k 個に分け、1つをテスト用・残りを学習用にして k 回くり返し、成績を平均する方法です。たまたま簡単なテストに当たる「運」を減らせます。", fig: "cv" },
  "過学習": { body: "学習データを丸暗記しすぎて、新しいデータで当たらなくなる状態です。決定木を深くしすぎる、kNN の k を 1 にする、などで起きやすくなります。", fig: "overfit" },
  "正解率": { body: "予測が当たった割合です。90% なら 10 回中 9 回当たり。クラスの数がかたよっていると高く見えやすいので、F1 も一緒に見ましょう。" },
  "F1": { body: "「見逃さない力（再現率）」と「言い当てた中で正しい割合（適合率）」のバランスを表す 0〜1 の点数です。ここでは各クラスの F1 の平均を表示しています。" },
  "RMSE": { body: "数値の予測が平均してどれくらいズレたかを表します（二乗平均平方根誤差）。家賃なら「平均±◯万円ズレる」と読めます。小さいほど良い。" },
  "R²": { body: "数値の予測がどれくらい説明できているかを 0〜1 で表します（決定係数）。1 に近いほど良く、0 なら平均値で当てるのと同じくらいです。" },
  "標準化": { body: "列ごとに平均 0・ばらつき 1 にそろえることです。単位の大きい列（運賃など）が距離の計算を独占しないようにします。", fig: "std" },
  "One-Hot": { body: "「性別 = 女性 / 男性」のようなカテゴリを、0 と 1 の列に分けて数値にすることです。", fig: "onehot" },
  "欠損値": { body: "空欄になっている値です。平均や中央値で埋める（補完）か、その行を使わないようにします。" },
  "相関": { body: "2 つの列が一緒に増える（+1 に近い）か、逆に動く（−1 に近い）かを表す数字 r です。相関があっても原因とは限りません。", fig: "corr" },
  "決定境界": { body: "モデルが「ここから先は別のクラス」と判断する境目です。背景の色の塗り分けで見えます。k を変えると境界の形が変わります。", fig: "boundary" },
  "kNN": { body: "k 近傍法。予測したい点に近い k 個のデータの多数決（回帰なら平均）で答えを決める、いちばん素直な方法です。", fig: "knn" },
  "距離": { body: "ユークリッド＝まっすぐの距離、マンハッタン＝碁盤の目を歩く距離、チェビシェフ＝いちばん離れた方向だけで測る距離です。" },
  "正則化": { body: "モデルが極端な重みを持たないようにブレーキをかけることです。強くすると単純で安定したモデルに、弱くすると複雑なモデルになります。" },
  "ロジスティック回帰": { body: "各特徴量に重みを掛けて足し、確率（0〜1）に変換してクラスを予測します。名前に「回帰」とありますが分類の方法です。" },
  "決定木": { body: "「花びらの長さ ≤ 2.5？」のような はい/いいえ の質問をくり返して答えにたどり着きます。人が読める形なのが長所です。", fig: "tree" },
  "線形回帰": { body: "「家賃 = 0.17×広さ − 0.06×築年数 + …」のように、数値の足し算で予測する方法です。係数を見ると各列の効き方がわかります。" },
  "k-Means": { body: "答え（目的変数）なしで、データを似たもの同士 k 個のグループに分けます。中心点を動かしながら少しずつ良い分け方を探します。", fig: "kmeans" },
  "混同行列": { body: "正解（行）と予測（列）の組み合わせを数えた表です。対角線が当たり、それ以外がはずれ。どのクラスとどのクラスを間違えやすいかがわかります。", fig: "cm" },
  "目的変数": { body: "当てたい列のことです（例：アヤメの種類、生存、家賃）。それ以外の列（特徴量）を手がかりに予測します。" },
  "特徴量": { body: "予測の手がかりにする列のことです。" },
  "外れ値": { body: "他から大きく離れた値です。ここでは「箱の端から箱の長さの 1.5 倍以上離れた値」を外れ値としています。" },
  "What-if": { body: "「もしこの値が違ったら？」を試す道具です。スライダーで特徴量を動かすと、モデルの予測がその場で変わります。" },
  "集計": { body: "グループごとに件数・合計・平均などをまとめることです。ピボット（クロス集計）は「店舗 × 月」のように、行と列の2つの軸で集計した表です。合計の行・列は元データから計算し直すので、平均でも正しい値になります。" },
  "列の計算": { body: "既存の列から式で新しい列を作ります。例：[売上] / [数量]（単価）、ym([日付])（年月）、if([気温] >= 25, \"暑い\", \"普通\")（区分け）。欠損を含む計算の結果は欠損になります。" },
  "適合率": { body: "「陽性」と予測したもののうち、本当に陽性だった割合です（精度・Precision）。誤検知を減らしたいときに重視します。" },
  "再現率": { body: "本当に陽性のもののうち、見つけられた割合です（Recall・感度）。見逃しを減らしたいときに重視します。" },
  "AUC": { body: "ROC 曲線の下の面積で、0.5（でたらめ）〜 1（完全）の値です。しきい値に左右されずにモデルの「並べ替えのうまさ」を比べられます。多クラスでは「1対その他」の平均です。" },
  "ROC": { body: "しきい値を動かしたときの「再現率（縦軸）」と「誤検知率（横軸）」の関係を描いた曲線です。左上に張り出すほど良いモデルです。" },
  "MAE": { body: "数値の予測のズレの絶対値の平均です（平均絶対誤差）。外れ値の影響を受けにくく、「平均で ◯ ズレる」とそのまま読めます。" },
  "MAPE": { body: "ズレを正解の大きさに対する割合で表した平均です（平均絶対パーセント誤差）。売上のように桁が違うものを比べるときに便利です。正解が 0 の行は除きます。" },
  "ホールドアウト": { body: "データを一度だけ「学習用」と「テスト用」に分けて評価する方法です。交差検証より速いので、大きなデータに向きます。クラスの割合はそろえて（層化して）分けます。" },
  "ランダムフォレスト": { body: "少しずつ違うデータと列で決定木をたくさん作り、多数決（数値なら平均）で予測します。1本の木より安定して高精度で、実務の表データの定番モデルです。" },
  "ナイーブベイズ": { body: "「各列は互いに独立」と仮定して、列ごとの確率を掛け合わせて分類します。学習が一瞬で、データが少ないときにも安定します。" },
  "OOB": { body: "Out-of-Bag。ランダムフォレストの各木は一部の行だけで学習するので、使われなかった行で成績を測れます。交差検証をしなくても目安の成績がわかります。" },
  "重要度": { body: "その列での分割が、どれだけ予測の迷い（不純度）を減らしたかの合計です。木のモデルで手軽に使えますが、値の種類が多い列が高めに出る傾向があります。" },
  "置換重要度": { body: "ある列の値をシャッフルして予測し直し、成績がどれだけ落ちるかで重要度を測ります。どのモデルにも使え、学習に使っていないデータで測ると信頼できます。" },
  "MT法": { body: "マハラノビス・タグチ法。正常なデータのまとまり（単位空間）を基準に、新しいデータがどれだけ「いつもの状態」から外れているかを1つの数値（MD²）で表す異常検知の手法です。項目どうしの関係も見るので、1つずつ見ると範囲内なのに組み合わせがおかしい異常も見つけられます。品質工学で広く使われています。", fig: "mt" },
  "単位空間": { body: "MT法で基準にする「正常なデータ」の集まりです。この平均・ばらつき・項目どうしの相関を物差しにします。異常が混ざらないよう、確かに正常なデータを選び、行数は項目数の3倍以上を目安にします。" },
  "マハラノビス距離": { body: "項目どうしの相関まで考えに入れた「まとまりの中心からの距離」です。MT法では項目数で割った MD² を使い、正常データでは平均がおよそ 1 になります。数値が大きいほど異常の疑いが強くなります。" },
  "しきい値": { body: "「ここを超えたら異常（陽性）」と判定する境目の値です。下げると見逃しは減りますが誤報が増え、上げるとその逆になります。MT法の自動しきい値は、正常データなら 99%（または 99.9%）が下に収まる値です。" },
  "SN比": { body: "品質工学で「信号の強さ÷ばらつき」を dB で表したものです。MT法の項目選択では、異常データの MD² が大きいほど良い（望大特性）として、η＝−10·log10(1/MD² の平均) を使います。" },
  "直交表": { body: "少ない実験回数で多くの要因の効果を公平に調べるための割り付け表です。MT法では各項目を「使う／使わない」に割り付けて計算し、それぞれの項目が SN 比をどれだけ上げるか（利得）を調べます。" },
};

export function helpBtn(term) {
  return h("button", { type: "button", class: "help-q", "data-term": term, "aria-label": `「${term}」の説明` }, "?");
}

export function showHelp(term, anchor) {
  const g = GLOSSARY[term];
  if (!g) return;
  document.querySelector(".help-pop")?.remove();
  const pop = h("div", { class: "help-pop", role: "dialog", "aria-label": term },
    h("button", { type: "button", class: "help-close", "aria-label": "閉じる" }, "×"),
    h("h4", {}, "💡 " + term),
    h("p", {}, g.body),
    g.fig ? h("div", { class: "help-fig", html: FIG[g.fig] }) : null);
  document.body.append(pop);
  const b = anchor.getBoundingClientRect();
  const x = Math.min(innerWidth - pop.offsetWidth - 10, Math.max(10, b.left - 20));
  const y = b.bottom + pop.offsetHeight + 10 > innerHeight ? Math.max(10, b.top - pop.offsetHeight - 6) : b.bottom + 6;
  pop.style.left = x + "px"; pop.style.top = y + "px";
  pop.querySelector(".help-close").focus();
  const close = () => { pop.remove(); document.removeEventListener("pointerdown", outside, true); };
  const outside = (e) => { if (!pop.contains(e.target) && e.target !== anchor) close(); };
  pop.querySelector(".help-close").onclick = () => { close(); anchor.focus(); };
  pop.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); anchor.focus(); } });
  setTimeout(() => document.addEventListener("pointerdown", outside, true));
  bus.emit("help", term);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".help-q");
  if (b) { e.preventDefault(); e.stopPropagation(); showHelp(b.dataset.term, b); }
});

export function glossaryList() {
  return Object.entries(GLOSSARY).map(([k, g]) => `<li><button type="button" class="help-q wide" data-term="${esc(k)}">${esc(k)}</button><span>${esc(g.body.slice(0, 38))}…</span></li>`).join("");
}
