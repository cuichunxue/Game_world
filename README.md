# KNOWLEDGE WORLD ／ GAME WORLD

勉強会の資料と、ブラウザで遊べるミニゲームを集めて、共有するためのサイトです。
ビルド不要の静的サイトなので、GitHub Pages にそのまま置けば動きます。

| ページ | 内容 |
|---|---|
| `/` | **KNOWLEDGE WORLD**：資料を選ぶ → 画面と説明を見る → 開く |
| `/games/` | **GAME WORLD**：気分を選ぶと遊ぶ1本が決まる。下に全作品・検索・しぼりこみ |
| `/submit/` | ゲームの登録フォーム |

以前の共有リンク（`/#game=<id>`、`/#creator=<id>`、`/#submit` など）は、新しい場所へ自動で移動します。

## 機能

- **探す**：ひらがな・カタカナ・全角の違いを気にせず検索。ぴったりのものがなければ近いものを出す。検索としぼりこみは URL に残る。`/` キーで検索欄へ
- **ナレッジ**：[Knowledge_site](https://github.com/cuichunxue/Knowledge_site) の資料を紹介し、「開く」でそのサイトの資料を開く
- **ゲーム**：気分で1本を選ぶ、実際の画面が動く表紙、遊び方、サイト内で遊ぶ（ブラウザの「戻る」でも終われる）、遊んだあとに「つぎは、これ」
- **感想**：ワンタップの感想と「気になったところ」、「次にほしいもの」への投票（どれもログイン不要・1端末1回）。文章で伝えるときは GitHub の Issue
- お気に入り・最近遊んだもの・明るさの切り替え・動きの停止（すべてブラウザに保存）
- **作者のページ**（`/games/#creator=<GitHub ID>`）：作品ごとの回数・7日間の動き・届いた感想
- **毎日の記録** と **節目の通知**（100・500・1,000 … 回で作者に GitHub 通知）
- **登録** → GitHub Issue → 自動チェック → 管理者承認で自動公開。**削除依頼**は作者本人なら自動
- 文字と背景の明暗差は 7:1 以上（WCAG AAA の基準）、押すものは 44px 以上、キーボードだけで操作可能

## ファイル構成

```
index.html            KNOWLEDGE WORLD（ナレッジ）
games/index.html      GAME WORLD（ゲーム）
submit/index.html     登録フォーム
games.js              運営が手で管理する作品・作者・ジャンル・サイト設定
community.js          サイトから登録・承認された作品（GitHub Actions が自動更新）
assets/core.js        共通：作品データ・検索・集計・感想・詳細・プレイヤー
assets/knowledge.js   ナレッジのページ
assets/play.js        ゲームのページ
assets/submit.js      登録フォーム
assets/style.css      共通デザイン（submit.css は登録フォーム用）
assets/shots/         表紙の画像と短い動画、資料の画面
assets/vendor/        JSZip（ブラウザで HTML を zip にする）
scripts/ .github/     登録・削除・毎日の記録の自動処理
games/<id>/           このリポジトリに置くゲーム
```

## ナレッジを追加する

Knowledge_site に資料を足しても、自動では載りません。`games.js` の `GAMES` に1件足し、画面の画像（1000×624 の webp）を `assets/shots/` に置いて `shot` に書きます。
`GENRES` で `kind: "knowledge"` が付いたジャンルだけの作品がナレッジ、それ以外はゲームとして並びます。
ゲームのジャンルを増やすときは `scripts/game_submission.py` の `GENRES` も合わせてください。

「次にほしいもの」の選択肢は `SITE.wishes`、サイトから登録された作品に表紙や検索の言葉を足すときは `EXTRAS` に書きます。

## ゲームを登録する（利用者向け）

1. サイトの「登録する」を開き、**URL** か **ファイル（HTML / zip）** を選んでフォームに入力
2. 「GitHub で送信する」→ 入力済みの GitHub Issue 画面が開くので **Create** を押す
   - ファイルの場合は、自動で保存された zip を「ゲームファイル」欄にドラッグ＆ドロップ
   - HTML 1枚のゲームはサイトが自動で zip にします。画像・音声がある場合は `index.html` を含むフォルダごと zip に
3. 数十秒で自動チェック結果がコメントされます（NG なら Issue を編集すると再チェック）
4. 管理者が承認すると自動でサイトに追加され、Issue がクローズされます

※ 送信には無料の GitHub アカウントが必要です。

## 審査と公開（管理者向け）

- 自動チェック OK のコメントが付いた Issue を確認し、**`approved` ラベルを付ける** と公開されます
  - URL 登録 → `community.js` に追加
  - ファイル登録 → zip を検証して `games/<ID>/` に展開し、`community.js` に追加
- ラベルを付けられるのはトリアージ権限以上の人だけです
- 公開をやめる場合は `community.js` から該当エントリを、ファイル登録なら `games/<ID>/` も削除してください
- 自動チェックの内容：ID の形式・重複、必須項目、https の URL、zip のサイズ（20MB / 展開後 50MB）、ファイル数（500）、
  `index.html` の有無、不正なパス・シンボリックリンク・許可されていない拡張子

## 削除依頼

- 作品の詳細の下の「削除を依頼」から、削除依頼の Issue（`[削除依頼]`）が開きます
- **登録したときと同じ GitHub アカウント**（作者本人）、またはリポジトリの管理者（write 以上）からの依頼は **自動で削除** され、Issue が閉じられます
- それ以外の人からの依頼は「受け付けました」とコメントされ、管理者が `approved` ラベルを付けると削除されます
- 削除されるもの：`community.js` の登録データ、ファイル登録の場合は `games/<ID>/`、作品がなくなったクリエイター情報
- `games.js`（運営が手で管理）のゲームは自動削除の対象外です。管理者が手で対応してください
- 処理: `scripts/game_removal.py`、`.github/workflows/game-removal.yml`、`.github/ISSUE_TEMPLATE/remove-game.yml`

## 回数と感想

- 「遊ぶ」を押すと、無料のカウンター API（[Abacus](https://abacus.jasoncameron.dev)）でゲームごとの回数を +1 します
- 同じ端末・同じゲームは 6 時間に 1 回だけ数えます（端末のブラウザに記録。ログインはありません）
- 取得結果はブラウザに 5 分間キャッシュし、API の制限（10 秒に 30 回）を超えないように取得します
- API に接続できないときは回数が出ないだけで、他の機能はそのまま使えます。感想や投票が送れなかったときは、画面で知らせて元に戻します
- 感想も同じ API で数えます（1端末につき各1回、取り消しはできません）
  - 感想 `r-<種類>-<ID>`、気になったところ `f-<種類>-<ID>`、次にほしいもの `w-<キー>`
- 設定は `games.js` の `SITE.stats`（`namespace` はサイト固有の名前）。`stats` を消すと集計・感想・投票を止められます
- 注意：公開 API のため、意図的な水増しは完全には防げません。第三者の無料サービスなので停止する可能性もあります。
  ゲーム数が数十を超える、または厳密さが必要になったら、専用のデータベース（Supabase など）への切り替えをおすすめします

## 毎日の記録と節目の通知

- `.github/workflows/daily-stats.yml` が毎日 0:07（日本時間）に全ゲームのプレイ数を取得し、`data/stats-history.json` に記録します（90 日分を保持）
  - Actions タブの「Daily stats」→「Run workflow」で手動実行もできます
- サイトは、作者のページで作品ごとの7日間の回数と増加分を表示します
- 節目（100・500・1,000・5,000・10,000・50,000・100,000 プレイ）を超えたゲームは、登録時の Issue に自動でコメントし、作者に GitHub の通知が届きます
  - 通知済みの節目は `data/milestones.json` に記録し、同じ節目は二度通知しません
  - 運営が管理するゲーム（`games.js`）は登録 Issue がないため通知の対象外です
  - 機能を入れた時点ですでに超えていた節目は通知しません
- 処理: `scripts/daily_stats.py`（`snapshot` で記録、`notify` で通知）
- 注意：GitHub は、リポジトリに 60 日間動きがないと定期実行を止めることがあります。止まった場合は Actions タブから再開してください

### 初期設定

1. このブランチをリポジトリの **デフォルトブランチ** にマージする（Issue テンプレートとワークフローはデフォルトブランチのものが使われます）
2. Settings → Pages でデフォルトブランチの `/ (root)` を公開
3. Settings → General → Features で **Issues** を有効にする
4. 送信先を変える場合は `games.js` の `SITE.repo` を編集
5. 審査の目安日数は `games.js` の `SITE.reviewDays`（サイトの FAQ・送信後の案内）と、
   Settings → Secrets and variables → Actions → Variables の `REVIEW_DAYS`（自動チェックのコメント）で設定（どちらも既定 3 日）
6. 独自ドメインなどで公開する場合は、同じ画面の Variables に `SITE_URL`（例: `https://games.example.com/`）を設定。
   未設定なら `https://<owner>.github.io/<repo>/` を公開完了コメントのリンクに使います
7. ラベル `game-submission` / `approved` は初回の登録時に自動で作られます

## Pull Request で直接追加する（上級者向け）

1. このリポジトリを Fork する
2. `games/<ゲームID>/index.html` にゲームを置く（外部で公開済みなら URL だけでも可）
3. `games.js` の `GAMES` 配列に 1 件追加し、初投稿なら `CREATORS` にプロフィールを追加
4. Pull Request を送る

```js
{
  id: "my-awesome-game",
  title: "My Awesome Game",
  catch: "ひとことキャッチコピー",
  desc: "どんなゲームか、遊び方",
  author: "your-github-id",
  url: "games/my-awesome-game/index.html",
  genres: ["casual"],          // GENRES のキー
  devices: ["pc", "mobile"],
  minutes: 1,
  langs: ["日本語"],
  added: "2026-11-22",
  emoji: "🚀",                  // サムネイル
  colors: ["#4d9bff", "#ff5a8f"],
},
```

### 投稿ルール

- ブラウザだけで動くこと（HTML / JS / CSS）
- 外部への不正な通信・個人情報の収集をしないこと
- 自分が権利を持つ素材だけを使うこと

## データ発見ラボ（games/data-mining-lab）

一覧には載せていません。ファイルは残してあり、`/games/data-mining-lab/` を直接開くと使えます。

ブロックを線でつないでデータ分析する、Orange 風のビジュアルプログラミング型データマイニングツール。フレームワーク・外部ライブラリなしの素の HTML/CSS/JS（ES Modules）で、CSV 解析・集計・グラフ・機械学習をすべて自前実装しています。

- **データ集計**：グループ集計（最大3キー×複数の集計方法）・ピボット（合計行列つき）・行の絞り込み（AND/OR、13 種の条件）・列の計算（`[売上]/[数量]`、`ym([日付])`、`if(...)` など 27 関数。eval 不使用の安全なパーサ）
- **実務 CSV に対応**：UTF-8／Shift_JIS 自動判定、区切り文字の自動推定、`1,234円`・`¥`・`%`・`(1,000)`・全角数字・`2024年1月5日` などを解釈
- **可視化**：棒／横棒／折れ線／面グラフ（系列・積み上げ・並べ替え・上位 N）ほか、すべてのビューが選択に連動。グラフは PNG、表・集計・予測は CSV（Excel 向け BOM 付き）で書き出し
- **Excel の帳票をそのまま**：表題・2 段見出し・結合セル・小計・注記・和暦・単位つきの数値などを自動で整え、何をしたかを表示（元のまま読むこともできる）
- **率と時期**：不良数と生産数があれば不良率で比べ、日付があれば「ラインB の不良率が 4月16日ごろから上がっています」のように示す
- **レポート**：結論（自動の下書き・編集可）と根拠の図表を A4 1 枚にまとめ、印刷・PDF・単体の HTML で渡せる。元データの行は載せない
- **機械学習**：kNN／ロジスティック回帰／決定木／ランダムフォレスト（OOB・重要度）／ナイーブベイズ／線形回帰／k-Means。交差検証・ホールドアウト、正解率・適合率・再現率・F1・AUC・log loss・RMSE・MAE・R²・MAPE、ROC 曲線としきい値調整、置換重要度
- **異常検知（MT法）**：単位空間（正常データ）からのマハラノビス距離 MD²、カイ二乗分布による自動しきい値、項目ごとの寄与（なぜ異常か）、2水準直交表＋SN比（望大特性）による項目選択。製造ラインのサンプルデータ付き
- 計算は Web Worker で実行（1 万行のランダムフォレスト学習が 1 秒未満）
- Excel からの貼り付け入力、ガイドツアー・用語集、利用者別の導線（[JOURNEY.md](games/data-mining-lab/JOURNEY.md)）
- データはブラウザの外に送信しません（保存は localStorage と JSON ファイル）
- テスト：`node --test games/data-mining-lab/tests/*.test.mjs`（単体・再発防止・ファジング）と、NumPy / SciPy / scikit-learn / pandas との照合（`tests/crosscheck/`）。どちらも GitHub Actions で自動実行。結果は [第三者検証レポート](games/data-mining-lab/VERIFICATION.md)

## ローカルで確認

```bash
python3 -m http.server 8000
# → http://localhost:8000
```

## 公開（GitHub Pages）

リポジトリの Settings → Pages → Branch を選んで `/ (root)` を指定するだけです。
