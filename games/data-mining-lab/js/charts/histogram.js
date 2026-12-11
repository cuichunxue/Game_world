// charts/histogram.js — ヒストグラム（目的変数で色分け）
// LK-07 棒のクリックでその範囲に絞り込み / LK-10 他のビューで選んだデータを棒の中に色付きで重ねる
import { store, activeSelection } from "../store.js";
import { esc, fmt, PALETTE } from "../util.js";
import { niceTicks, isNum } from "../ml/stats.js";

/** 棒（ビン）を作る */
export function makeBins(rows, col, colType, nbins, values) {
  if (colType === "cat") {
    const cats = values?.length ? values : [...new Set(rows.map((r) => r[col]).filter((v) => v != null))];
    const idx = new Map(cats.map((c, i) => [c, i]));
    const bins = cats.map((c) => ({ label: String(c), key: c, rows: [] }));
    for (const r of rows) if (idx.has(r[col])) bins[idx.get(r[col])].rows.push(r);
    return { bins, cat: true };
  }
  let lo = Infinity, hi = -Infinity;
  for (const r of rows) { const v = r[col]; if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  if (!(hi >= lo)) return { bins: [], cat: false };
  if (hi === lo) hi = lo + 1;
  const w = (hi - lo) / nbins;
  const bins = Array.from({ length: nbins }, (_, i) => ({ lo: lo + i * w, hi: lo + (i + 1) * w, rows: [] }));
  for (const r of rows) {
    const v = r[col];
    if (!isNum(v)) continue;
    bins[Math.min(nbins - 1, Math.floor((v - lo) / w))].rows.push(r);
  }
  for (const b of bins) b.label = `${fmt(b.lo)}〜${fmt(b.hi)}`;
  return { bins, cat: false, lo, hi };
}

/**
 * @param el コンテナ
 * @param o { rows, col, colType, values, bins, colorCol, colorValues, subset, activeKey, onBar(bin, e) }
 */
export function renderHistogram(el, o) {
  const W = Math.max(260, el.clientWidth || 420), H = Math.max(180, el.clientHeight || 260);
  const m = { l: 44, r: 10, t: 10, b: o.colType === "cat" ? 44 : 36 };
  const { bins } = makeBins(o.rows, o.col, o.colType, o.bins, o.values);
  if (!bins.length) { el.innerHTML = `<p class="empty">数値がありません</p>`; return []; }
  const sel = activeSelection(o.rows);
  const cats = o.colorValues || [];
  const max = Math.max(1, ...bins.map((b) => b.rows.length));
  const pw = W - m.l - m.r, ph = H - m.t - m.b, bw = pw / bins.length;
  const yt = niceTicks(0, max, 4);
  const y = (v) => m.t + ph - (v / max) * ph;
  let svg = `<svg class="hist" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.col)} のヒストグラム">`;
  svg += `<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="5" fill="currentColor" opacity=".55"/></pattern></defs>`;
  for (const t of yt) svg += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${m.l - 5}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`;
  const hover = store.hover;
  bins.forEach((b, i) => {
    const x = m.l + i * bw + 1, w = Math.max(1, bw - 2);
    // 目的変数で積み上げ
    const groups = o.colorCol && cats.length ? cats.map((c) => b.rows.filter((r) => r[o.colorCol] === c)) : [b.rows];
    let acc = 0;
    groups.forEach((g, k) => {
      if (!g.length) return;
      const color = o.colorCol && cats.length ? PALETTE[k % PALETTE.length] : "#3b82f6";
      const ns = sel ? g.filter((r) => sel.has(r._id)).length : g.length;
      const y0 = y(acc), y1 = y(acc + g.length), ys = y(acc + ns);
      if (sel) {
        svg += `<rect x="${x}" y="${y1}" width="${w}" height="${ys - y1}" fill="${color}" opacity=".22"/>`;
        if (ns) svg += `<rect x="${x}" y="${ys}" width="${w}" height="${y0 - ys}" fill="${color}" stroke="var(--ink)" stroke-width="1"/>`;
      } else svg += `<rect x="${x}" y="${y1}" width="${w}" height="${y0 - y1}" fill="${color}" opacity=".88"/>`;
      acc += g.length;
    });
    // Selection 入力（部分集合）は斜線で示す
    if (o.subset) {
      const ns = b.rows.filter((r) => o.subset.has(r._id)).length;
      if (ns) svg += `<rect x="${x}" y="${y(ns)}" width="${w}" height="${y(0) - y(ns)}" fill="url(#hatch)" style="color:var(--ink)"/>`;
    }
    const isHover = hover != null && b.rows.some((r) => r._id === hover);
    const active = o.activeKey != null && o.activeKey === (b.key ?? b.lo);
    svg += `<rect class="bar-hit${isHover ? " hov" : ""}${active ? " act" : ""}" data-i="${i}" x="${x - 1}" y="${m.t}" width="${w + 2}" height="${ph}" tabindex="0" role="button" aria-label="${esc(b.label)}：${b.rows.length}件"><title>${esc(b.label)}：${b.rows.length}件${sel ? `（選択 ${b.rows.filter((r) => sel.has(r._id)).length}件）` : ""}</title></rect>`;
    if (o.colType === "cat") svg += `<text class="tick" x="${x + w / 2}" y="${H - m.b + 14}" text-anchor="middle">${esc(b.label.length > 8 ? b.label.slice(0, 7) + "…" : b.label)}</text>`;
  });
  if (o.colType !== "cat") {
    const lo = bins[0].lo, hi = bins[bins.length - 1].hi;
    for (const t of niceTicks(lo, hi, Math.max(2, Math.floor(pw / 70)))) {
      const x = m.l + ((t - lo) / (hi - lo)) * pw;
      svg += `<text class="tick" x="${x}" y="${H - m.b + 14}" text-anchor="middle">${fmt(t)}</text>`;
    }
  }
  svg += `<text class="axis" x="${m.l + pw / 2}" y="${H - 4}" text-anchor="middle">${esc(o.col)}</text>`;
  svg += `<line class="axisline" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}"/></svg>`;
  el.innerHTML = svg;
  el.querySelectorAll(".bar-hit").forEach((r) => {
    const fire = (e) => o.onBar?.(bins[+r.dataset.i], e);
    r.addEventListener("click", fire);
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
  });
  return bins;
}
