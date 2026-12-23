/*
 * TOOL WORLD ／ GAME WORLD — 作品カタログ（ツールとゲーム共通）
 * ---------------------------------------------
 * 新しいツール・ゲームを追加するときは、下の GAMES に 1 件追加してください。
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
 * tasks     : （ツールのみ・任意）できること。start は開き方（ツール側の #start= に渡す）
 * updates   : （任意）最近よくなったところ
 *
 * ジャンル（genres）がすべて kind:"tool" ならツール（トップページ）、それ以外はゲーム（games/）に並びます。
 */

// サイト設定：登録フォームの送信先リポジトリ（owner/repo）
window.SITE = {
  repo: "cuichunxue/Game_world",
  reviewDays: 3, // 審査の目安（日）。Actions のリポジトリ変数 REVIEW_DAYS も同じ値に
  // プレイ数の集計（無料カウンター API「Abacus」）。namespace はサイトごとに固有の名前にする
  stats: { provider: "abacus", namespace: "cuichunxue-game-world" },
  // 「次にほしいもの」の投票。左がカウンターのキー（公開後は変えない）、右が表示名
  wishes: {
    tool: [["t-pdf", "PDFをまとめる・分ける"], ["t-image", "画像をまとめて小さくする"], ["t-proof", "文章の表記ゆれを直す"], ["t-schedule", "みんなの予定を合わせる"], ["t-minutes", "会議のメモを整える"], ["t-quote", "見積もりを計算する"]],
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
  data:    { label: "データ・表計算", emoji: "📊", kind: "tool" },
  text:    { label: "文章・変換",     emoji: "📝", kind: "tool" },
  image:   { label: "画像・デザイン", emoji: "🖼️", kind: "tool" },
  calc:    { label: "計算",           emoji: "🧮", kind: "tool" },
  time:    { label: "時間・予定",     emoji: "🗓️", kind: "tool" },
  dev:     { label: "開発",           emoji: "🛠️", kind: "tool" },
  learn:   { label: "学習",           emoji: "🎓", kind: "tool" },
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
    id: "data-mining-lab",
    title: "データ発見ラボ",
    catch: "Excel の表を貼るだけで、原因と変化を文章で教えてくれる。",
    desc: "ブロックを線でつなぐだけでデータ分析ができる、ビジュアルプログラミング型のデータマイニングツール。集計・ピボット・列の計算、棒/折れ線グラフ、ランダムフォレストなどの機械学習とROC・重要度、MT法による異常検知まで、Excel からコピーした表の貼り付けや手元のCSV（Shift_JIS可）でそのまま使える。結果はCSV/PNGで書き出し可能。表・グラフ・機械学習モデルが選択に連動して光り、スライダーを動かすと結果が即座に変わる。ガイドツアーと用語解説付きで、分析が本業でない人でも迷わず使える。データはブラウザの外に送信されない。",
    author: "cuichunxue",
    url: "games/data-mining-lab/index.html",
    genres: ["data", "learn"],
    devices: ["pc"],
    minutes: 15,
    langs: ["日本語"],
    added: "2026-12-11",
    emoji: "🧪",
    colors: ["#2bb3a3", "#3a3f8f"],
    tags: ["エクセル", "Excel", "CSV", "表", "集計", "ピボット", "グラフ", "不良", "品質管理", "原因", "要因分析", "分析", "売上", "日報", "統計", "機械学習", "予測", "異常検知", "MT法", "レポート", "報告書", "データマイニング"],
    paste: true, // 一覧ページの貼り付け欄から表を受け取れる（sessionStorage の gw:handoff）
    tasks: [
      { start: "causes", shot: "assets/shots/lab-causes.webp", title: "不良やミスの原因をさがす", out: "「どのラインが、何と関係して悪いか」を文章で", tags: ["ふりょう", "げんいん", "不良率", "NG", "要因", "品質"] },
      { start: "trend", shot: "assets/shots/lab-trend.webp", title: "いつから変わったかを知る", out: "売上や不良の推移グラフと、変わった時期", tags: ["すいい", "へんか", "推移", "時系列", "月別", "いつから", "下がった"] },
      { start: "group", shot: "assets/shots/lab-group.webp", title: "グループごとに集計する", out: "部門別・商品別などの集計表", tags: ["しゅうけい", "ピボット", "合計", "平均", "集計表"] },
      { start: "outlier", shot: "assets/shots/lab-outlier.webp", title: "いつもと違うデータを見つける", out: "異常な行と、その理由（MT法）", tags: ["いじょう", "異常", "外れ値", "検査", "設備"] },
      { start: "report", shot: "assets/shots/lab-report.webp", title: "報告書を1枚にまとめる", out: "結論と根拠のグラフが入った、印刷できる1枚", tags: ["ほうこくしょ", "レポート", "PDF", "印刷", "上司"] },
      { start: "tour", title: "使い方を3分で覚える", out: "画面の案内にそって、さわりながら", tags: ["ガイド", "はじめて", "使い方", "入門"] },
    ],
    updates: [
      { date: "2026-12-22", text: "不良数と生産数があれば、不良率で比べるようになりました" },
      { date: "2026-12-22", text: "「いつから変わったか」を文章で出すようになりました" },
      { date: "2026-12-22", text: "結合セルや小計のある Excel の表も、そのまま貼れるようになりました" },
    ],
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
