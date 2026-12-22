// widgets/formula.js — 列の計算：式で新しい列を作る（単価＝売上÷客数、年月＝ym(日付)、if で区分け など）
// 式は自前の構文解析器で評価する（eval を使わないので安全）
import { flagAsNum } from "../csv.js";
import { register, UserError } from "../registry.js";
import { h, esc, fmt } from "../util.js";
import { evalColumn, compile, FUNCS } from "../expr.js";
import { emptyView } from "./_shared.js";
import { layout, note } from "../ui.js";
import { saveDataCSV } from "../export.js";

register({
  type: "formula", name: "列の計算", category: "agg", icon: "🧮", help: "列の計算",
  desc: "式で新しい列を作ります。例：[売上] / [客数]、ym([日付])、if([気温] >= 25, \"暑い\", \"普通\")",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data" }],
  params: { formulas: [{ name: "新しい列", expr: "" }] },
  panelSize: [760, 520],
  run(inp, p, node) {
    const d = inp.Data;
    const v = flagAsNum(d); // 0/1 の目的変数は、式の中では数値として計算し、終わったら分類に戻す
    let columns = [...v.columns], rows = v.rows.map((r) => ({ ...r }));
    const errs = [];
    let made = 0;
    for (const f of p.formulas) {
      const name = (f.name || "").trim();
      if (!f.expr?.trim()) continue;
      if (!name) { errs.push("列の名前が空の式があります。"); continue; }
      try {
        const { values, column } = evalColumn(f.expr, columns, rows);
        rows.forEach((r, i) => (r[name] = values[i]));
        const col = { name, ...column, derivedFrom: f.expr };
        const at = columns.findIndex((c) => c.name === name);
        if (at >= 0) columns[at] = col; else columns.push(col);
        made++;
      } catch (e) { errs.push(`「${name}」：${e.message}`); }
    }
    if (errs.length) throw new UserError(errs.join("　"));
    for (const c of d.columns) if (c.flag && c.type === "cat" && columns.some((x) => x.name === c.name && x.flag)) {
      columns = columns.map((x) => (x.name === c.name ? c : x));
      for (const r of rows) if (r[c.name] != null) r[c.name] = String(r[c.name]);
    }
    node.state.badge = made ? `+${made}列` : "";
    return { Data: { ...d, columns, rows } };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const form = h("div", { class: "agg-form" });
    const chips = h("div", { class: "fx-chips" });
    const funcs = h("details", { class: "fx-funcs" }, h("summary", {}, "使える関数"), h("ul", {}, ...Object.entries(FUNCS).map(([k, f]) => h("li", {}, h("code", {}, k + "()"), " ", f.doc))));
    controls.append(form, h("span", { class: "f-label" }, "列名をクリックで式に入れる"), chips, funcs,
      note("列名は [列名] で囲みます。文字は \"…\" か「…」で書きます。比較 = ≠(!=) > ≧(>=)、and / or / not が使えます。欠損を含む計算は欠損になります。"));
    let lastFocus = null, sig = "";

    function buildForm() {
      const d = api.inputs.Data;
      form.innerHTML = ""; chips.innerHTML = "";
      if (!d) return;
      const P = api.params;
      for (const c of d.columns) {
        const b = h("button", { type: "button", class: "fx-chip" }, c.name);
        b.addEventListener("click", () => {
          const t = lastFocus || form.querySelector("textarea");
          if (!t) return;
          const ins = `[${c.name}]`, s = t.selectionStart ?? t.value.length;
          t.value = t.value.slice(0, s) + ins + t.value.slice(t.selectionEnd ?? s);
          t.focus(); t.selectionStart = t.selectionEnd = s + ins.length;
          t.dispatchEvent(new Event("input"));
        });
        chips.append(b);
      }
      P.formulas.forEach((f, i) => {
        const name = h("input", { type: "text", value: f.name, "aria-label": "新しい列の名前", placeholder: "列の名前" });
        const expr = h("textarea", { rows: 2, "aria-label": "式", placeholder: "例：[売上] / [客数]", spellcheck: "false" }, f.expr);
        const msg = h("small", { class: "fx-msg", role: "status" });
        const del = h("button", { type: "button", class: "mini-btn", "aria-label": "この式を消す" }, "×");
        const check = () => {
          if (!expr.value.trim()) { msg.textContent = ""; msg.className = "fx-msg"; return; }
          const cols = [...d.columns.map((c) => c.name), ...P.formulas.slice(0, i).map((x) => x.name)];
          try { compile(expr.value, cols); msg.textContent = "✓ 式は正しく読めます"; msg.className = "fx-msg ok"; }
          catch (e) { msg.textContent = "⚠ " + e.message; msg.className = "fx-msg ng"; }
        };
        let tm = 0;
        const commit = () => { clearTimeout(tm); tm = setTimeout(() => api.set({ formulas: P.formulas.map((x, j) => (j === i ? { name: name.value, expr: expr.value } : x)) }), 400); };
        expr.addEventListener("focus", () => (lastFocus = expr));
        expr.addEventListener("input", () => { check(); commit(); });
        name.addEventListener("input", commit);
        del.addEventListener("click", () => api.set({ formulas: P.formulas.filter((_, j) => j !== i) }));
        check();
        form.append(h("div", { class: "fx-row" }, h("div", { class: "fx-top" }, name, del), expr, msg));
      });
      const add = h("button", { type: "button", class: "mini-btn" }, "＋ 式を追加");
      add.addEventListener("click", () => api.set({ formulas: [...P.formulas, { name: `新しい列${P.formulas.length + 1}`, expr: "" }] }));
      form.append(add);
    }
    return {
      update() {
        const d = api.inputs.Data;
        const s = d ? d.columns.map((c) => c.name).join() + "|" + api.params.formulas.length : "";
        if (s !== sig) { sig = s; buildForm(); }
        const out = api.outputs.Data;
        if (!d || !out) return emptyView(view, api.node.message || "Data をつなぎ、左で式を書くと、ここに結果が出ます。");
        const added = out.columns.filter((c) => c.derivedFrom);
        const cols = [...added, ...d.columns.filter((c) => !added.some((a) => a.name === c.name)).slice(0, Math.max(2, 6 - added.length))];
        view.innerHTML = `<p class="pn-kpi">${added.length ? `計算した列：${added.map((c) => `<b>${esc(c.name)}</b>（${c.type === "num" ? "数値" : "カテゴリ"}）`).join("、")}` : "式を書くと、ここに新しい列が出ます。"}</p>
          <div class="mini-table"><table><thead><tr>${cols.map((c) => `<th class="${c.derivedFrom ? "is-new" : ""}">${esc(c.name)}</th>`).join("")}</tr></thead><tbody>${out.rows.slice(0, 10).map((r) => `<tr>${cols.map((c) => `<td class="${c.derivedFrom ? "is-new" : ""}">${r[c.name] == null ? '<i class="na">欠損</i>' : esc(typeof r[c.name] === "number" ? fmt(r[c.name]) : r[c.name])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      },
      canExport: () => !!api.outputs.Data,
      exportCSV: () => saveDataCSV(`${api.inputs.Data.name || "data"}_計算列`, api.outputs.Data),
    };
  },
});
