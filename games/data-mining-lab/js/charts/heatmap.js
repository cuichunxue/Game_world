// charts/heatmap.js — 相関ヒートマップ・ミニヒストグラム
import { esc, fmt } from "../util.js";
import { isNum } from "../ml/stats.js";

/** -1 青 〜 0 白 〜 +1 赤 */
export function divColor(r) {
  if (!isNum(r)) return "#d1d5db";
  const t = Math.max(-1, Math.min(1, r));
  const a = Math.abs(t);
  const c = t > 0 ? [220, 38, 38] : [37, 99, 235];
  const mix = (v) => Math.round(255 + (v - 255) * a);
  return `rgb(${mix(c[0])},${mix(c[1])},${mix(c[2])})`;
}

export function renderHeatmap(el, { names, matrix, active, onCell }) {
  const n = names.length;
  const cell = Math.max(30, Math.min(64, Math.floor(((el.clientWidth || 420) - 110) / Math.max(1, n))));
  const L = 104, T = 92, W = L + cell * n + 8, H = T + cell * n + 8;
  let svg = `<svg class="heat" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="grid" aria-label="相関ヒートマップ">`;
  names.forEach((nm, i) => {
    const s = esc(nm.length > 9 ? nm.slice(0, 8) + "…" : nm);
    svg += `<text class="tick" x="${L - 6}" y="${T + cell * i + cell / 2 + 4}" text-anchor="end">${s}</text>`;
    svg += `<text class="tick" transform="translate(${L + cell * i + cell / 2 + 4},${T - 6}) rotate(-50)">${s}</text>`;
  });
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const r = matrix[i][j], x = L + cell * j, y = T + cell * i;
    const act = active && ((active[0] === names[j] && active[1] === names[i]));
    svg += `<g class="hm-cell${act ? " act" : ""}" data-i="${i}" data-j="${j}" tabindex="0" role="gridcell" aria-label="${esc(names[i])} と ${esc(names[j])} の相関 ${fmt(r)}">
      <rect x="${x + 1}" y="${y + 1}" width="${cell - 2}" height="${cell - 2}" rx="4" fill="${divColor(r)}"/>
      <text x="${x + cell / 2}" y="${y + cell / 2 + 4}" text-anchor="middle" class="hm-val" fill="${Math.abs(r) > 0.6 ? "#fff" : "#111"}">${isNum(r) ? r.toFixed(2) : "—"}</text>
      <title>${esc(names[i])} × ${esc(names[j])}：r = ${isNum(r) ? r.toFixed(3) : "—"}</title></g>`;
  }
  svg += `</svg>`;
  el.innerHTML = svg;
  el.querySelectorAll(".hm-cell").forEach((g) => {
    const fire = () => onCell?.(names[+g.dataset.j], names[+g.dataset.i]);
    g.addEventListener("click", fire);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(); } });
  });
}

/** 分布のミニグラフ（Feature Statistics 用） */
export function miniHist(counts, color = "#3b82f6", w = 90, h = 26) {
  const max = Math.max(1, ...counts), bw = w / Math.max(1, counts.length);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${counts
    .map((c, i) => `<rect x="${i * bw + 0.5}" y="${h - (c / max) * h}" width="${Math.max(1, bw - 1)}" height="${(c / max) * h}" fill="${color}"/>`)
    .join("")}</svg>`;
}
