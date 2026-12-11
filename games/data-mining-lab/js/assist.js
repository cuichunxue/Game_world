// assist.js — 利用者の流れ（ジャーニー）を短くする補助機能
//  ・次のおすすめ：各パネルから「次につなぐウィジェット」を1クリックで追加・接続・表示（初心者の「次に何をつなぐ？」を解消）
//  ・CSV 取り込み：キャンバスへのドロップ／入口ボタンから File＋Data Table を自動で組む（文字コード自動判定）
//  ・リンク共有：ワークフローを URL に入れて共有（講師→受講者）。CSV の中身や編集値は含めない（プライバシー）
//  ・チャレンジのスターター：必要なウィジェットだけ置いた状態から始められる
import { engine } from "./engine.js";
import { decodeCSV } from "./csv.js";

/** ウィジェットごとの「次のおすすめ」 */
const DATA_NEXT = [
  { type: "table", why: "表で中身を見る" },
  { type: "groupby", why: "グループごとに集計する" },
  { type: "barchart", why: "棒グラフにする" },
  { type: "scatter", why: "2つの列の関係を見る" },
  { type: "rf", why: "予測モデルを作る", needTarget: true },
  { type: "distributions", why: "値の分布を見る" },
  { type: "insights", why: "気づきを自動で探す" },
];
const VIZ_NEXT = [{ type: "table", why: "選んだ行だけを表に出す", toPort: "Data" }];
export const SUGGEST = {
  sample: DATA_NEXT, file: DATA_NEXT, selectcols: DATA_NEXT, preprocess: DATA_NEXT, featstats: DATA_NEXT, sampler: DATA_NEXT,
  selectrows: DATA_NEXT, formula: DATA_NEXT,
  groupby: [{ type: "barchart", why: "集計をグラフにする" }, { type: "table", why: "表で見る" }],
  barchart: VIZ_NEXT,
  table: [{ type: "scatter", why: "グラフにする" }, { type: "distributions", why: "分布を見る" }, { type: "boxplot", why: "グループで比べる" }],
  scatter: VIZ_NEXT, distributions: VIZ_NEXT, boxplot: VIZ_NEXT,
  mt: [{ type: "table", why: "異常度（MD）付きの表を見る" }, { type: "boxplot", why: "正常と異常で比べる" }, { type: "groupby", why: "判定ごとに集計する" }],
  kmeans: [{ type: "scatter", why: "クラスタを色分けで見る" }, { type: "table", why: "表で見る" }],
  knn: modelNext(), logreg: modelNext(), tree: modelNext(), linreg: modelNext(), rf: modelNext(), nb: modelNext(),
  testscore: [{ type: "roc", why: "ROC 曲線としきい値" }, { type: "confusion", why: "どこで間違えたか見る" }, { type: "compare", why: "モデルを比べる" }],
  predictions: [{ type: "confusion", why: "どこで間違えたか見る" }, { type: "roc", why: "ROC 曲線としきい値" }],
  confusion: [{ type: "table", why: "間違えた行を表に出す", toPort: "Data" }],
};
function modelNext() {
  return [{ type: "testscore", why: "成績（正解率）を測る" }, { type: "importance", why: "効いている列を調べる" }, { type: "whatif", why: "もしもを試す" }, { type: "predictions", why: "1件ずつの予測を見る" }];
}

const dataSource = (id) => engine.links.find((l) => l.to === id && l.toPort === "Data");
const downstream = (id, type) => engine.links.filter((l) => l.from === id).map((l) => engine.get(l.to)).find((n) => n?.type === type);

/** おすすめの一覧（すでにつながっているものは「開く」になる） */
export function suggestionsFor(node) {
  const list = SUGGEST[node.type] || [];
  const target = node.outputs?.Data?.target ?? node.inputs?.Data?.target;
  return list.filter((s) => !s.needTarget || target).map((s) => ({ ...s, existing: downstream(node.id, s.type) || null }))
    .sort((a, b) => !!a.existing - !!b.existing).slice(0, 4); // まだつないでいないものを先に
}

/** from の右隣に type を置いてつなぐ（モデルなら同じデータ元も Data につなぐ）。追加／再利用したノードを返す */
export function connectNew(from, type, freeSpot, toPort) {
  const ex = downstream(from.id, type);
  if (ex) return ex;
  const isModel = from.def.outputs.some((o) => o.type === "Model");
  const src = dataSource(from.id);
  // モデル → Test & Score：同じデータの Test & Score があれば、そこへモデルを足して比べる
  if (isModel && src && type === "testscore") {
    const ts = [...engine.nodes.values()].find((n) => n.type === "testscore" && dataSource(n.id)?.from === src.from);
    if (ts && engine.checkLink(from.id, "Model", ts.id, "Model").ok) { engine.addLink(from.id, "Model", ts.id, "Model"); return ts; }
  }
  const p = freeSpot(from);
  const n = engine.addNode(type, p.x, p.y, {}, { silent: true });
  const pairs = [];
  for (const op of from.def.outputs) for (const ip of n.def.inputs) pairs.push([op, ip, toPort ? (ip.name === toPort ? 0 : 2) : op.type === ip.type ? 0 : 1]);
  pairs.sort((a, b) => a[2] - b[2]);
  for (const [op, ip] of pairs) {
    if (engine.links.some((l) => l.to === n.id && l.toPort === ip.name)) continue;
    if (engine.links.some((l) => l.from === from.id && l.fromPort === op.name && l.to === n.id)) continue;
    if (engine.checkLink(from.id, op.name, n.id, ip.name).ok) { engine.addLink(from.id, op.name, n.id, ip.name, { silent: true }); if (!ip.multi) break; }
  }
  if (src && n.def.inputs.some((i) => i.name === "Data") && !engine.links.some((l) => l.to === n.id && l.toPort === "Data"))
    engine.addLink(src.from, src.fromPort, n.id, "Data", { silent: true });
  engine.commit();
  return n;
}

/** CSV ファイル → File＋Data Table を自動で組み立てる。JSON ならワークフローとして返す */
export async function readDropped(file) {
  const buf = await file.arrayBuffer();
  if (/\.json$/i.test(file.name)) return { kind: "workflow", state: JSON.parse(new TextDecoder().decode(buf)) };
  if (file.size > 30e6) throw new Error("ファイルが大きすぎます（30MB まで）。");
  const { text, encoding } = decodeCSV(buf);
  return { kind: "csv", buf, text, encoding, name: file.name };
}
export function buildCSV({ buf, text, encoding, name }, at) {
  const f = engine.addNode("file", at.x, at.y, { $text: text, fileName: name, encoding }, { silent: true });
  f.state.buf = buf;
  const t = engine.addNode("table", at.x + 170, at.y - 60, {}, { silent: true });
  const d = engine.addNode("distributions", at.x + 170, at.y + 70, {}, { silent: true });
  engine.addLink(f.id, "Data", t.id, "Data", { silent: true });
  engine.addLink(f.id, "Data", d.id, "Data", { silent: true });
  engine.commit();
  return { file: f, table: t };
}

/* ---------- リンク共有 ---------- */
const b64 = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** 共有用の状態（CSV の中身と、CSV の行への編集は含めない） */
export function shareState() {
  const s = engine.serialize();
  const fileNums = new Set();
  for (const w of s.widgets) if (w.type === "file") { fileNums.add(+w.id.slice(1)); w.params.$text = null; }
  const edits = {};
  for (const [id, v] of Object.entries(s.edits || {})) if (!fileNums.has(Math.floor(+id / 1e7))) edits[id] = v;
  s.edits = edits;
  return { state: s, hasFile: fileNums.size > 0 };
}
export async function encodeState(state) {
  const raw = new TextEncoder().encode(JSON.stringify(state));
  if (typeof CompressionStream === "function") {
    try {
      const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
      return "z" + b64(z);
    } catch { /* 下へ */ }
  }
  return "j" + b64(raw);
}
export async function decodeState(code) {
  const bytes = unb64(code.slice(1));
  if (code[0] === "z") {
    const out = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    return JSON.parse(new TextDecoder().decode(out));
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

/* ---------- チャレンジのスターター（必要な部品だけ置く。つなぐのは自分で） ---------- */
const W = (id, type, x, y, params = {}) => ({ id, type, x, y, params });
const L = (from, fromPort, to, toPort) => ({ from, fromPort, to, toPort });
export const STARTERS = {
  iris: { widgets: [W("n1", "sample", 40, 160, { dataset: "iris" }), W("n2", "knn", 260, 60), W("n3", "testscore", 480, 160)], links: [] },
  titanic: { widgets: [W("n1", "sample", 40, 120, { dataset: "titanic" }), W("n2", "tree", 280, 120)], links: [] },
  rent: { widgets: [W("n1", "sample", 40, 160, { dataset: "rent" }), W("n2", "linreg", 260, 60), W("n3", "testscore", 480, 160)], links: [] },
  cluster: { widgets: [W("n1", "sample", 40, 120, { dataset: "iris" }), W("n2", "kmeans", 280, 120, { k: 3 })], links: [] },
  miss: {
    widgets: [W("n1", "sample", 40, 160, { dataset: "iris" }), W("n2", "knn", 240, 60), W("n3", "testscore", 440, 160), W("n4", "table", 240, 280), W("n5", "confusion", 640, 160)],
    links: [L("n1", "Data", "n2", "Data"), L("n1", "Data", "n3", "Data"), L("n2", "Model", "n3", "Model"), L("n1", "Data", "n4", "Data")],
  },
  whatif: { widgets: [W("n1", "sample", 40, 160, { dataset: "iris" }), W("n2", "tree", 260, 60), W("n3", "whatif", 480, 160)], links: [L("n1", "Data", "n2", "Data")] },
  big: { widgets: [W("n1", "sample", 40, 120, { dataset: "big" }), W("n2", "scatter", 280, 120)], links: [] },
};
