// widgets/file.js — File：CSV を読み込む（FileReader、区切り文字・文字コード指定）。CSV の読み込みは自前で実装
import { register, UserError } from "../registry.js";
import { h, esc, fmt } from "../util.js";
import { sourceData, dataBadge } from "./_shared.js";
import { layout, select, toggle, note } from "../ui.js";
import { bus } from "../store.js";

const NA = new Set(["", "na", "n/a", "nan", "null", "none", "?", "-", "欠損"]);

/** CSV を行の配列に分解（ダブルクォート・改行入りの値に対応） */
export function parseCSV(text, delim) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (delim === "auto") {
    const first = text.slice(0, text.indexOf("\n") >>> 0 || 2000);
    const cnt = { ",": 0, ";": 0, "\t": 0 };
    for (const ch of first) if (ch in cnt) cnt[ch]++;
    delim = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return { rows, delim };
}

/** 型を推定してデータ形式に変換 */
export function toTable(cells, header) {
  if (!cells.length) throw new UserError("ファイルが空です。");
  const width = Math.max(...cells.map((r) => r.length));
  let names = header ? cells[0].map((s, i) => s.trim() || `列${i + 1}`) : Array.from({ length: width }, (_, i) => `列${i + 1}`);
  while (names.length < width) names.push(`列${names.length + 1}`);
  const seen = {};
  names = names.map((n) => (seen[n] = (seen[n] || 0) + 1) > 1 ? `${n}_${seen[n]}` : n);
  const body = header ? cells.slice(1) : cells;
  if (!body.length) throw new UserError("データの行がありません（見出し行だけです）。");
  const columns = names.map((name, j) => {
    let num = true, any = false;
    const uniq = new Set();
    for (const r of body) {
      const s = (r[j] ?? "").trim();
      if (NA.has(s.toLowerCase())) continue;
      any = true;
      uniq.add(s);
      if (num && !Number.isFinite(Number(s.replace(/,/g, "")))) num = false;
    }
    if (num && any) return { name, type: "num" };
    const values = [...uniq].sort((a, b) => a.localeCompare(b, "ja", { numeric: true }));
    const col = { name, type: "cat", values };
    if (values.length > 30 && values.length > body.length * 0.6) col.ignore = true; // 名前・ID のような列はモデルに使わない
    return col;
  });
  const rows = body.map((r) => {
    const o = {};
    columns.forEach((c, j) => {
      const s = (r[j] ?? "").trim();
      o[c.name] = NA.has(s.toLowerCase()) ? null : c.type === "num" ? Number(s.replace(/,/g, "")) : s;
    });
    return o;
  });
  return { columns, rows };
}

const TARGET_NAMES = ["target", "label", "class", "y", "species", "survived", "種類", "クラス", "生存", "正解", "目的変数"];
export function guessTarget(columns) {
  const c = columns.find((c) => TARGET_NAMES.includes(c.name.toLowerCase()));
  if (c) return c.name;
  const last = columns[columns.length - 1];
  return last && last.type === "cat" && !last.ignore && last.values.length <= 10 ? last.name : "";
}

const cache = { key: "", val: null };

/** 文字コードを自動判定して CSV を文字列に（UTF-8 で読めなければ Excel の日本語 CSV＝Shift_JIS とみなす） */
export function decodeCSV(buf, encoding = "auto") {
  if (encoding !== "auto") {
    try { return { text: new TextDecoder(encoding.toLowerCase()).decode(buf), encoding }; } catch { /* 下で自動判定 */ }
  }
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, ""), encoding: "UTF-8" }; }
  catch { return { text: new TextDecoder("shift_jis").decode(buf), encoding: "Shift_JIS" }; }
}

register({
  type: "file", name: "File", category: "data", icon: "📄", source: true,
  desc: "CSV ファイルを読み込みます。データはこのパソコンの中だけで処理し、外部には送りません。",
  outputs: [{ name: "Data", type: "Data" }],
  params: { $text: null, fileName: "", delimiter: "auto", encoding: "UTF-8", header: true, target: "__auto" },
  panelSize: [620, 520],
  run(_, p, node) {
    if (!p.$text) throw new UserError("CSV ファイルを選んでください（ダブルクリックでパネルを開き、ファイルをドロップ）。");
    const key = `${p.$text.length}|${p.$text.slice(0, 200)}|${p.delimiter}|${p.header}`;
    if (cache.key !== key) {
      const { rows, delim } = parseCSV(p.$text, p.delimiter);
      cache.key = key;
      cache.val = { ...toTable(rows, p.header), delim };
    }
    const t = cache.val;
    const target = p.target === "__auto" ? guessTarget(t.columns) : p.target;
    node.state.badge = `${t.rows.length}行`;
    node.state.delim = t.delim;
    return { Data: sourceData(node, p.fileName || "CSV", t.columns, t.rows, t.columns.some((c) => c.name === target) ? target : null) };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    const fileInput = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", class: "sr-only", id: "fi-" + api.node.id });
    const drop = h("label", { class: "drop", for: fileInput.id, tabindex: "0" }, h("b", {}, "📂 CSV を選ぶ"), h("span", {}, "またはここにドロップ"));
    const read = (file) => {
      if (!file) return;
      if (file.size > 30e6) { bus.emit("toast", { msg: "ファイルが大きすぎます（30MB まで）。", type: "error" }); return; }
      file.arrayBuffer().then((buf) => {
        const { text, encoding } = decodeCSV(buf);
        api.node.state.buf = buf;
        api.node.params.$text = text;
        api.node.params.encoding = encoding;
        enc.querySelector("select").value = encoding;
        api.set({ fileName: file.name, target: "__auto", encoding });
      });
    };
    const decode = () => { api.node.params.$text = decodeCSV(api.node.state.buf, api.params.encoding).text; };
    fileInput.addEventListener("change", () => read(fileInput.files[0]));
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); read(e.dataTransfer.files[0]); });
    const enc = select({ label: "文字コード", value: api.params.encoding, options: [{ value: "UTF-8", label: "UTF-8" }, { value: "Shift_JIS", label: "Shift_JIS（Excel の日本語CSV）" }, { value: "EUC-JP", label: "EUC-JP" }], onChange: (v) => { api.node.params.encoding = v; if (api.node.state.buf) decode(); api.set({ encoding: v }); } });
    const del = select({ label: "区切り文字", value: api.params.delimiter, options: [{ value: "auto", label: "自動判定" }, { value: ",", label: "カンマ ," }, { value: ";", label: "セミコロン ;" }, { value: "\t", label: "タブ" }], onChange: (v) => api.set({ delimiter: v }) });
    const tgt = select({ label: "目的変数（当てたい列）", help: "目的変数", value: api.params.target, options: [{ value: "__auto", label: "自動" }], onChange: (v) => api.set({ target: v }) });
    controls.append(fileInput, drop, enc, del, toggle({ label: "1行目は見出し", value: api.params.header, onChange: (v) => api.set({ header: v }) }), tgt,
      note("🔒 読み込んだデータは外部に送信されません。保存先はこのブラウザ（localStorage）と、保存ボタンで書き出す JSON だけです。"));
    return {
      update() {
        const d = api.outputs.Data;
        if (!d) { view.innerHTML = `<div class="pn-empty"><span>📄</span><p>CSV ファイルを左で選ぶと、ここに中身のプレビューが出ます。<br>見出し行つきの表（Excel から「CSV で保存」）に対応しています。</p></div>`; return; }
        tgt.set([{ value: "__auto", label: "自動" }, { value: "", label: "なし" }, ...d.columns.map((c) => ({ value: c.name, label: c.name }))], api.params.target);
        const prev = d.rows.slice(0, 6);
        view.innerHTML = `<p class="pn-kpi"><b>${esc(api.params.fileName)}</b>　${dataBadge(d)}　区切り：${({ ",": "カンマ", ";": "セミコロン", "\t": "タブ" })[api.node.state.delim] || ""}　目的変数：${esc(d.target || "なし")}</p>
          <div class="mini-table"><table><thead><tr>${d.columns.map((c) => `<th>${esc(c.name)}<small>${c.type === "num" ? "数値" : c.ignore ? "ID風（使わない）" : "カテゴリ"}</small></th>`).join("")}</tr></thead>
          <tbody>${prev.map((r) => `<tr>${d.columns.map((c) => `<td>${r[c.name] == null ? '<i class="na">欠損</i>' : esc(fmt(r[c.name]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
          <p class="pn-note">続けて「Data Table」や「Scatter Plot」をつないでみましょう。</p>`;
      },
    };
  },
});
