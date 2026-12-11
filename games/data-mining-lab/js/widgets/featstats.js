// widgets/featstats.js — Feature Statistics：列ごとの平均・分散・欠損数・分布のミニグラフ
import { register } from "../registry.js";
import { esc, fmt, PALETTE } from "../util.js";
import { numValues, mean, variance, extent } from "../ml/stats.js";
import { miniHist } from "../charts/heatmap.js";
import { emptyView } from "./_shared.js";
import { requestAxis, viewRows } from "../store.js";

register({
  type: "featstats", name: "Feature Statistics", category: "prep", icon: "📐",
  desc: "列ごとの平均・ばらつき・欠損の数と分布をまとめて見ます。列名をクリックすると散布図の X 軸になります。",
  help: "欠損値",
  inputs: [{ name: "Data", type: "Data" }],
  outputs: [{ name: "Data", type: "Data" }],
  panelSize: [700, 420],
  run: (inp) => ({ Data: inp.Data }),
  renderPanel(el, api) {
    const box = document.createElement("div");
    box.className = "pn-fill scroll";
    el.append(box);
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-x]");
      if (b) requestAxis({ x: b.dataset.x, from: api.node.id });
    });
    function update() {
      const d = api.inputs.Data;
      if (!d) return emptyView(box);
      const rows = viewRows(d.rows, api.node.id);
      box.innerHTML = `<table class="fs"><thead><tr><th>列</th><th>型</th><th>平均</th><th>分散</th><th>最小〜最大</th><th>欠損</th><th>分布</th></tr></thead><tbody>${d.columns.map((c) => {
        const miss = rows.filter((r) => r[c.name] == null).length;
        const missCell = `<td class="${miss ? "warn" : ""}">${miss}${miss ? ` <small>(${Math.round((miss / rows.length) * 100)}%)</small>` : ""}</td>`;
        if (c.type === "num") {
          const v = numValues(rows, c.name), [lo, hi] = extent(v), nb = 14, cnt = new Array(nb).fill(0);
          for (const x of v) cnt[Math.min(nb - 1, Math.floor(((x - lo) / (hi - lo || 1)) * nb))]++;
          return `<tr><td><button type="button" class="link-btn" data-x="${esc(c.name)}" title="散布図の X 軸にする">${esc(c.name)}</button>${c.name === d.target ? " 🎯" : ""}</td><td>数値</td><td>${fmt(mean(v))}</td><td>${fmt(variance(v))}</td><td>${fmt(lo)}〜${fmt(hi)}</td>${missCell}<td>${miniHist(cnt)}</td></tr>`;
        }
        const cnt = {};
        for (const r of rows) if (r[c.name] != null) cnt[r[c.name]] = (cnt[r[c.name]] || 0) + 1;
        const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]);
        return `<tr><td><button type="button" class="link-btn" data-x="${esc(c.name)}">${esc(c.name)}</button>${c.name === d.target ? " 🎯" : ""}</td><td>カテゴリ</td><td colspan="2">${top.length}種類（最多：${esc(top[0]?.[0] ?? "—")}）</td><td>—</td>${missCell}<td>${miniHist(top.slice(0, 12).map((t) => t[1]), PALETTE[1])}</td></tr>`;
      }).join("")}</tbody></table>`;
    }
    api.on("filter", ({ source }) => source !== api.node.id && update());
    return { update };
  },
});
