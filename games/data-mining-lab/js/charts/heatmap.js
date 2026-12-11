// charts/heatmap.js — 相関ヒートマップ・ミニヒストグラム
import { esc, fmt, pal, divergeCSS } from "../util.js";
import { bindTips } from "./tip.js";
import { isNum } from "../ml/stats.js";

/** -1 青 〜 0 灰 〜 +1 赤（2 色＋灰色の中点。CSS の color-mix なのでダークモードにも追従） */
export const divColor = divergeCSS;

export function renderHeatmap(el, { names, matrix, active, onCell }) {
  const n = names.length;
  const cell = Math.max(30, Math.min(64, Math.floor(((el.clientWidth || 420) - 110) / Math.max(1, n))));
  const L = 104, T = 92, W = Math.max(L + cell * n + 8, 300), H = T + cell * n + 44;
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
      <text x="${x + cell / 2}" y="${y + cell / 2 + 4}" text-anchor="middle" class="hm-val" fill="${isNum(r) && Math.abs(r) > 0.6 ? "#fff" : "var(--ink)"}">${isNum(r) ? r.toFixed(2) : "—"}</text></g>`;
  }
  // 色の目盛り（-1 〜 0 〜 +1）
  const lw = Math.min(220, cell * n), lx = L, ly = T + cell * n + 14;
  for (let s2 = 0; s2 < 20; s2++) svg += `<rect x="${lx + (s2 * lw) / 20}" y="${ly}" width="${lw / 20 + 0.5}" height="8" fill="${divColor(-1 + (s2 + 0.5) / 10)}"/>`;
  svg += `<text class="tick" x="${lx}" y="${ly + 22}" text-anchor="start">−1 負の相関</text><text class="tick" x="${lx + lw / 2}" y="${ly + 22}" text-anchor="middle">0</text><text class="tick" x="${lx + lw}" y="${ly + 22}" text-anchor="end">+1 正の相関</text>`;
  svg += `</svg>`;
  el.innerHTML = svg;
  bindTips(el, ".hm-cell", (g) => { const i = +g.dataset.i, j = +g.dataset.j, r = matrix[i][j]; return { value: `r = ${isNum(r) ? r.toFixed(3) : "—"}`, label: `${names[i]} × ${names[j]}`, note: i === j ? "" : "クリックで散布図の軸に設定" }; });
  el.querySelectorAll(".hm-cell").forEach((g) => {
    const fire = () => onCell?.(names[+g.dataset.j], names[+g.dataset.i]);
    g.addEventListener("click", fire);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(); } });
  });
}

/** 分布のミニグラフ（Feature Statistics 用） */
export function miniHist(counts, color = pal(0), w = 90, h = 26) {
  const max = Math.max(1, ...counts), bw = w / Math.max(1, counts.length);
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${counts
    .map((c, i) => `<rect x="${i * bw + 0.5}" y="${h - (c / max) * h}" width="${Math.max(1, bw - 1)}" height="${(c / max) * h}" fill="${color}"/>`)
    .join("")}</svg>`;
}
