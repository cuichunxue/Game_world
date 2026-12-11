// charts/histogram.js — ヒストグラム（目的変数で色分け）
// LK-07 棒のクリックでその範囲に絞り込み / LK-10 他のビューで選んだデータを棒の中に色付きで重ねる
import { store, activeSelection } from "../store.js";
import { esc, fmt, pal, MAX_SERIES } from "../util.js";
import { bindTips } from "./tip.js";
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
 * dataviz スキルの仕様：隣り合う棒は 2px の隙間、値の端だけ 4px 角丸、積み上げの境目も 2px の隙間。
 * 目的変数の色は固定順 8 色まで（超えたら「その他」）。Selection 入力（部分集合）は斜線ではなく、件数の位置に濃い線を引く。
 */
export function renderHistogram(el, o) {
  const W = Math.max(260, el.clientWidth || 420), H = Math.max(180, el.clientHeight || 260);
  const m = { l: 44, r: 10, t: 10, b: o.colType === "cat" ? 44 : 36 };
  const { bins } = makeBins(o.rows, o.col, o.colType, o.bins, o.values);
  if (!bins.length) { el.innerHTML = `<p class="empty">数値がありません</p>`; return []; }
  const sel = activeSelection(o.rows);
  const groupsOf = histGroups(o.colorCol, o.colorValues);
  const max = Math.max(1, ...bins.map((b) => b.rows.length));
  const pw = W - m.l - m.r, ph = H - m.t - m.b, slot = pw / bins.length;
  const isCat = o.colType === "cat";
  const bw = Math.max(1, isCat ? Math.min(24, slot * 0.8) : slot - 2);
  const yt = niceTicks(0, max, 4);
  const y = (v) => m.t + ph - (v / max) * ph;
  let svg = `<svg class="hist" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.col)} のヒストグラム">`;
  for (const t of yt) svg += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Math.round(y(t)) + 0.5}" y2="${Math.round(y(t)) + 0.5}"/><text class="tick" x="${m.l - 5}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`;
  const hover = store.hover;
  bins.forEach((b, i) => {
    const x = m.l + i * slot + (slot - bw) / 2;
    const groups = groupsOf.split(b.rows);
    const last = groups.reduce((a, g, k) => (g.length ? k : a), -1);
    let acc = 0;
    groups.forEach((g, k) => {
      if (!g.length) return;
      const color = groupsOf.color(k);
      const ns = sel ? g.filter((r) => sel.has(r._id)).length : g.length;
      const gap = acc > 0 ? 2 : 0;
      const yb = y(acc) - gap, yt1 = y(acc + g.length), round = k === last;
      const h1 = Math.max(0.5, yb - yt1);
      if (sel) {
        svg += `<path d="${topRound(x, yt1, bw, h1, round)}" fill="${color}" fill-opacity=".25"/>`;
        if (ns) { const hs = Math.max(0.5, (ns / g.length) * h1); svg += `<path d="${topRound(x, yb - hs, bw, hs, round && ns === g.length)}" fill="${color}"/>`; }
      } else svg += `<path d="${topRound(x, yt1, bw, h1, round)}" fill="${color}"/>`;
      acc += g.length;
    });
    // Selection 入力（部分集合）の件数：棒の中に濃い線で示す
    if (o.subset) {
      const ns = b.rows.filter((r) => o.subset.has(r._id)).length;
      if (ns) svg += `<line class="subset-cap" x1="${x}" x2="${x + bw}" y1="${y(ns)}" y2="${y(ns)}"/>`;
    }
    const isHover = hover != null && b.rows.some((r) => r._id === hover);
    const active = o.activeKey != null && o.activeKey === (b.key ?? b.lo);
    svg += `<rect class="bar-hit${isHover ? " hov" : ""}${active ? " act" : ""}" data-i="${i}" x="${m.l + i * slot}" y="${m.t}" width="${slot}" height="${ph}" tabindex="0" role="button" aria-label="${esc(b.label)}：${b.rows.length}件"></rect>`;
    if (isCat) svg += `<text class="tick" x="${x + bw / 2}" y="${H - m.b + 14}" text-anchor="middle">${esc(b.label.length > 8 ? b.label.slice(0, 7) + "…" : b.label)}</text>`;
  });
  if (!isCat) {
    const lo = bins[0].lo, hi = bins[bins.length - 1].hi;
    for (const t of niceTicks(lo, hi, Math.max(2, Math.floor(pw / 70)))) {
      const x = m.l + ((t - lo) / (hi - lo)) * pw;
      svg += `<text class="tick" x="${x}" y="${H - m.b + 14}" text-anchor="middle">${fmt(t)}</text>`;
    }
  }
  svg += `<text class="axis" x="${m.l + pw / 2}" y="${H - 4}" text-anchor="middle">${esc(o.col)}</text>`;
  svg += `<line class="axisline" x1="${m.l}" x2="${W - m.r}" y1="${Math.round(m.t + ph) + 0.5}" y2="${Math.round(m.t + ph) + 0.5}"/></svg>`;
  el.innerHTML = svg;
  const tipOf = (b) => {
    const n = b.rows.length;
    const note = [sel ? `選択 ${b.rows.filter((r) => sel.has(r._id)).length.toLocaleString()}件` : "", o.subset ? `Selection 入力 ${b.rows.filter((r) => o.subset.has(r._id)).length.toLocaleString()}件` : ""].filter(Boolean).join("・");
    if (!o.colorCol || !groupsOf.names.length) return { value: `${n.toLocaleString()}件`, label: b.label, note };
    const gs = groupsOf.split(b.rows);
    return { title: `${b.label}　計 ${n.toLocaleString()}件`, rows: gs.map((g, k) => ({ color: groupsOf.color(k), label: groupsOf.names[k], value: `${g.length.toLocaleString()}件` })).filter((r, k) => gs[k].length), note };
  };
  el.querySelectorAll(".bar-hit").forEach((r) => {
    const b = bins[+r.dataset.i];
    const fire = (e) => o.onBar?.(b, e);
    r.addEventListener("click", fire);
    r.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
  });
  bindTips(el, ".bar-hit", (r) => tipOf(bins[+r.dataset.i]));
  return bins;
}

/** 目的変数での色分け（8 種類を超えたら 8 番目以降を「その他」にまとめる） */
export function histGroups(colorCol, colorValues) {
  const cats = colorCol && colorValues?.length ? colorValues : [];
  if (!cats.length) return { names: [], color: () => pal(0), split: (rows) => [rows] };
  const fold = cats.length > MAX_SERIES, keep = fold ? MAX_SERIES - 1 : cats.length;
  const idx = new Map(cats.map((c, i) => [c, Math.min(i, keep)]));
  const names = [...cats.slice(0, keep).map(String), ...(fold ? [`その他（${cats.length - keep}種類）`] : [])];
  return {
    names,
    color: (k) => (k < keep ? pal(k) : pal(-1)),
    split(rows) { const gs = names.map(() => []); for (const r of rows) { const k = idx.get(r[colorCol]); if (k != null) gs[k].push(r); } return gs; },
  };
}
function topRound(x, y, w, h, round) {
  const r = round ? Math.min(4, w / 2, h) : 0;
  if (r <= 0.3) return `M${x},${y}h${w}v${h}h${-w}Z`;
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}
