// charts/bar.js — 棒・横棒・折れ線・面グラフ（SVG）。系列は色と模様（線種・点の形）でも区別する
import { esc, fmt, PALETTE, SHAPES, shapeSVG } from "../util.js";
import { niceTicks } from "../ml/stats.js";

const DASH = ["", "6 3", "2 3", "10 4 2 4", "1 2"];
const tick = (v) => (Math.abs(v) >= 1e6 ? fmt(v / 1e6) + "M" : Math.abs(v) >= 1e4 ? fmt(v / 1e3) + "k" : fmt(v));

/**
 * @param o.cats   横軸のラベル配列
 * @param o.series [{ name, values:[{ v, ids, sel }] }]（cats と同じ順）
 * @param o.kind   "bar" | "hbar" | "line" | "area"
 * @param o.stack  積み上げ
 * @param o.onBar  (catIndex, seriesIndex|null, event) => void
 */
export function renderBar(el, o) {
  const { cats, series, kind, stack, showValues } = o;
  const W = Math.max(280, el.clientWidth || 520), H = Math.max(200, (el.clientHeight || 320) - (series.length > 1 ? 30 : 4));
  const horiz = kind === "hbar";
  const longest = Math.max(1, ...cats.map((c) => String(c).length));
  const m = horiz ? { l: Math.min(160, 14 + longest * 11), r: 18, t: 14, b: 34 } : { l: 58, r: 14, t: 16, b: Math.min(90, 26 + (cats.length > 8 ? longest * 6 : 8)) };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const stacked = stack && series.length > 1 && kind !== "line";
  let lo = 0, hi = 0;
  cats.forEach((_, i) => {
    if (stacked) { let p = 0, n = 0; for (const s of series) { const v = s.values[i]?.v; if (v > 0) p += v; else if (v < 0) n += v; } hi = Math.max(hi, p); lo = Math.min(lo, n); }
    else for (const s of series) { const v = s.values[i]?.v; if (Number.isFinite(v)) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }
  });
  if (hi === lo) hi = lo + 1;
  const ticks = niceTicks(lo, hi, 5);
  const vmin = Math.min(lo, ticks[0]), vmax = Math.max(hi, ticks.at(-1));
  const V = (v) => (horiz ? ((v - vmin) / (vmax - vmin)) * iw : ih - ((v - vmin) / (vmax - vmin)) * ih);
  const band = (horiz ? ih : iw) / Math.max(1, cats.length);
  const C = (i) => i * band + band / 2;
  const parts = [];
  // 目盛りと格子
  for (const t of ticks) {
    const p = V(t);
    parts.push(horiz
      ? `<line class="grid" x1="${p}" x2="${p}" y1="0" y2="${ih}"/><text class="ax" x="${p}" y="${ih + 16}" text-anchor="middle">${tick(t)}</text>`
      : `<line class="grid" x1="0" x2="${iw}" y1="${p}" y2="${p}"/><text class="ax" x="-6" y="${p + 4}" text-anchor="end">${tick(t)}</text>`);
  }
  const every = Math.ceil(cats.length / Math.max(1, Math.floor((horiz ? ih : iw) / (horiz ? 16 : 22))));
  cats.forEach((c, i) => {
    if (i % every) return;
    const lab = esc(String(c).length > 18 ? String(c).slice(0, 17) + "…" : c);
    parts.push(horiz
      ? `<text class="ax" x="-6" y="${C(i) + 4}" text-anchor="end">${lab}</text>`
      : cats.length > 8 ? `<text class="ax" transform="translate(${C(i)},${ih + 12}) rotate(-40)" text-anchor="end">${lab}</text>` : `<text class="ax" x="${C(i)}" y="${ih + 16}" text-anchor="middle">${lab}</text>`);
  });
  const zero = V(Math.max(vmin, Math.min(0, vmax)));
  parts.push(horiz ? `<line class="axis" x1="${zero}" x2="${zero}" y1="0" y2="${ih}"/>` : `<line class="axis" x1="0" x2="${iw}" y1="${zero}" y2="${zero}"/>`);

  const color = (k) => PALETTE[k % PALETTE.length];
  if (kind === "line" || kind === "area") {
    series.forEach((s, k) => {
      const pts = s.values.map((x, i) => (Number.isFinite(x?.v) ? [C(i), V(x.v), i] : null));
      let base = null;
      if (stacked) { base = cats.map((_, i) => series.slice(0, k).reduce((a, t) => a + (t.values[i]?.v || 0), 0)); pts.forEach((p, i) => p && (p[1] = V(base[i] + s.values[i].v))); }
      const segs = [];
      let cur = [];
      for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
      if (cur.length) segs.push(cur);
      for (const sg of segs) {
        const d = sg.map((p, j) => `${j ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
        if (kind === "area") {
          const bottom = stacked ? sg.map((p) => [p[0], V(base[p[2]])]).reverse() : [[sg.at(-1)[0], zero], [sg[0][0], zero]];
          parts.push(`<path d="${d}${bottom.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("")}Z" fill="${color(k)}" fill-opacity=".22" stroke="none"/>`);
        }
        parts.push(`<path d="${d}" fill="none" stroke="${color(k)}" stroke-width="2.4" stroke-dasharray="${DASH[k % DASH.length]}"/>`);
      }
      pts.forEach((p) => {
        if (!p) return;
        const x = s.values[p[2]], sel = x.sel > 0;
        parts.push(`<g class="bar-hit" data-i="${p[2]}" data-k="${k}" tabindex="0" role="button" aria-label="${esc(cats[p[2]])} ${esc(s.name)}：${fmt(x.v)}"><title>${esc(cats[p[2]])}${series.length > 1 ? "／" + esc(s.name) : ""}：${fmt(x.v)}（${x.ids.length}件）</title>
          <circle cx="${p[0]}" cy="${p[1]}" r="12" fill="transparent"/>${marker(SHAPES[k % SHAPES.length], p[0], p[1], sel ? 6 : 4, sel ? "#f97316" : color(k))}</g>`);
        if (showValues) parts.push(`<text class="val" x="${p[0]}" y="${p[1] - 8}" text-anchor="middle">${tick(x.v)}</text>`);
      });
    });
  } else {
    const nS = stacked ? 1 : series.length, bw = Math.max(2, (band * 0.78) / nS);
    cats.forEach((_, i) => {
      let pos = 0, neg = 0;
      series.forEach((s, k) => {
        const x = s.values[i];
        if (!x || !Number.isFinite(x.v)) return;
        let a, b;
        if (stacked) { if (x.v >= 0) { a = pos; b = pos += x.v; } else { a = neg; b = neg += x.v; } }
        else { a = 0; b = x.v; }
        const off = stacked ? -bw / 2 : -band * 0.39 + k * bw;
        const p0 = V(a), p1 = V(b);
        const rect = horiz ? { x: Math.min(p0, p1), y: C(i) + off, w: Math.abs(p1 - p0), h: bw - 1 } : { x: C(i) + off, y: Math.min(p0, p1), w: bw - 1, h: Math.abs(p1 - p0) };
        const frac = x.ids.length ? x.sel / x.ids.length : 0;
        const pat = series.length > 1 && k % 3 === 1 ? ` style="fill:url(#hatch)"` : "";
        parts.push(`<g class="bar-hit" data-i="${i}" data-k="${k}" tabindex="0" role="button" aria-label="${esc(cats[i])} ${esc(s.name)}：${fmt(x.v)}"><title>${esc(cats[i])}${series.length > 1 ? "／" + esc(s.name) : ""}：${fmt(x.v)}（${x.ids.length}件${x.sel ? `・うち選択 ${x.sel}件` : ""}）</title>
          <rect x="${rect.x}" y="${rect.y}" width="${Math.max(0.5, rect.w)}" height="${Math.max(0.5, rect.h)}" rx="2" fill="${color(k)}" fill-opacity="${frac ? 0.45 : 0.9}"/>${pat ? `<rect x="${rect.x}" y="${rect.y}" width="${Math.max(0.5, rect.w)}" height="${Math.max(0.5, rect.h)}"${pat}/>` : ""}
          ${frac ? (horiz ? `<rect class="bar-sel" x="${rect.x}" y="${rect.y}" width="${rect.w * frac}" height="${rect.h}"/>` : `<rect class="bar-sel" x="${rect.x}" y="${rect.y + rect.h * (1 - frac)}" width="${rect.w}" height="${rect.h * frac}"/>`) : ""}</g>`);
        if (showValues && !stacked) parts.push(horiz ? `<text class="val" x="${rect.x + rect.w + 4}" y="${rect.y + rect.h / 2 + 4}">${tick(x.v)}</text>` : `<text class="val" x="${rect.x + rect.w / 2}" y="${rect.y - 4}" text-anchor="middle">${tick(x.v)}</text>`);
      });
    });
  }
  if (o.yLabel) parts.push(horiz ? `<text class="ax-t" x="${iw / 2}" y="${ih + 30}" text-anchor="middle">${esc(o.yLabel)}</text>` : `<text class="ax-t" transform="translate(${-m.l + 12},${ih / 2}) rotate(-90)" text-anchor="middle">${esc(o.yLabel)}</text>`);
  el.innerHTML = `<svg class="bar-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || "グラフ")}">
    <defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,.55)" stroke-width="2"/></pattern></defs>
    <g transform="translate(${m.l},${m.t})">${parts.join("")}</g></svg>`;
  const legend = series.length > 1 ? `<div class="sc-legend">${series.map((s, k) => `<span>${shapeSVG(SHAPES[k % SHAPES.length], color(k))}${esc(s.name)}</span>`).join("")}</div>` : "";
  el.insertAdjacentHTML("beforeend", legend);
  el.querySelectorAll(".bar-hit").forEach((g) => {
    const fire = (e) => o.onBar?.(+g.dataset.i, series.length > 1 ? +g.dataset.k : null, e);
    g.addEventListener("click", fire);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
  });
}
function marker(shape, x, y, r, fill) {
  if (shape === "square") return `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="${fill}"/>`;
  if (shape === "triangle") return `<path d="M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}L${x - r * 1.1},${y + r * 0.8}Z" fill="${fill}"/>`;
  if (shape === "diamond") return `<path d="M${x},${y - r * 1.3}L${x + r * 1.3},${y}L${x},${y + r * 1.3}L${x - r * 1.3},${y}Z" fill="${fill}"/>`;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
}
