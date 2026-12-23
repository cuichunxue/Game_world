// main.js — 起動・画面の組み立て（WF-01 左にパレット、中央にキャンバス）
import "./widgets/file.js";
import "./widgets/sample.js";
import "./widgets/table.js";
import "./widgets/selectcols.js";
import "./widgets/sampler.js";
import "./widgets/preprocess.js";
import "./widgets/featstats.js";
import "./widgets/selectrows.js";
import "./widgets/formula.js";
import "./widgets/groupby.js";
import "./widgets/distributions.js";
import "./widgets/scatter.js";
import "./widgets/boxplot.js";
import "./widgets/heatmap.js";
import "./widgets/barchart.js";
import "./widgets/knn.js";
import "./widgets/logreg.js";
import "./widgets/tree.js";
import "./widgets/linreg.js";
import "./widgets/forest.js";
import "./widgets/nb.js";
import "./widgets/kmeans.js";
import "./widgets/testscore.js";
import "./widgets/confusion.js";
import "./widgets/predictions.js";
import "./widgets/compare.js";
import "./widgets/roc.js";
import "./widgets/whatif.js";
import "./widgets/insights.js";
import "./widgets/importance.js";
import "./widgets/mt.js";

import { allDefs, CATEGORIES, PORT_TYPES } from "./registry.js";
import { engine } from "./engine.js";
import { createCanvas } from "./canvas.js";
import { initPanels, openPanel, closeAllPanels, floatWindow } from "./panel.js";
import { bus, store, setMode, invertSelection, clearSelection, clearFilter, saveGroup, removeGroup, select } from "./store.js";
import { $, h, esc, fmt, toast, lsGet, lsSet, download, debounce, shapeSVG, pal } from "./util.js";
import { numValues, mean } from "./ml/stats.js";
import { startTour } from "./tour.js";
import { openReport } from "./reportui.js";
import { dailyReportSample } from "./trial.js";
import { connectNew, readDropped, buildCSV, shareState, encodeState, decodeState } from "./assist.js";
import { glossaryList } from "./glossary.js";

const SAVE_KEY = "dml:workflow";

/* ---------- テーマ（ダークモード対応） ---------- */
const theme = lsGet("dml:theme", null);
if (theme) document.documentElement.dataset.theme = theme;
$("#themeBtn").addEventListener("click", () => {
  const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  lsSet("dml:theme", next);
  bus.emit("theme");
});

/* ---------- パレット ---------- */
const palette = $("#palette");
function renderPalette(q = "") {
  const defs = allDefs();
  const list = $("#palList");
  list.innerHTML = "";
  for (const cat of CATEGORIES) {
    const items = defs.filter((d) => d.category === cat.id && (!q || (d.name + d.desc).toLowerCase().includes(q.toLowerCase())));
    if (!items.length) continue;
    list.append(h("h2", { class: "pal-cat", style: { "--cat": cat.color } }, cat.label),
      h("div", { class: "pal-grid" }, ...items.map((d) => h("button", {
        type: "button", class: "pal-item", draggable: "true", "data-type": d.type, style: { "--cat": cat.color },
        title: `${d.desc}\n入力：${d.inputs.map((p) => p.type).join("・") || "なし"}　出力：${d.outputs.map((p) => p.type).join("・") || "なし"}`,
        "aria-label": `${d.name}を追加。${d.desc}`,
      }, h("span", { class: "pi-icon", "aria-hidden": "true" }, d.icon), h("span", { class: "pi-name" }, d.name), h("span", { class: "pi-desc" }, d.desc.split(/[。．]/)[0])))));
  }
}
renderPalette();
$("#palSearch").addEventListener("input", (e) => renderPalette(e.target.value));
palette.addEventListener("dragstart", (e) => {
  const it = e.target.closest(".pal-item");
  if (!it) return;
  e.dataTransfer.setData("application/x-widget", it.dataset.type);
  e.dataTransfer.effectAllowed = "copy";
});
palette.addEventListener("click", (e) => {
  const it = e.target.closest(".pal-item");
  if (!it) return;
  const sel = canvas.selected?.kind === "node" ? engine.get(canvas.selected.id) : null;
  const p = canvas.freeSpot(sel);
  const n = engine.addNode(it.dataset.type, p.x, p.y);
  canvas.select({ kind: "node", id: n.id });
  // 選んでいたウィジェットから自動でつなぐ（つなげるときだけ）
  if (sel) for (const op of sel.def.outputs) for (const ip of n.def.inputs) {
    if (engine.links.some((l) => l.to === n.id && l.toPort === ip.name)) continue;
    if (engine.checkLink(sel.id, op.name, n.id, ip.name).ok) { engine.addLink(sel.id, op.name, n.id, ip.name); break; }
  }
  canvas.nodeEl(n.id)?.focus();
});
$("#legend").innerHTML = Object.entries(PORT_TYPES).map(([k, t]) => `<span title="${esc(t.ja)}">${shapeSVG(t.shape, t.color, 11)}${k}</span>`).join("");
$("#palToggle").addEventListener("click", () => document.body.classList.toggle("pal-open"));

/* ---------- キャンバスとパネル ---------- */
initPanels($("#panels"));
const canvas = createCanvas($("#canvas"), { onOpen: (n) => { openPanel(n); document.body.classList.remove("pal-open"); }, onFiles: (files) => importFiles(files) });
// 入口の4ルート
const csvInput = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", class: "sr-only", tabindex: "-1" });
document.body.append(csvInput);
csvInput.addEventListener("change", () => { importFiles(csvInput.files); csvInput.value = ""; });
canvas.emptyEl.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]")?.dataset.act;
  if (act === "demo") loadDemo();
  if (act === "tour") startTour(true, 1);
  if (act === "csv") csvInput.click();
  if (act === "paste") openPasteBox();
});

/* ---------- 目的から始める（ツール一覧の #start=… から開かれる） ---------- */
const START = {
  causes: { title: "不良やミスの原因をさがす", lead: "良い・悪いの列や、不良数の列がある表を用意してください。" },
  trend: { title: "いつから変わったかを知る", lead: "日付や月の列がある表を用意してください。", type: "barchart" },
  group: { title: "グループごとに集計する", lead: "", type: "groupby" },
  outlier: { title: "いつもと違うデータを見つける", lead: "測定値など、数値の列が 2 つ以上ある表を用意してください。", sample: "factory", type: "mt" },
  report: { title: "報告書を1枚にまとめる", lead: "" },
};
/** ツール一覧の貼り付け欄から渡された表（このタブの中だけで受け渡し、受け取ったら消す） */
function takeHandoff() {
  try { const t = sessionStorage.getItem("gw:handoff"); sessionStorage.removeItem("gw:handoff"); return t; } catch { return null; }
}

/* ---------- 貼り付けで取り込む（Excel でコピーした範囲＝タブ区切り） ---------- */
const looksTabular = (t) => { const lines = t.trim().slice(0, 5000).split(/\r?\n/); return lines.length >= 2 && lines.slice(0, 10).filter((l) => /\t|,/.test(l)).length >= Math.min(2, lines.length - 1); };
/** 読み込んだ直後：表と「気づき」を重ならないように並べて開く（狭い画面では「気づき」だけ） */
function openImported({ file, table, insights }, main = insights) {
  setTimeout(() => {
    canvas.fit();
    if (file.status === "error") return openPanel(file);
    const left = $("#canvas").getBoundingClientRect().left + 8, room = innerWidth - left - 8;
    if (room < 760) return openPanel(main);
    const w = Math.floor((room - 10) / 2), hgt = Math.max(320, Math.min(500, Math.round(innerHeight * 0.56))), y = innerHeight - hgt - 8;
    openPanel(table, { x: left, y, w, h: hgt });
    openPanel(main, { x: left + w + 10, y, w, h: hgt });
    canvas.reveal(y);
  }, 80);
}
/** 読み込み結果の通知。表題や合計の行を除いたときは必ず知らせる */
function importedToast(file, lead) {
  setTimeout(() => {
    if (file.status === "error") return toast(file.message, { type: "error" });
    const n = file.outputs?.Data?.rows.length ?? 0, did = file.state.tidy || [];
    if (file.state.noHead) return toast(`${lead}を読み込みましたが、1行目が数値だけです。見出しのない表なら、File のパネルで「1行目もデータとして読む」を押してください。`, { type: "warn", ms: 9000 });
    toast(`${lead}（${n.toLocaleString()}行）を読み込みました。${did.length ? `${did[0]}${did.length > 1 ? `ほか ${did.length - 1}件の調整をしました。` : ""}内容の確認と、元のまま読む切り替えは File のパネルでできます。` : "翌月のデータは File のパネルに貼り付け直すと、同じ分析で計算し直せます。"}`, { ms: did.length ? 8000 : 5200 });
  }, 120);
}
const pasteName = () => `貼り付け ${new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}`;
function importText(text, at, goal, name = pasteName()) {
  if (!looksTabular(text)) { toast("表として読み取れませんでした。見出し行を含めて 2 行以上・2 列以上の範囲をコピーしてください。", { type: "error", ms: 4800 }); return false; }
  const made = buildCSV({ text, encoding: "UTF-8", name }, at || canvas.freeSpot());
  const main = goalNode(made.file, goal);
  // 変化を知りたいときは、文章（気づき）とグラフを並べる。それ以外は表と結果を並べる
  openImported(goal === "trend" ? { ...made, table: made.insights } : made, main || made.insights);
  if (!name.startsWith("見本")) importedToast(made.file, "貼り付けた表");
  if (goal === "report") setTimeout(() => { if (made.file.status !== "error") openReport(); }, 700);
  return true;
}
/** 目的に合うウィジェットを読み込んだ表につなぐ（「気づき」で足りる目的では何も足さない） */
function goalNode(src, goal) {
  const type = START[goal]?.type;
  if (!type || src.status === "error") return null;
  const n = engine.get(connectNew(src, type, canvas.freeSpot).id);
  // 集計は「全体で 1 行」から始まるので、最初の分類の列（2〜30 種類）でまとめておく
  if (type === "groupby") setTimeout(() => {
    const cat = src.outputs?.Data?.columns.find((c) => c.type === "cat" && !c.date && !c.ignore && c.values?.length >= 2 && c.values.length <= 30);
    if (cat && !n.params.keys.length) engine.setParams(n.id, { keys: [cat.name] });
  }, 60);
  return n;
}
/** 入口の「Excel から貼り付け」：貼り付け先の枠を出す。goal があれば、その目的の結果まで開く */
function openPasteBox(goal) {
  const st = START[goal];
  const ta = h("textarea", { class: "paste-box tall", rows: 8, "aria-label": "表を貼り付ける欄", placeholder: "Excel で表の範囲（見出し行も含めて）を選んでコピーし、ここで Ctrl+V（Mac は ⌘+V）" });
  const go = h("button", { type: "button", class: "btn primary" }, "読み込む");
  const trial = st ? h("button", { type: "button", class: "btn" }, "見本のデータで試す") : "";
  const body = h("div", { class: "pn-body paste-win" },
    h("p", {}, (st ? st.lead : "") + "見出し行を含めて範囲をコピーし、下の枠に貼り付けると、すぐに読み込みます。Google スプレッドシートや Web ページの表、CSV のテキストも使えます。"),
    ta, h("div", { class: "row-end" }, trial, go),
    h("p", { class: "pn-note" }, "🔒 貼り付けたデータはこのブラウザの中だけで処理し、外部には送信されません。"));
  const w = floatWindow(st ? `📋 ${st.title}` : "📋 Excel から貼り付け", body, { width: 560, height: 400 });
  const take = (text) => { if (importText(text, undefined, goal)) w.close(); };
  if (st) trial.addEventListener("click", () => { w.close(); startSample(goal); });
  ta.addEventListener("paste", (e) => { const t = e.clipboardData?.getData("text/plain"); if (t) { e.preventDefault(); ta.value = t; take(t); } });
  go.addEventListener("click", () => take(ta.value));
  setTimeout(() => ta.focus(), 30);
}
/** 見本のデータで、その目的の結果まで一気に開く。異常検知だけは、設備データの見本を使う */
function startSample(goal) {
  closeAllPanels();
  const { sample, title } = START[goal];
  if (sample) {
    const p = canvas.freeSpot();
    const src = engine.addNode("sample", p.x, p.y, { dataset: sample }), n = goalNode(src, goal);
    setTimeout(() => { canvas.fit(); openPanel(n); }, 120);
  } else importText(dailyReportSample(), undefined, goal, "見本：製造日報（架空）");
  setTimeout(() => toast(`見本のデータ（架空）で「${title}」を開きました。自分の表は、いつでも Ctrl+V で貼り付けられます。`, { ms: 5200 }), 150);
}
// 画面のどこでも（入力欄の外で）Ctrl+V → 表なら読み込む
document.addEventListener("paste", (e) => {
  if (e.target.closest?.("input, select, textarea, [contenteditable]")) return;
  if (document.querySelector("dialog[open]")) return;
  const t = e.clipboardData?.getData("text/plain");
  if (!t || !looksTabular(t)) return;
  e.preventDefault();
  importText(t);
});

/** CSV／JSON の取り込み（ドロップ・入口ボタン） */
async function importFiles(files, at) {
  const f = files?.[0];
  if (!f) return;
  try {
    const r = await readDropped(f);
    if (r.kind === "workflow") {
      if (!Array.isArray(r.state.widgets) || !Array.isArray(r.state.links)) throw new Error("ワークフローの JSON ファイルではないようです。");
      if (engine.nodes.size && !confirm(`今のキャンバスを「${f.name}」に置き換えますか？（Ctrl+Z で戻せます）`)) return;
      closeAllPanels(); engine.clear(); engine.load(r.state);
      setTimeout(() => canvas.fit(), 50);
      return toast(`「${f.name}」を読み込みました。`);
    }
    const made = buildCSV(r, at || canvas.freeSpot());
    openImported(made);
    importedToast(made.file, `「${f.name}」${r.encoding === "Shift_JIS" ? "の日本語 CSV" : ""}`);
  } catch (err) { toast(err.message || "ファイルを読み込めませんでした。", { type: "error" }); }
}

/** パネルの「次はこれ →」：追加して自動でつなぎ、開く */
bus.on("suggest", ({ node, type, toPort }) => {
  const n = connectNew(node, type, canvas.freeSpot, toPort);
  canvas.select({ kind: "node", id: n.id });
  setTimeout(() => openPanel(engine.get(n.id)), 30);
});

/* ---------- 上部バー：選択状況・モード・グループ・絞り込み ---------- */
function renderStatus() {
  const u = store.universe, n = store.selected.size;
  $("#selStatus").innerHTML = n ? `<b>${(u?.ids.length ?? n).toLocaleString()}件中 ${n.toLocaleString()}件</b>を選択中` : "選択なし";
  $("#selClear").hidden = !n;
  const g = $(".tb-group.sel"); g.classList.toggle("no-sel", !n); g.classList.toggle("no-groups", !store.groups.length);
  const f = store.filter;
  $("#filterChip").hidden = !f;
  if (f) $("#filterChip .fc-label").textContent = `🔎 ${f.label}（${f.ids.size.toLocaleString()}件）`;
}
bus.on("selection", renderStatus);
bus.on("filter", renderStatus);
renderStatus();
$("#selClear").addEventListener("click", () => clearSelection());
$("#filterChip .fc-x").addEventListener("click", () => clearFilter());
$("#selMode").addEventListener("change", (e) => setMode(e.target.value));
bus.on("mode", (m) => { const r = document.querySelector(`#selMode input[value="${m}"]`); if (r) r.checked = true; });
$("#invertBtn").addEventListener("click", () => { if (!store.universe) return toast("先にグラフや表でデータを選んでください。", { type: "warn" }); invertSelection(); });
$("#groupSave").addEventListener("click", () => {
  if (!store.selected.size) return toast("グループにするデータを、先にグラフや表で選んでください。", { type: "warn" });
  const name = `グループ${String.fromCharCode(65 + store.groups.length % 26)}`;
  saveGroup(name);
  toast(`選んだ ${store.selected.size}件を「${name}」として保存しました。`);
  renderGroups();
});
function renderGroups() {
  $("#groupCount").textContent = store.groups.length ? store.groups.length : "";
  renderStatus();
}
$("#groupBtn").addEventListener("click", () => openGroups());
function openGroups() {
  const body = h("div", { class: "pn-body scroll" });
  const draw = () => {
    if (!store.groups.length) { body.innerHTML = `<div class="pn-empty"><span>🎨</span><p>グラフや表でデータを選び、上の「＋グループ保存」を押すと、<br>名前と色を付けて保存し、グループごとの統計を比べられます。</p></div>`; return; }
    const d = store.groups.find((g) => g.data)?.data;
    const nums = d ? d.columns.filter((c) => c.type === "num").map((c) => c.name) : [];
    const stats = (g, col) => mean(numValues(d.rows.filter((r) => g.ids.has(r._id)), col));
    body.innerHTML = `<ul class="groups">${store.groups.map((g, i) => `<li><i style="background:${g.color}"></i><input value="${esc(g.name)}" data-rename="${i}" aria-label="グループ名"><span>${g.ids.size}件</span><button type="button" class="mini-btn" data-sel="${i}">選択</button><button type="button" class="mini-btn" data-del="${i}" aria-label="削除">✕</button></li>`).join("")}</ul>
      ${d && nums.length ? `<h4>グループごとの平均</h4><div class="mini-table"><table class="gcmp"><thead><tr><th>列</th>${store.groups.map((g) => `<th><i class="sw" style="background:${g.color}"></i>${esc(g.name)}</th>`).join("")}<th>全体</th></tr></thead><tbody>${nums.map((c) => {
        const all = mean(numValues(d.rows, c)), vals = store.groups.map((g) => stats(g, c)), mx = Math.max(...vals.map(Math.abs), Math.abs(all), 1e-9);
        return `<tr><td>${esc(c)}</td>${vals.map((v, i) => `<td><span class="cbar" style="width:${(Math.abs(v) / mx) * 50}px;background:${store.groups[i].color}"></span>${fmt(v)}</td>`).join("")}<td>${fmt(all)}</td></tr>`;
      }).join("")}</tbody></table></div>` : ""}
      ${d?.target && d.columns.find((c) => c.name === d.target)?.type === "cat" ? `<h4>「${esc(d.target)}」の内訳</h4>${store.groups.map((g) => { const rs = d.rows.filter((r) => g.ids.has(r._id)); const vs = d.columns.find((c) => c.name === d.target).values; return `<div class="imp-row"><span><i class="sw" style="background:${g.color}"></i>${esc(g.name)}</span><span class="stack">${vs.map((v, k) => { const n = rs.filter((r) => r[d.target] === v).length; return n ? `<i style="flex:${n};background:${pal(k)}" title="${esc(v)} ${n}件">${esc(v)} ${n}</i>` : ""; }).join("")}</span></div>`; }).join("")}` : ""}`;
  };
  body.addEventListener("click", (e) => {
    const s = e.target.closest("[data-sel]"), del = e.target.closest("[data-del]");
    if (s) { const g = store.groups[+s.dataset.sel]; select([...g.ids], { mode: "new", source: "group", data: g.data }); }
    if (del) { removeGroup(+del.dataset.del); draw(); renderGroups(); }
  });
  body.addEventListener("change", (e) => { const i = e.target.dataset.rename; if (i != null) { store.groups[+i].name = e.target.value; bus.emit("groups"); } });
  draw();
  floatWindow("グループ比較", body, { width: 620, height: 440 });
}

/* ---------- 取り消し・保存・読み込み ---------- */
function syncHistory() { $("#undoBtn").disabled = !engine.canUndo(); $("#redoBtn").disabled = !engine.canRedo(); }
bus.on("history", syncHistory);
$("#undoBtn").addEventListener("click", () => engine.undo());
$("#redoBtn").addEventListener("click", () => engine.redo());
$("#newBtn").addEventListener("click", () => {
  if (engine.nodes.size && !confirm("キャンバスを空にしますか？（取り消し Ctrl+Z で戻せます）")) return;
  closeAllPanels();
  engine.clear();
});
$("#saveBtn").addEventListener("click", saveJSON);
// リンクで共有（講師→受講者など）。CSV の中身と、その編集値は含めない
$("#reportBtn").addEventListener("click", openReport);
bus.on("report", openReport);
$("#shareBtn").addEventListener("click", async () => {
  if (!engine.nodes.size) return toast("共有するワークフローがありません。", { type: "warn" });
  const { state, hasFile } = shareState();
  const url = `${location.origin}${location.pathname}#wf=${await encodeState(state)}`;
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch { /* 下で表示 */ }
  if (!copied) prompt("このリンクをコピーして共有してください", url);
  else toast("共有リンクをコピーしました。開くと同じワークフローが組み上がります。", { ms: 3600 });
  if (hasFile) toast("🔒 CSV の中身はリンクに含めていません。受け取った人は File でファイルを選び直します。", { type: "warn", ms: 5200 });
  bus.emit("shared");
});
function saveJSON() {
  const s = engine.serialize();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  download(`workflow-${stamp}.json`, JSON.stringify(s, null, 1));
  bus.emit("saved");
  toast("ワークフローを JSON ファイルに保存しました。「開く」で読み込めます。");
}
const openInput = $("#openInput");
$("#openBtn").addEventListener("click", () => openInput.click());
openInput.addEventListener("change", () => {
  const f = openInput.files[0];
  if (!f) return;
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const s = JSON.parse(fr.result);
      if (!Array.isArray(s.widgets) || !Array.isArray(s.links)) throw new Error();
      closeAllPanels();
      engine.clear();
      engine.load(s);
      setTimeout(() => canvas.fit(), 50);
      toast(`「${f.name}」を読み込みました。`);
    } catch { toast("ワークフローの JSON ファイルではないようです。", { type: "error" }); }
    openInput.value = "";
  };
  fr.readAsText(f);
});

// WF-10 自動保存（大きな CSV は本文を省いて保存）
let warnedBig = false;
const autosave = debounce(() => {
  const s = engine.serialize();
  if (lsSet(SAVE_KEY, s)) return;
  for (const w of s.widgets) if (w.params.$text) w.params.$text = null;
  lsSet(SAVE_KEY, s);
  if (!warnedBig) { warnedBig = true; toast("CSV が大きいため、自動保存には中身を含めていません（JSON 保存なら含まれます）。", { type: "warn", ms: 4500 }); }
}, 500);
bus.on("changed", autosave);

/* ---------- サンプルのワークフロー ---------- */
function loadDemo() {
  closeAllPanels();
  engine.clear();
  engine.load({
    widgets: [
      { id: "n1", type: "sample", x: 40, y: 200, params: { dataset: "iris" } },
      { id: "n2", type: "table", x: 230, y: 40, params: {} },
      { id: "n3", type: "scatter", x: 230, y: 160, params: {} },
      { id: "n4", type: "distributions", x: 230, y: 280, params: {} },
      { id: "n5", type: "knn", x: 230, y: 400, params: { k: 5 } },
      { id: "n6", type: "tree", x: 230, y: 520, params: {} },
      { id: "n7", type: "testscore", x: 430, y: 440, params: {} },
      { id: "n8", type: "confusion", x: 620, y: 380, params: {} },
      { id: "n9", type: "compare", x: 620, y: 500, params: {} },
      { id: "n10", type: "insights", x: 430, y: 220, params: {} },
    ],
    links: [
      { from: "n1", fromPort: "Data", to: "n2", toPort: "Data" },
      { from: "n1", fromPort: "Data", to: "n3", toPort: "Data" },
      { from: "n1", fromPort: "Data", to: "n4", toPort: "Data" },
      { from: "n1", fromPort: "Data", to: "n5", toPort: "Data" },
      { from: "n1", fromPort: "Data", to: "n6", toPort: "Data" },
      { from: "n1", fromPort: "Data", to: "n7", toPort: "Data" },
      { from: "n5", fromPort: "Model", to: "n7", toPort: "Model" },
      { from: "n6", fromPort: "Model", to: "n7", toPort: "Model" },
      { from: "n7", fromPort: "Predictions", to: "n8", toPort: "Predictions" },
      { from: "n7", fromPort: "Predictions", to: "n9", toPort: "Predictions" },
      { from: "n1", fromPort: "Data", to: "n10", toPort: "Data" },
    ],
  });
  engine.markPristine();
  setTimeout(() => {
    canvas.fit();
    const W = innerWidth;
    openPanel(engine.get("n3"), W > 1100 ? { x: W - 1120, y: 70 } : undefined);
    if (W >= 760) openPanel(engine.get("n2"), W > 1100 ? { x: W - 700, y: 120 } : undefined);
  }, 80);
  toast("サンプルのワークフローを読み込みました。散布図で点を囲むと、表が光ります。", { ms: 4200 });
}
$("#demoBtn").addEventListener("click", () => { if (!engine.nodes.size || confirm("今のキャンバスをサンプルのワークフローに置き換えますか？（Ctrl+Z で戻せます）")) loadDemo(); });

/* ---------- 学び：ガイド・用語 ---------- */
// 以前のゲーム要素（バッジ・チャレンジ・最高記録）の保存データを片付ける
for (const k of ["dml:badges", "dml:challenges", "dml:records"]) try { localStorage.removeItem(k); } catch {}
$("#tourBtn").addEventListener("click", () => startTour(false));
bus.on("tour:done", () => setTimeout(() => toast("ガイド完了です。自分のデータは「Excel から貼り付け」か CSV で読み込めます。", { ms: 4500 }), 900));
$("#glossBtn").addEventListener("click", () => {
  const body = h("div", { class: "pn-body scroll", html: `<p class="pn-note">用語をクリックすると、図解つきの説明が出ます。パネルの中の「?」からも見られます。</p><ul class="gloss">${glossaryList()}</ul>
    <h4>キーボード操作</h4><ul class="keys"><li><kbd>Ctrl</kbd>+<kbd>Z</kbd> 取り消し　<kbd>Ctrl</kbd>+<kbd>Y</kbd> やり直し</li><li><kbd>Tab</kbd> でウィジェットに移動、<kbd>Enter</kbd> で開く、<kbd>M</kbd> でメニュー（線をつなぐ・外す）、矢印キーで移動、<kbd>Delete</kbd> で削除</li><li><kbd>Esc</kbd> 選択の解除（もう一度で絞り込みの解除）</li><li>グラフ：<kbd>Shift</kbd>＋クリック＝追加、<kbd>Alt</kbd>＋クリック＝除外</li></ul>` });
  floatWindow("📖 用語ヘルプと操作", body, { width: 560, height: 520 });
});
bus.on("toast", ({ msg, type }) => toast(msg, { type }));

/* ---------- キーボード ---------- */
document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, select, textarea, [contenteditable]");
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); saveJSON(); return; }
  if (typing) return;
  if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); engine.undo(); return; }
  if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); engine.redo(); return; }
  if (e.key === "Escape") {
    if (document.querySelector(".pop-menu, .help-pop")) return;
    if (!clearSelection()) clearFilter();
  }
  if ((e.key === "Delete" || e.key === "Backspace") && !e.target.closest(".panel") && canvas.selected) { e.preventDefault(); canvas.deleteSelected(); }
});

/* ---------- 起動 ---------- */
// ほかのページの中（iframe）で開かれたときは、ロゴで外側ごと戻る
if (window.top !== window.self) $(".brand").target = "_top";
const saved = lsGet(SAVE_KEY, null);
if (saved?.widgets?.length) {
  engine.load(saved, { resetHistory: true });
  setTimeout(() => canvas.fit(), 60);
} else engine.commit();
syncHistory();
// 共有リンクで開かれた → そのワークフローを組み上げる（前の作業は Ctrl+Z で戻せる）
if (location.hash.startsWith("#wf=")) {
  decodeState(location.hash.slice(4)).then((s) => {
    if (!Array.isArray(s.widgets)) throw new Error();
    closeAllPanels(); engine.load(s); engine.markPristine();
    setTimeout(() => canvas.fit(), 60);
    const needFile = s.widgets.some((w) => w.type === "file");
    toast(`共有されたワークフローを開きました。${needFile ? "File をダブルクリックして、CSV を選ぶか表を貼り付けてください。" : "ウィジェットをダブルクリックして中を見てみよう。"}`, { ms: 5000 });
  }).catch(() => toast("共有リンクが壊れているようです。", { type: "error" }))
    .finally(() => history.replaceState(null, "", location.pathname + location.search));
} else if (location.hash.startsWith("#start=")) {
  const [goal, how] = location.hash.slice(7).split("&"), text = takeHandoff();
  history.replaceState(null, "", location.pathname + location.search);
  setTimeout(() => {
    if (text && importText(text, undefined, goal)) return;
    if (START[goal] && how === "try") return startSample(goal);
    if (goal === "tour") return startTour(true, 1);
    if (goal === "demo" && !engine.nodes.size) return loadDemo();
    if (START[goal] || goal === "paste") openPasteBox(goal);
  }, 150);
} else if (saved?.widgets?.length) toast("前回の作業を復元しました。白紙から始めるときは「🗒️ 新規」を押します。", { ms: 3800 });
window.__dml = { engine, store, bus, open: (id) => openPanel(engine.get(id)) }; // デバッグ用
