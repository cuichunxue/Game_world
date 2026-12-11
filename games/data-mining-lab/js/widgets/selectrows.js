// widgets/selectrows.js — 行の絞り込み：条件（＝・＞・〜の間・含む・欠損 など）を AND / OR で組み合わせて行を取り出す
import { register } from "../registry.js";
import { h, esc } from "../util.js";
import { OPS, makeFilter } from "../agg.js";
import { emptyView, dataBadge } from "./_shared.js";
import { layout, seg, note } from "../ui.js";
import { saveDataCSV } from "../export.js";

const opsFor = (type) => Object.entries(OPS).filter(([, o]) => (type === "num" ? !o.strOnly : !o.numOnly));

register({
  type: "selectrows", name: "行の絞り込み", category: "agg", icon: "🔎",
  desc: "条件に合う行だけを取り出します（例：売上 ≧ 1000 かつ 店舗 ＝ 渋谷）。合わなかった行は「残り」から出ます。",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data", label: "合う行" }, { name: "Rest", type: "Data", label: "残り" }],
  params: { conds: [{ col: "", op: "eq", value: "", value2: "" }], mode: "and" },
  panelSize: [700, 460],
  run(inp, p, node) {
    const d = inp.Data;
    const test = makeFilter(p.conds, p.mode, d.columns);
    const hit = [], rest = [];
    for (const r of d.rows) (test(r) ? hit : rest).push(r);
    node.state.badge = `${hit.length.toLocaleString()} / ${d.rows.length.toLocaleString()}行`;
    return { Data: { ...d, rows: hit }, Rest: { ...d, rows: rest } };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const form = h("div", { class: "agg-form" });
    controls.append(form);
    let sig = "";
    function buildForm() {
      const d = api.inputs.Data;
      form.innerHTML = "";
      if (!d) return;
      const P = api.params, names = d.columns.map((c) => c.name), typeOf = (c) => d.columns.find((x) => x.name === c)?.type;
      form.append(seg({ label: "条件のつなぎ方", value: P.mode, options: [{ value: "and", label: "すべて満たす（AND）" }, { value: "or", label: "どれか満たす（OR）" }], onChange: (v) => api.set({ mode: v }) }));
      const list = h("div", { class: "agg-specs" });
      P.conds.forEach((c, i) => {
        const type = typeOf(c.col) || "cat";
        const col = h("select", { "aria-label": "列" }, h("option", { value: "" }, "列を選ぶ"), ...names.map((n) => h("option", { value: n, selected: n === c.col || null }, n)));
        const op = h("select", { "aria-label": "条件" }, ...opsFor(type).map(([k, o]) => h("option", { value: k, selected: k === c.op || null }, o.ja)));
        const o = OPS[c.op] || OPS.eq;
        const vals = d.columns.find((x) => x.name === c.col)?.values;
        const listId = `dl-${api.node.id}-${i}`;
        const v1 = h("input", { type: "text", value: c.value ?? "", placeholder: c.op === "in" ? "A、B、C" : "値", "aria-label": "値", list: vals ? listId : null, hidden: o.nullary || null });
        const v2 = h("input", { type: "text", value: c.value2 ?? "", placeholder: "〜", "aria-label": "値（上限）", hidden: !o.two || null });
        const dl = vals ? h("datalist", { id: listId }, ...vals.slice(0, 200).map((v) => h("option", { value: v }))) : "";
        const del = h("button", { type: "button", class: "mini-btn", "aria-label": "この条件を消す" }, "×");
        const upd = (patch) => api.set({ conds: P.conds.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
        col.addEventListener("change", () => { const t = typeOf(col.value); upd({ col: col.value, op: t === "num" ? "ge" : "eq", value: "", value2: "" }); });
        op.addEventListener("change", () => upd({ op: op.value }));
        let tm = 0;
        const typed = () => { clearTimeout(tm); tm = setTimeout(() => upd({ value: v1.value, value2: v2.value }), 350); };
        v1.addEventListener("input", typed); v2.addEventListener("input", typed);
        del.addEventListener("click", () => api.set({ conds: P.conds.filter((_, j) => j !== i) }));
        list.append(h("div", { class: "agg-row cond" }, col, op, v1, v2, dl, del));
      });
      const add = h("button", { type: "button", class: "mini-btn" }, "＋ 条件を追加");
      add.addEventListener("click", () => api.set({ conds: [...P.conds, { col: "", op: "eq", value: "", value2: "" }] }));
      list.append(add);
      form.append(h("span", { class: "f-label" }, "条件"), list, note("「いずれか」は読点かカンマで区切ります（例：渋谷、新宿）。数値は 1,200 や ¥1,200 のようにも書けます。"));
    }
    return {
      update() {
        const d = api.inputs.Data;
        const s = d ? d.columns.map((c) => c.name).join() + JSON.stringify({ n: api.params.conds.length, c: api.params.conds.map((c) => [c.col, c.op]), m: api.params.mode }) : "";
        if (s !== sig) { sig = s; buildForm(); }
        const out = api.outputs.Data;
        if (!d || !out) return emptyView(view, api.node.message || undefined);
        const prev = out.rows.slice(0, 8), cols = d.columns.slice(0, 8);
        view.innerHTML = `<p class="pn-kpi">条件に合う行：<b>${out.rows.length.toLocaleString()}</b> / ${d.rows.length.toLocaleString()}行（${d.rows.length ? Math.round((out.rows.length / d.rows.length) * 100) : 0}%）　残り ${api.outputs.Rest.rows.length.toLocaleString()}行</p>
          <div class="mini-table"><table><thead><tr>${cols.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${prev.map((r) => `<tr>${cols.map((c) => `<td>${r[c.name] == null ? '<i class="na">欠損</i>' : esc(r[c.name])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
          <p class="pn-note">${dataBadge(out)}。続けて表・グラフ・集計につなげます。</p>`;
      },
      canExport: () => !!api.outputs.Data,
      exportCSV: () => saveDataCSV(`${api.inputs.Data.name || "data"}_絞り込み`, api.outputs.Data),
    };
  },
});
