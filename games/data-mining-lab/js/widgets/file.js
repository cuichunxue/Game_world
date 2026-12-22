// widgets/file.js — File：CSV を読み込む（FileReader、区切り文字・文字コード指定）。CSV の読み込みは自前で実装
import { register, UserError } from "../registry.js";
import { h, esc, fmt, textSig } from "../util.js";
import { engine } from "../engine.js";
import { sourceData, dataBadge } from "./_shared.js";
import { layout, select, toggle, note } from "../ui.js";
import { bus } from "../store.js";
import { parseCSV, toTable, guessTarget, decodeCSV, cleanCells, tidyText, flagTarget, looksHeaderless } from "../csv.js";

export { parseCSV, toTable, guessTarget, decodeCSV };

const cache = { key: "", val: null };

register({
  type: "file", name: "File", category: "data", icon: "📄", source: true,
  desc: "CSV ファイル、または Excel からコピーした表を読み込みます。データはこのパソコンの中だけで処理し、外部には送りません。",
  outputs: [{ name: "Data", type: "Data" }],
  params: { $text: null, fileName: "", delimiter: "auto", encoding: "UTF-8", header: true, clean: true, target: "__auto" },
  panelSize: [620, 520],
  run(_, p, node) {
    if (!p.$text) throw new UserError("データがありません（ダブルクリックでパネルを開き、CSV を選ぶか Excel の表を貼り付け）。");
    const key = `${textSig(p.$text)}|${p.delimiter}|${p.header}|${p.clean}`;
    if (cache.key !== key) {
      const { rows, delim } = parseCSV(p.$text, p.delimiter);
      const c = p.clean ? cleanCells(rows, p.header) : { rows, removed: null };
      const t = toTable(c.rows, p.header, p.clean);
      cache.key = key;
      cache.val = { ...t, delim, removed: c.removed, tidy: tidyText(c.removed, t.notes), noHead: p.header && looksHeaderless(c.rows) };
    }
    const t = cache.val;
    engine.sourceChanged(node, key);
    // 指定した目的変数が新しいデータにないときは、自動の推定に戻す
    const target = p.target === "__auto" || (p.target && !t.columns.some((c) => c.name === p.target)) ? guessTarget(t.columns) : p.target;
    node.state.badge = `${t.rows.length}行`;
    node.state.delim = t.delim;
    node.state.removed = t.removed;
    node.state.tidy = t.tidy;
    node.state.noHead = t.noHead;
    return { Data: flagTarget(sourceData(node, p.fileName || "CSV", t.columns, t.rows, t.columns.some((c) => c.name === target) ? target : null)) };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    const fileInput = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", class: "sr-only", id: "fi-" + api.node.id });
    const drop = h("label", { class: "drop", for: fileInput.id, tabindex: "0" }, h("b", {}, "📂 CSV を選ぶ"), h("span", {}, "またはここにドロップ"));
    const read = (file) => {
      if (!file) return;
      if (file.size > 30e6) { bus.emit("toast", { msg: "ファイルが大きすぎます（30MB まで）。", type: "error" }); return; }
      file.arrayBuffer().then((buf) => {
        const { text, encoding } = decodeCSV(buf), had = !!api.node.params.$text;
        api.node.state.buf = buf;
        api.node.params.$text = text;
        api.node.params.encoding = encoding;
        enc.querySelector("select").value = encoding;
        api.set({ fileName: file.name, encoding }); // 目的変数は引き継ぐ（新しい表にない列なら自動に戻る）
        if (had) bus.emit("toast", { msg: "データを差し替えました。つながっている分析は新しいデータで計算し直しています。" });
      });
    };
    // Excel などからの貼り付け：データだけ差し替え、つながっている分析はそのまま計算し直す
    const paste = h("textarea", { class: "paste-box", rows: 2, "aria-label": "表を貼り付ける欄", placeholder: "📋 または Excel の表をコピーして、ここに貼り付け（Ctrl+V）" });
    paste.addEventListener("paste", (e) => {
      const text = e.clipboardData?.getData("text/plain");
      if (!text) return;
      e.preventDefault();
      const had = !!api.node.params.$text;
      api.node.state.buf = null;
      api.node.params.$text = text;
      api.node.params.encoding = "UTF-8";
      enc.querySelector("select").value = "UTF-8";
      api.set({ fileName: `貼り付け ${new Date().toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}`, encoding: "UTF-8" });
      paste.value = "";
      paste.blur();
      if (had) bus.emit("toast", { msg: "データを差し替えました。つながっている分析は新しいデータで計算し直しています。" });
    });
    const decode = () => { api.node.params.$text = decodeCSV(api.node.state.buf, api.params.encoding).text; };
    fileInput.addEventListener("change", () => read(fileInput.files[0]));
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.click(); } });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); read(e.dataTransfer.files[0]); });
    const enc = select({ label: "文字コード", value: api.params.encoding, options: [{ value: "UTF-8", label: "UTF-8" }, { value: "Shift_JIS", label: "Shift_JIS（Excel の日本語CSV）" }, { value: "EUC-JP", label: "EUC-JP" }], onChange: (v) => { api.node.params.encoding = v; if (api.node.state.buf) decode(); api.set({ encoding: v }); } });
    const del = select({ label: "区切り文字", value: api.params.delimiter, options: [{ value: "auto", label: "自動判定" }, { value: ",", label: "カンマ ," }, { value: ";", label: "セミコロン ;" }, { value: "\t", label: "タブ" }, { value: "|", label: "縦線 |" }], onChange: (v) => api.set({ delimiter: v }) });
    const tgt = select({ label: "目的変数（当てたい列）", help: "目的変数", value: api.params.target, options: [{ value: "__auto", label: "自動" }], onChange: (v) => api.set({ target: v }) });
    controls.append(fileInput, drop, paste, enc, del, toggle({ label: "1行目は見出し", value: api.params.header, onChange: (v) => api.set({ header: v }) }), tgt,
      note("🔒 読み込んだデータは外部に送信されません。保存先はこのブラウザ（localStorage）と、保存ボタンで書き出す JSON だけです。"));
    view.addEventListener("click", (e) => {
      if (e.target.closest("[data-nohead]")) return api.set({ header: false });
      if (e.target.closest("[data-clean]")) api.set({ clean: !api.params.clean });
    });
    return {
      update() {
        const d = api.outputs.Data;
        if (!d) { view.innerHTML = `<div class="pn-empty"><span>📄</span><p>CSV ファイルを左で選ぶか、Excel の表をコピーして左の枠に貼り付けると、ここに中身のプレビューが出ます。<br>見出し行つきの表に対応しています。</p></div>`; return; }
        tgt.set([{ value: "__auto", label: "自動" }, { value: "", label: "なし" }, ...d.columns.map((c) => ({ value: c.name, label: c.name }))], api.params.target);
        const prev = d.rows.slice(0, 6);
        view.innerHTML = `<p class="pn-kpi"><b>${esc(api.params.fileName)}</b>　${dataBadge(d)}　区切り：${({ ",": "カンマ", ";": "セミコロン", "\t": "タブ", "|": "縦線" })[api.node.state.delim] || ""}　目的変数：${esc(d.target || "なし")}</p>
          ${api.node.state.tidy?.length ? `<div class="pn-msg m-idle tidy"><b>読み込むときに整えました</b><ul>${api.node.state.tidy.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><button type="button" class="mini-btn" data-clean>元のまま読む</button></div>` : !api.params.clean ? `<p class="pn-msg m-idle">ℹ 表題や合計の行、結合セルの空欄なども、整えずにそのまま読んでいます。<button type="button" class="mini-btn" data-clean>自動で整える</button></p>` : ""}
          ${api.node.state.noHead ? `<p class="pn-msg m-warn">⚠ 1行目が数値だけなので、見出しのない表かもしれません。<button type="button" class="mini-btn" data-nohead>1行目もデータとして読む</button></p>` : ""}
          ${d.columns.some((c) => c.flag) ? `<p class="pn-note">「${esc(d.target)}」は 0/1 なので「どちらに当たるか」（分類）として扱います。集計やグラフでは、平均＝1 の割合として使えます。</p>` : ""}
          <div class="mini-table"><table><thead><tr>${d.columns.map((c) => `<th>${esc(c.name)}<small>${c.type === "num" ? (c.unit ? `数値（${esc(c.unit)}）` : "数値") : c.date ? "日付" : c.ignore ? "ID風（使わない）" : "カテゴリ"}</small></th>`).join("")}</tr></thead>
          <tbody>${prev.map((r) => `<tr>${d.columns.map((c) => `<td>${r[c.name] == null ? '<i class="na">欠損</i>' : esc(fmt(r[c.name]))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
          <p class="pn-note">続けて「Data Table」や「Scatter Plot」をつないでみましょう。</p>`;
      },
    };
  },
});
