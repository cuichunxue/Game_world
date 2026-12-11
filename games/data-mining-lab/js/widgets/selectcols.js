// widgets/selectcols.js — Select Columns：使う列と目的変数を選ぶ。0/1 などの数値の目的変数を「分類」として扱う切り替えも
import { register } from "../registry.js";
import { h, esc } from "../util.js";
import { emptyView } from "./_shared.js";
import { helpBtn } from "../glossary.js";

/** 目的変数が「種類の少ない数値」なら種類の数を返す（分類として扱う候補） */
function smallNum(d, tgt) {
  const c = d.columns.find((x) => x.name === tgt);
  if (!c || c.type !== "num") return 0;
  const u = new Set();
  for (const r of d.rows) { const v = r[tgt]; if (v == null) continue; if (!Number.isInteger(v)) return 0; u.add(v); if (u.size > 10) return 0; }
  return u.size >= 2 ? u.size : 0;
}

register({
  type: "selectcols", name: "Select Columns", category: "data", icon: "🧮",
  desc: "モデルに使う列（特徴量）と、当てたい列（目的変数）を選びます。",
  help: "目的変数",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data" }],
  params: { exclude: [], target: "__keep", asClass: false },
  panelSize: [460, 460],
  run(inp, p, node) {
    const d = inp.Data;
    const target = p.target === "__keep" ? d.target : p.target || null;
    const columns = d.columns.filter((c) => c.name === target || !p.exclude.includes(c.name));
    node.state.badge = `${columns.length - (target ? 1 : 0)}列`;
    const tcol = columns.find((c) => c.name === target);
    if (p.asClass && tcol?.type === "num") { // 数値の目的変数（0/1 の区分など）をカテゴリにして分類として扱う
      const vals = [...new Set(d.rows.map((r) => r[target]).filter((v) => v != null))].sort((a, b) => a - b).map(String);
      return { Data: { ...d, target, columns: columns.map((c) => (c === tcol ? { name: c.name, type: "cat", values: vals } : c)), rows: d.rows.map((r) => (r[target] == null ? r : { ...r, [target]: String(r[target]) })) } };
    }
    return { Data: { ...d, columns, target: tcol ? target : null } };
  },
  renderPanel(el, api) {
    const box = h("div", { class: "cols" });
    el.append(box);
    box.addEventListener("change", (e) => {
      const t = e.target;
      if (t.name === "tgt") api.set({ target: t.value });
      if (t.hasAttribute("data-asclass")) api.set({ asClass: t.checked });
      if (t.dataset.col) {
        const ex = new Set(api.params.exclude);
        t.checked ? ex.delete(t.dataset.col) : ex.add(t.dataset.col);
        api.set({ exclude: [...ex] });
      }
    });
    box.addEventListener("click", (e) => {
      const a = e.target.closest("[data-all]")?.dataset.all;
      if (!a || !api.inputs.Data) return;
      api.set({ exclude: a === "none" ? api.inputs.Data.columns.map((c) => c.name) : [] });
      update();
    });
    function update() {
      const d = api.inputs.Data;
      if (!d) return emptyView(box);
      const tgt = api.params.target === "__keep" ? d.target : api.params.target;
      box.innerHTML = `<div class="cols-head"><span>使う</span><span>列</span><span>🎯 目的変数 ${helpBtn("目的変数").outerHTML}</span></div>
        ${d.columns.map((c) => `<label class="col-row"><input type="checkbox" data-col="${esc(c.name)}" ${api.params.exclude.includes(c.name) ? "" : "checked"} ${c.name === tgt ? "disabled" : ""} aria-label="${esc(c.name)} を使う">
          <span><b>${esc(c.name)}</b> <small>${c.type === "num" ? "数値" : "カテゴリ"}${c.ignore ? "・ID風" : ""}</small></span>
          <input type="radio" name="tgt" value="${esc(c.name)}" ${c.name === tgt ? "checked" : ""} aria-label="${esc(c.name)} を目的変数にする"></label>`).join("")}
        <label class="col-row"><span></span><span>目的変数なし（k-Means などで使う）</span><input type="radio" name="tgt" value="" ${!tgt ? "checked" : ""}></label>
        ${smallNum(d, tgt) ? `<label class="col-row as-class"><input type="checkbox" data-asclass ${api.params.asClass ? "checked" : ""}><span>目的変数「${esc(tgt)}」（数値・${smallNum(d, tgt)}種類の値）を<b>分類</b>として扱う<br><small>0/1 のフラグや 1〜5 の評価などを「どれに当たるか」で予測します</small></span><span></span></label>` : ""}
        <div class="row-btns"><button type="button" class="mini-btn" data-all="all">すべて使う</button><button type="button" class="mini-btn" data-all="none">すべて外す</button></div>`;
    }
    return { update };
  },
});
