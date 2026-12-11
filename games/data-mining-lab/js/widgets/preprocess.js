// widgets/preprocess.js — Preprocess：欠損値補完、標準化、カテゴリ変数の One-Hot 化
import { register, UserError } from "../registry.js";
import { esc, fmt } from "../util.js";
import { numValues, mean, std, median, isNum } from "../ml/stats.js";
import { emptyView } from "./_shared.js";
import { layout, select, toggle, note } from "../ui.js";

register({
  type: "preprocess", name: "Preprocess", category: "prep", icon: "🧹",
  desc: "モデルが学びやすいようにデータを整えます。",
  help: "標準化",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data" }],
  params: { impute: "mean", standardize: true, onehot: false },
  panelSize: [640, 420],
  run(inp, p, node) {
    const d = inp.Data;
    const feats = d.columns.filter((c) => c.name !== d.target && !c.ignore);
    let rows = d.rows.map((r) => ({ ...r }));
    const report = [];
    if (p.impute === "drop") {
      const before = rows.length;
      rows = rows.filter((r) => feats.every((c) => r[c.name] != null));
      report.push({ kind: "drop", n: before - rows.length });
      if (!rows.length) throw new UserError("欠損のある行を除いたら、行がなくなりました。「平均で補完」を選んでください。");
    }
    let columns = [...d.columns];
    for (const c of feats) {
      if (c.type === "num") {
        const vals = numValues(d.rows, c.name);
        const fill = p.impute === "median" ? median(vals) : mean(vals);
        let filled = 0;
        if (p.impute === "mean" || p.impute === "median") for (const r of rows) if (!isNum(r[c.name])) { r[c.name] = isNum(fill) ? fill : 0; filled++; }
        const after = numValues(rows, c.name), m = mean(after), s = std(after) || 1;
        if (p.standardize) for (const r of rows) if (isNum(r[c.name])) r[c.name] = (r[c.name] - m) / s;
        report.push({ col: c.name, type: "num", filled, m0: mean(vals), s0: std(vals), m1: p.standardize ? 0 : m, s1: p.standardize ? 1 : s });
      } else {
        let filled = 0;
        if (p.impute === "mean" || p.impute === "median") {
          const cnt = {};
          for (const r of d.rows) if (r[c.name] != null) cnt[r[c.name]] = (cnt[r[c.name]] || 0) + 1;
          const mode = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0];
          for (const r of rows) if (r[c.name] == null) { r[c.name] = mode; filled++; }
        }
        report.push({ col: c.name, type: "cat", filled, onehot: p.onehot ? c.values?.length || 0 : 0 });
      }
    }
    if (p.onehot) {
      const out = [];
      for (const c of columns) {
        if (c.type !== "cat" || c.name === d.target || c.ignore) { out.push(c); continue; }
        for (const v of c.values || []) {
          const name = `${c.name}=${v}`;
          out.push({ name, type: "num", label: name });
          for (const r of rows) r[name] = r[c.name] === v ? 1 : 0;
        }
      }
      columns = out;
    }
    node.state.report = report;
    return { Data: { ...d, columns, rows, raw: false } };
  },
  renderPanel(el, api) {
    const { controls, view } = layout(el);
    controls.append(
      select({ label: "欠損値", help: "欠損値", value: api.params.impute, options: [{ value: "mean", label: "平均で補完（カテゴリは最頻値）" }, { value: "median", label: "中央値で補完" }, { value: "drop", label: "欠損のある行を除く" }, { value: "none", label: "何もしない" }], onChange: (v) => api.set({ impute: v }) }),
      toggle({ label: "標準化（平均0・ばらつき1）", help: "標準化", value: api.params.standardize, onChange: (v) => api.set({ standardize: v }) }),
      toggle({ label: "カテゴリを One-Hot 化", help: "One-Hot", value: api.params.onehot, onChange: (v) => api.set({ onehot: v }) }),
      note("モデル（kNN など）は、ここで整えなくても内部で同じ処理をします。違いを見比べたいときに使いましょう。"));
    return {
      update() {
        const d = api.outputs.Data, rep = api.node.state.report;
        if (!d || !rep) return emptyView(view);
        const drop = rep.find((r) => r.kind === "drop");
        view.innerHTML = `<p class="pn-kpi">出力：${d.rows.length}行 × ${d.columns.length}列${drop ? `（欠損のある ${drop.n}行を除外）` : ""}</p>
          <div class="mini-table"><table><thead><tr><th>列</th><th>補完した数</th><th>平均（前→後）</th><th>標準偏差（前→後）</th></tr></thead><tbody>
          ${rep.filter((r) => r.col).map((r) => `<tr><td>${esc(r.col)}</td><td>${r.filled || "—"}</td>${r.type === "num" ? `<td>${fmt(r.m0)} → <b>${fmt(r.m1)}</b></td><td>${fmt(r.s0)} → <b>${fmt(r.s1)}</b></td>` : `<td colspan="2">${r.onehot ? `One-Hot で ${r.onehot}列に分割` : "カテゴリ"}</td>`}</tr>`).join("")}
          </tbody></table></div>`;
      },
    };
  },
});
