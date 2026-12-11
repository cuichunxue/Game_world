// widgets/table.js — Data Table：表で表示・並べ替え・絞り込み・セル編集（LK-01〜LK-06, LK-09）
import { register } from "../registry.js";
import { bus, viewRows, setEdit, isFiltered, store } from "../store.js";
import { selectionOut, emptyView, SELECT_HINT } from "./_shared.js";
import { createTable } from "../charts/table.js";
import { h } from "../util.js";
import { saveDataCSV } from "../export.js";

register({
  type: "table", name: "Data Table", category: "data", icon: "📋",
  desc: "データを表で見ます。行をクリックで選択、見出しで並べ替え、ダブルクリックでセルを編集。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Selection", type: "Selection", optional: true, label: "部分集合" }],
  outputs: [{ name: "Data", type: "Data" }, { name: "Selection", type: "Selection" }],
  panelSize: [680, 460],
  run(inp, _, node) {
    node.state.badge = `${inp.Data.rows.length}行`;
    return { Data: inp.Data, Selection: selectionOut(node, inp.Data) };
  },
  renderPanel(el, api) {
    const hint = h("p", { class: "pn-hint" });
    const box = h("div", { class: "pn-fill" });
    el.append(hint, box);
    let table = null;
    const make = () => {
      table = createTable(box, {
        nodeId: api.node.id,
        canEdit: () => !!api.inputs.Data?.raw,
        onSelect: (ids, e) => api.selectRows(ids, e, api.inputs.Data),
        onFilter: (ids, label) => api.filter(ids, label),
        onEdit: (id, col, v) => { setEdit(id, col, v); bus.emit("toast", { msg: `「${col}」を ${v ?? "欠損"} に変えました。つながったグラフとモデルが再計算されます。` }); bus.emit("user:edit"); },
      });
    };
    const update = () => {
      const d = api.inputs.Data;
      if (!d) { table?.destroy(); table = null; box.innerHTML = ""; emptyView(box); hint.textContent = ""; return; }
      if (!table) { box.innerHTML = ""; make(); }
      const rows = viewRows(d.rows, api.node.id);
      const sub = api.inputs.Selection ? new Set(api.inputs.Selection.rows.map((r) => r._id)) : null;
      table.setData(rows === d.rows ? d : { ...d, rows }, { subset: sub });
      hint.innerHTML = `${SELECT_HINT}${d.raw ? "　ダブルクリック：セル編集" : ""}${isFiltered(d.rows, api.node.id) ? `　<b class="warn">🔎 他のビューで絞り込み中：${store.filter.label}</b>` : ""}${sub ? "　◆：部分集合（Selection 入力）の行" : ""}`;
    };
    api.on("filter", ({ source }) => { if (source !== api.node.id) update(); });
    return {
      update, destroy: () => table?.destroy(),
      canExport: () => !!api.inputs.Data,
      // 表示中の行（検索・列フィルタ・並べ替えを反映）を書き出す
      exportCSV: () => saveDataCSV(api.inputs.Data.name || "data", api.inputs.Data, table?.rows() || api.inputs.Data.rows),
    };
  },
});
