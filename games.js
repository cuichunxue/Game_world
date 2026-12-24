/*
 * KNOWLEDGE WORLD ／ GAME WORLD — カタログ（ナレッジとゲーム共通）
 * ---------------------------------------------
 * 新しい資料・ゲームを追加するときは、下の GAMES に 1 件追加してください。
 * 詳しくは README.md の「ゲームを投稿する」を参照。
 *
 * id        : 半角英数字とハイフン（URL に使われます）
 * title     : ゲーム名
 * catch     : ひとことキャッチコピー（30字程度）
 * desc      : 説明文
 * author    : クリエイター ID（下の CREATORS のキー）
 * url       : ゲームの URL（このリポジトリ内なら games/<id>/index.html、外部 URL も可）
 * genres    : ジャンル（GENRES のキーから選択、複数可）
 * devices   : "pc" / "mobile"
 * minutes   : 1 プレイの目安（分）
 * langs     : 対応言語
 * added     : 公開日 YYYY-MM-DD
 * emoji     : サムネイル用の絵文字
 * colors    : サムネイル用の 2 色グラデーション
 * tags      : （任意）検索で見つけてもらうための言葉（読み・言い換え・悩み）
 * how       : （任意）操作のしかた。遊ぶ前に表示する
 * still/clip: （任意）3:4 の画像と、音なしの短い動画（assets/shots/）。なければ絵文字と色で表紙を作る
 * shot      : （ナレッジのみ）資料の画面（1000×624 の webp、assets/shots/）
 * updates   : （任意）最近よくなったところ
 *
 * ジャンル（genres）がすべて kind:"knowledge" ならナレッジ（トップページ）、それ以外はゲーム（games/）に並びます。
 */

// サイト設定：登録フォームの送信先リポジトリ（owner/repo）
window.SITE = {
  repo: "cuichunxue/Game_world",
  reviewDays: 3, // 審査の目安（日）。Actions のリポジトリ変数 REVIEW_DAYS も同じ値に
  // プレイ数の集計（無料カウンター API「Abacus」）。namespace はサイトごとに固有の名前にする
  stats: { provider: "abacus", namespace: "cuichunxue-game-world" },
  // 「次にほしいもの」の投票。左がカウンターのキー（公開後は変えない）、右が表示名
  wishes: {
    knowledge: [["k-aiapp", "AIでアプリを作る"], ["k-aivideo", "AIで画像・動画を作る"], ["k-3d", "3Dモデルの作り方"], ["k-excel", "Excelの使い方"], ["k-qc", "品質管理の基本"], ["k-stat", "統計の入門"]],
    game: [["g-versus", "2人で対戦"], ["g-puzzle", "じっくりパズル"], ["g-race", "レース"], ["g-quiz", "クイズ"], ["g-rhythm", "リズム"], ["g-relax", "のんびり育てる"]],
  },
};

window.GENRES = {
  action:  { label: "アクション", emoji: "⚡" },
  casual:  { label: "カジュアル", emoji: "🎈" },
  timing:  { label: "タイミング", emoji: "⏱️" },
  party:   { label: "パーティー", emoji: "🎉" },
  puzzle:  { label: "パズル",     emoji: "🧩" },
  comedy:  { label: "おバカ",     emoji: "🤪" },
  ai:      { label: "AI活用",     emoji: "🧠", kind: "knowledge" },
  model:   { label: "3Dモデル",   emoji: "🧊", kind: "knowledge" },
};

window.CREATORS = {
  cuichunxue: {
    name: "cuichunxue",
    bio: "「KING」シリーズのミニゲームを量産中。短く・バカバカしく・中毒性高め。",
    avatar: "👑",
    color: "#ffc23d",
    link: "https://github.com/cuichunxue",
  },
};

window.GAMES = [
  {
    id: "cutaway-3d",
    title: "AIで「分解できる3D機械生物」を作る",
    catch: "参考画像1枚から3Dモデルと動画を作る、はじめての手順。",
    desc: "ChatGPTの参考画像1枚から、Claude Code と Three.js で部品ごとに分解できる3Dモデルと動画を作る。ジョブディスクリプション方式の全手順。初級。",
    author: "cuichunxue",
    url: "https://cuichunxue.github.io/Knowledge_site/#/view/cutaway-3d",
    genres: ["ai"],
    devices: ["pc", "mobile"],
    minutes: 60,
    langs: ["日本語"],
    added: "2026-11-07",
    emoji: "🦈",
    colors: ["#7cf0b6", "#14744a"],
    tags: ["Claude Code", "クロード", "ChatGPT", "Three.js", "プロンプト", "初級", "入門", "手順", "勉強会"],
    shot: "assets/shots/know-cutaway.webp",
  },
  {
    id: "octopus-guidebook",
    title: "再現ガイドブック：参考画像1枚から分解できる3Dロボットを作る",
    catch: "別の題材でも同じように作れる、作業順の手引き。",
    desc: "Glass-Dome Octopus の制作（STEP 1〜4）を別の題材でも再現できるようにまとめた手引き。プロンプトの要点、計測と採点、分解の設計の型、テストの落とし穴と対策。中級。",
    author: "cuichunxue",
    url: "https://cuichunxue.github.io/Knowledge_site/#/view/octopus-guidebook",
    genres: ["ai"],
    devices: ["pc", "mobile"],
    minutes: 45,
    langs: ["日本語"],
    added: "2026-11-08",
    emoji: "📗",
    colors: ["#9ff5c9", "#0d3a27"],
    tags: ["Claude Code", "クロード", "Three.js", "プロンプト", "手順書", "マニュアル", "テスト", "中級", "勉強会"],
    shot: "assets/shots/know-guidebook.webp",
  },
  {
    id: "glass-dome-octopus",
    title: "Glass-Dome Octopus — 分解できる3Dロボットタコ",
    catch: "部品をタップして、ロボットタコの中身を見る。",
    desc: "参考画像1枚から Three.js のコードだけで組み立てたロボットタコ。部品をタップして分解、全体分解・再組み立て・スライダーで内部を観察できます（STEP 2〜4 の実践例）。",
    author: "cuichunxue",
    url: "https://cuichunxue.github.io/Knowledge_site/#/view/glass-dome-octopus",
    genres: ["ai"],
    devices: ["pc", "mobile"],
    minutes: 15,
    langs: ["日本語"],
    added: "2026-11-07",
    emoji: "🐙",
    colors: ["#2bff9c", "#0f5c3c"],
    tags: ["たこ", "タコ", "オクトパス", "ロボット", "Three.js", "WebGL", "分解", "アニメーション", "実践例"],
    shot: "assets/shots/know-octopus.webp",
  },
  {
    id: "raijin-x1",
    title: "RAIJIN X1 — ヒューマノイドロボットの3D設計モデル",
    catch: "歩く・走る・踊るロボットを、外からも中からも。",
    desc: "架空の汎用ヒューマノイド。外装・透視・内部の表示切替、待機・歩行・走行・ダンスのモーション、部品・三層の頭脳（知能）・仕様の解説つき。",
    author: "cuichunxue",
    url: "https://cuichunxue.github.io/Knowledge_site/#/view/raijin-x1",
    genres: ["model"],
    devices: ["pc", "mobile"],
    minutes: 10,
    langs: ["日本語"],
    added: "2026-11-13",
    emoji: "🤖",
    colors: ["#ff6a1a", "#2a1a10"],
    tags: ["ライジン", "雷神", "ロボット", "ヒューマノイド", "人型", "WebGL", "メカ設計"],
    shot: "assets/shots/know-x1.webp",
  },
  {
    id: "raijin-gpr-v4",
    title: "RAIJIN GPR-V4 — V4レーシングバイクの3D設計モデル",
    catch: "エンジンの中まで動く、レーシングバイク。",
    desc: "架空のV4レーシングプロトタイプ。外装・透視・内部の表示切替、走行・コーナリング・ウィリーなどのモーションで、サスペンション・操舵・チェーン・エンジン内部が連動。部品と仕様の解説つき。",
    author: "cuichunxue",
    url: "https://cuichunxue.github.io/Knowledge_site/#/view/raijin-gpr-v4",
    genres: ["model"],
    devices: ["pc", "mobile"],
    minutes: 10,
    langs: ["日本語"],
    added: "2026-11-13",
    emoji: "🏍️",
    colors: ["#cdeb14", "#1a2410"],
    tags: ["ライジン", "雷神", "バイク", "オートバイ", "エンジン", "サスペンション", "WebGL", "メカ設計"],
    shot: "assets/shots/know-gpr.webp",
  },
  {
    id: "30-second-panic-king",
    title: "30 SECOND PANIC KING",
    catch: "30秒を信じろ。外したら地獄。",
    desc: "時計が消えた状態で、ぴったり30秒だと思った瞬間に STOP！ バラエティ番組のようなステージで、ライバルたちと体内時計の精度を競う。外せば罰ゲームが待っている。",
    author: "cuichunxue",
    url: "games/30-second-panic-king/index.html",
    genres: ["timing", "party", "comedy"],
    devices: ["pc", "mobile"],
    minutes: 1,
    langs: ["日本語"],
    added: "2026-11-06",
    emoji: "⏱️",
    colors: ["#ff4d6d", "#3a0ca3"],
    how: "30秒だと思ったら、STOP を押すだけ（タップ・クリック・スペースキー）",
    tags: ["30秒", "さんじゅうびょう", "体内時計", "ストップウォッチ", "パニックキング", "みんなで", "一発勝負", "暇つぶし"],
    still: "assets/shots/30-second-panic-king.webp",
    clip: "assets/shots/30-second-panic-king.mp4",
  },
  {
    id: "golden-egg-chase-king",
    title: "Golden Egg Chase King",
    catch: "牧場を駆けて、金のタマゴを集めまくれ！",
    desc: "柵で囲まれた牧場で、次々と生まれるタマゴをタップしてキャッチ。金のタマゴでスコア大幅アップ、連続キャッチでコンボが伸びる。制限時間内にハイスコアを狙おう。",
    author: "cuichunxue",
    url: "games/golden-egg-chase-king/index.html",
    genres: ["action", "casual"],
    devices: ["pc", "mobile"],
    minutes: 1,
    langs: ["日本語"],
    added: "2026-11-05",
    emoji: "🥚",
    colors: ["#ffc928", "#7cc24a"],
    how: "行きたい方向をドラッグ（パソコンは矢印キーでも）。金のタマゴをねらおう",
    tags: ["たまご", "卵", "エッグ", "にわとり", "牧場", "ゴールデンエッグ", "ハイスコア", "暇つぶし"],
    still: "assets/shots/golden-egg-chase-king.webp",
    clip: "assets/shots/golden-egg-chase-king.mp4",
  },
  {
    id: "fart-candle-king",
    title: "Fart Candle King",
    catch: "おならでロウソクを吹き消せ。王になれ。",
    desc: "ためて、ためて……放て！ おならの勢いを調整してロウソクの火を吹き消す、くだらなさ全開のタイミングゲーム。日本語・English・中文の3言語に対応。",
    author: "cuichunxue",
    url: "games/fart-candle-king/index.html",
    genres: ["comedy", "timing", "casual"],
    devices: ["pc", "mobile"],
    minutes: 2,
    langs: ["日本語", "English", "中文"],
    added: "2026-11-04",
    emoji: "🕯️",
    colors: ["#ff5a8f", "#2d1838"],
    how: "ドラッグでねらって、長押しでためて、離すと発射",
    tags: ["おなら", "ろうそく", "ロウソク", "誕生日", "ケーキ", "笑える", "くだらない", "ファート", "キャンドル"],
    still: "assets/shots/fart-candle-king.webp",
    clip: "assets/shots/fart-candle-king.mp4",
  },
];

// サイトから登録された作品に、運営が表紙や検索の言葉を足すとき（community.js は自動生成なので、ここに書く）
window.EXTRAS = {
  "draw-roll-king": {
    still: "assets/shots/draw-roll-king.svg",
    tags: ["ドローアンドロール", "描く", "お絵かき", "設計", "転がす", "車輪"],
  },
};
