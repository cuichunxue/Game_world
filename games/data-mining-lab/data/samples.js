// data/samples.js — サンプルデータ（すべてシード付き乱数で作る架空データ）
import { rng, gauss } from "../js/util.js";

const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** アヤメ風（実在のアヤメのデータの平均・ばらつきを参考に作った架空データ） */
function iris() {
  const r = rng(7);
  const spec = {
    setosa: { m: [5.01, 3.43, 1.46, 0.25], s: [0.35, 0.38, 0.17, 0.11] },
    versicolor: { m: [5.94, 2.77, 4.26, 1.33], s: [0.52, 0.31, 0.47, 0.2] },
    virginica: { m: [6.59, 2.97, 5.55, 2.03], s: [0.64, 0.32, 0.55, 0.27] },
  };
  const rows = [];
  for (const [name, { m, s }] of Object.entries(spec)) {
    for (let i = 0; i < 50; i++) {
      const z = gauss(r), zp = 0.75 * z + 0.66 * gauss(r);
      rows.push({
        "がく片の長さ": r1(clamp(m[0] + s[0] * z, 4, 8)),
        "がく片の幅": r1(clamp(m[1] + s[1] * (0.5 * z + 0.87 * gauss(r)), 2, 4.5)),
        "花びらの長さ": r1(clamp(m[2] + s[2] * zp, 1, 7)),
        "花びらの幅": r1(clamp(m[3] + s[3] * (0.6 * zp + 0.8 * gauss(r)), 0.1, 2.6)),
        "種類": name,
      });
    }
  }
  return { name: "アヤメ", rows, target: "種類", catOrder: { "種類": ["setosa", "versicolor", "virginica"] } };
}

/** タイタニック風（架空の乗客データ。年齢に欠損あり） */
function titanic() {
  const r = rng(42), rows = [];
  for (let i = 0; i < 800; i++) {
    const u = r(), cls = u < 0.24 ? "1等" : u < 0.45 ? "2等" : "3等";
    const female = r() < 0.36;
    let age = clamp(Math.round(30 + 14 * gauss(r)), 1, 75);
    if (r() < 0.08) age = Math.round(1 + r() * 9);
    const fam = Math.min(6, Math.floor(-Math.log(1 - r()) * 0.9));
    const base = { "1等": 85, "2等": 22, "3等": 10 }[cls];
    const fare = Math.round(base * Math.exp(0.45 * gauss(r)) * (1 + 0.15 * fam));
    const port = r() < 0.72 ? "S" : r() < 0.6 ? "C" : "Q";
    let z = -1.3 + 2.6 * (female ? 1 : 0) + { "1等": 1.4, "2等": 0.6, "3等": 0 }[cls] - 0.022 * (age - 30) + (age < 10 ? 1.1 : 0) - 0.3 * Math.max(fam - 2, 0);
    const survived = r() < 1 / (1 + Math.exp(-z)) ? "はい" : "いいえ";
    rows.push({
      "客室クラス": cls,
      "性別": female ? "女性" : "男性",
      "年齢": r() < 0.18 ? null : age,
      "同乗家族数": fam,
      "運賃": fare,
      "乗船港": port,
      "生存": survived,
    });
  }
  return { name: "タイタニック風", rows, target: "生存", catOrder: { "客室クラス": ["1等", "2等", "3等"], "生存": ["いいえ", "はい"] } };
}

/** 家賃（回帰の練習用の架空データ） */
function rent() {
  const r = rng(11), rows = [];
  const areas = ["都心", "下町", "郊外"];
  for (let i = 0; i < 500; i++) {
    const area = areas[Math.floor(r() * 3)];
    const size = Math.round(clamp(18 + Math.abs(gauss(r)) * 22 + r() * 10, 15, 90));
    const age = Math.round(r() * 40);
    const walk = Math.round(clamp(1 + Math.abs(gauss(r)) * 9, 1, 25));
    const floor = 1 + Math.floor(r() * 12);
    const price = 2 + 0.17 * size - 0.06 * age - 0.08 * walk + 0.05 * floor + { "都心": 2.2, "下町": 0.7, "郊外": 0 }[area] + 0.6 * gauss(r);
    rows.push({ "広さ(㎡)": size, "築年数": age, "駅徒歩(分)": walk, "階": floor, "エリア": area, "家賃(万円)": r1(Math.max(2, price)) });
  }
  return { name: "家賃", rows, target: "家賃(万円)", catOrder: { "エリア": areas } };
}

/** 1万行（大量データでの操作確認用。4つの群がある） */
function big() {
  const r = rng(99), rows = [];
  const centers = [[2, 2, 1], [7, 3, 4], [4, 8, 2], [8, 8, 7]];
  for (let i = 0; i < 10000; i++) {
    const g = Math.floor(r() * 4), c = centers[g];
    rows.push({ x: r1(c[0] + gauss(r) * 1.1), y: r1(c[1] + gauss(r) * 1.1), z: r1(c[2] + gauss(r) * 1.5), "スコア": Math.round(clamp(50 + 12 * gauss(r) + g * 5, 0, 100)), "群": "G" + (g + 1) });
  }
  return { name: "1万行データ", rows, target: "群", catOrder: { "群": ["G1", "G2", "G3", "G4"] } };
}

/** 小売の売上（集計・可視化・需要予測の練習用。日付・店舗・カテゴリ・天気・会員・リピートの有無） */
function sales() {
  const r = rng(2024), rows = [];
  const stores = ["渋谷", "新宿", "池袋", "横浜"], storeK = { 渋谷: 1.25, 新宿: 1.15, 池袋: 0.95, 横浜: 0.85 };
  const cats = ["食品", "飲料", "日用品", "雑貨"], price = { 食品: 480, 飲料: 160, 日用品: 650, 雑貨: 1200 };
  const p2 = (n) => String(n).padStart(2, "0");
  for (let i = 0; i < 3000; i++) {
    const doy = Math.floor(r() * 365), dt = new Date(Date.UTC(2024, 0, 1 + doy));
    const m = dt.getUTCMonth() + 1, wd = dt.getUTCDay(), weekend = wd === 0 || wd === 6;
    const temp = r1(16 - 10 * Math.cos(((doy - 15) / 365) * 2 * Math.PI) + 3 * gauss(r));
    const weather = r() < 0.62 ? "晴れ" : r() < 0.7 ? "くもり" : "雨";
    const store = stores[Math.floor(r() * 4)], cat = cats[Math.floor(r() * 4)];
    const member = r() < 0.45 ? "はい" : "いいえ";
    let qty = 1 + Math.floor(-Math.log(1 - r()) * (1.6 * storeK[store] * (weekend ? 1.3 : 1) * (weather === "雨" ? 0.75 : 1)));
    if (cat === "飲料") qty += Math.max(0, Math.round((temp - 20) / 4));
    const unit = Math.round(price[cat] * Math.exp(0.25 * gauss(r)) / 10) * 10;
    const amount = unit * qty;
    const z = -1.2 + (member === "はい" ? 1.5 : 0) + 0.00035 * amount + (weekend ? 0.3 : 0) + (store === "渋谷" ? 0.3 : 0) - (weather === "雨" ? 0.2 : 0);
    rows.push({
      "日付": `2024-${p2(m)}-${p2(dt.getUTCDate())}`, "店舗": store, "カテゴリ": cat, "天気": weather, "気温": temp,
      "単価": unit, "数量": qty, "売上": amount, "会員": member,
      "リピート": r() < 1 / (1 + Math.exp(-z)) ? "はい" : "いいえ",
    });
  }
  rows.sort((a, b) => (a["日付"] < b["日付"] ? -1 : 1));
  return { name: "売上", rows, target: "リピート", catOrder: { "店舗": stores, "カテゴリ": cats, "天気": ["晴れ", "くもり", "雨"], "リピート": ["いいえ", "はい"] }, dateCols: ["日付"] };
}

/** 製造ライン（MT法の練習用）：正常時は項目どうしが連動。異常は「1つずつ見ると範囲内なのに、組み合わせがおかしい」ものを含む */
function factory() {
  const r = rng(315), rows = [];
  const p2 = (n) => String(n).padStart(2, "0");
  const N = 1200;
  for (let i = 0; i < N; i++) {
    const t = new Date(Date.UTC(2024, 2, 1) + i * 30 * 60000);
    const L = gauss(r); // 負荷（隠れた共通要因）
    let rpm = 1500 + 90 * L + 15 * gauss(r);
    let cur = 12 + 1.4 * L + 0.25 * gauss(r);
    let temp = 60 + 3.5 * L + 0.9 * gauss(r);
    let pres = 0.80 + 0.04 * L + 0.012 * gauss(r);
    let vib = 2.0 + 0.25 * L + 0.12 * gauss(r);
    let flow = 30 + 1.8 * L + 0.5 * gauss(r);
    const hum = 45 + 8 * gauss(r); // ノイズ項目（異常と無関係）
    let ok = true;
    if (r() < 0.05) {
      ok = false;
      const kind = Math.floor(r() * 4);
      if (kind === 0) { cur += 1.4 + 1.2 * r(); rpm -= 50; vib += 0.35; }               // 軸受けの抵抗：回転は低いのに電流・振動が高い
      else if (kind === 1) { vib += 0.45 + 0.5 * r(); temp += 2; rpm += 35; }           // 部品の摩耗：振動と温度がじわっと上がる
      else if (kind === 2) { pres -= 0.05 + 0.05 * r(); flow += 2.2; cur -= 0.5; }     // 配管の漏れ：圧力が下がり流量が増える
      else { temp += 3 + 3 * r(); cur -= 1.1; flow -= 1.3; }                              // 冷却不良：温度だけ高く、流量が少ない
    }
    rows.push({
      "日時": `2024-${p2(t.getUTCMonth() + 1)}-${p2(t.getUTCDate())} ${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}`,
      "回転数": Math.round(rpm), "電流": r1(cur * 10) / 10, "温度": r1(temp), "圧力": Math.round(pres * 1000) / 1000,
      "振動": Math.round(vib * 100) / 100, "流量": r1(flow), "湿度": r1(hum), "判定": ok ? "正常" : "異常",
    });
  }
  return { name: "製造ライン", rows, target: "判定", catOrder: { "判定": ["正常", "異常"] }, dateCols: ["日時"] };
}

export const SAMPLES = {
  iris: { label: "アヤメ", emoji: "🌸", desc: "3種類のアヤメの花の大きさ（150行）。分類の入門に。", make: iris },
  titanic: { label: "タイタニック風", emoji: "🚢", desc: "架空の乗客データ（800行）。生き残った人の特徴を探そう。年齢に欠損あり。", make: titanic },
  rent: { label: "家賃", emoji: "🏠", desc: "部屋の条件と家賃（500行）。数値を当てる「回帰」の練習に。", make: rent },
  sales: { label: "売上", emoji: "🛒", desc: "小売店の売上明細（3,000行・2024年）。集計・グラフ・リピート予測の練習に。日付あり。", make: sales },
  factory: { label: "製造ライン", emoji: "🏭", desc: "設備のセンサー値（1,200行）。約5%が異常。MT法などの異常検知の練習に。", make: factory },
  big: { label: "1万行データ", emoji: "🗻", desc: "4つの群を持つ大きめのデータ（10,000行）。動きの軽さを体験。", make: big },
};

const cache = new Map();
/** 列の型を推定してデータ形式 { columns, rows, target } に変換 */
export function loadSample(key) {
  if (!cache.has(key)) {
    const s = SAMPLES[key].make();
    const names = Object.keys(s.rows[0]);
    const columns = names.map((name) => {
      const isNum = s.rows.every((row) => row[name] == null || typeof row[name] === "number");
      if (s.dateCols?.includes(name)) return { name, type: "cat", date: true, ignore: true, values: [...new Set(s.rows.map((row) => row[name]))].sort() };
      return isNum ? { name, type: "num" } : { name, type: "cat", values: s.catOrder?.[name] || [...new Set(s.rows.map((row) => row[name]))].filter((v) => v != null).sort() };
    });
    cache.set(key, { name: s.name, columns, rows: s.rows, target: s.target });
  }
  return cache.get(key);
}
