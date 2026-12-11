// charts/boxplot.js — 箱ひげ図（グループ別）。LK-07 箱のクリックで箱の範囲（Q1〜Q3）のデータに絞り込む
import { store, activeSelection } from "../store.js";
import { esc, fmt, pal, MAX_SERIES } from "../util.js";
import { bindTips } from "./tip.js";
import { boxStats, niceTicks, isNum } from "../ml/stats.js";

export function renderBoxPlot(el, o) {
  const { rows, col, group, groupValues, subset, activeKey, onBox } = o;
  const groups = group ? (groupValues?.length ? groupValues : [...new Set(rows.map((r) => r[group]).filter((v) => v != null))]) : ["全体"];
  const data = groups.map((g, k) => {
    const rs = rows.filter((r) => isNum(r[col]) && (!group || r[group] === g));
    return { key: g, rows: rs, st: boxStats(rs.map((r) => r[col])), color: group ? pal(k < MAX_SERIES ? k : -1) : pal(0) };
  }).filter((d) => d.st);
  if (!data.length) { el.innerHTML = `<p class="empty">数値がありません</p>`; return; }
  const W = Math.max(280, el.clientWidth || 420), rowH = Math.min(56, Math.max(34, 220 / data.length));
  const m = { l: 92, r: 16, t: 10, b: 34 }, H = m.t + m.b + rowH * data.length;
  let lo = Math.min(...data.map((d) => d.st.min)), hi = Math.max(...data.map((d) => d.st.max));
  if (hi === lo) hi = lo + 1;
  const pw = W - m.l - m.r, x = (v) => m.l + ((v - lo) / (hi - lo)) * pw;
  const sel = activeSelection(rows), hover = store.hover;
  let svg = `<svg class="box" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(col)} の箱ひげ図">`;
  for (const t of niceTicks(lo, hi, 5)) svg += `<line class="grid" x1="${Math.round(x(t)) + 0.5}" x2="${Math.round(x(t)) + 0.5}" y1="${m.t}" y2="${H - m.b}"/><text class="tick" x="${x(t)}" y="${H - m.b + 14}" text-anchor="middle">${fmt(t)}</text>`;
  data.forEach((d, i) => {
    const cy = m.t + rowH * i + rowH / 2, bh = Math.min(24, rowH * 0.5), s = d.st;
    svg += `<text class="tick" x="${m.l - 8}" y="${cy + 4}" text-anchor="end">${esc(String(d.key).slice(0, 10))}</text>`;
    svg += `<line x1="${x(s.lo)}" x2="${x(s.hi)}" y1="${cy}" y2="${cy}" stroke="var(--sub)" stroke-width="1"/>`;
    svg += `<line x1="${x(s.lo)}" x2="${x(s.lo)}" y1="${cy - bh / 3}" y2="${cy + bh / 3}" stroke="var(--sub)"/><line x1="${x(s.hi)}" x2="${x(s.hi)}" y1="${cy - bh / 3}" y2="${cy + bh / 3}" stroke="var(--sub)"/>`;
    const act = activeKey != null && activeKey === d.key;
    svg += `<rect class="box-hit${act ? " act" : ""}" data-i="${i}" x="${x(s.q1)}" y="${cy - bh / 2}" width="${Math.max(2, x(s.q3) - x(s.q1))}" height="${bh}" fill="${d.color}" fill-opacity="${sel ? 0.2 : 0.4}" rx="4" tabindex="0" role="button" aria-label="${esc(d.key)} の箱（${fmt(s.q1)}〜${fmt(s.q3)}）"></rect>`;
    svg += `<line x1="${x(s.q2)}" x2="${x(s.q2)}" y1="${cy - bh / 2}" y2="${cy + bh / 2}" stroke="var(--ink)" stroke-width="2"/>`;
    svg += `<path d="M${x(s.mean)} ${cy - 5}l4 5-4 5-4-5z" fill="var(--panel)" stroke="var(--ink)" stroke-width="1.2"/>`;
    for (const v of s.outliers.slice(0, 200)) svg += `<circle cx="${x(v)}" cy="${cy}" r="2.6" fill="none" stroke="var(--sub)"/>`;
    // 選択・部分集合・ホバー中のデータを点で重ねる
    const marks = d.rows.filter((r) => (sel && sel.has(r._id)) || (subset && subset.has(r._id)) || r._id === hover);
    for (const r of marks.slice(0, 600)) {
      const jit = (((r._id * 7919) % 100) / 100 - 0.5) * bh * 0.8;
      if (r._id === hover) svg += `<circle cx="${x(r[col])}" cy="${cy + jit}" r="7" fill="${d.color}" stroke="var(--ink)" stroke-width="2" class="blink"/>`;
      else svg += `<circle cx="${x(r[col])}" cy="${cy + jit}" r="4" fill="${d.color}" stroke="var(--panel)" stroke-width="2" paint-order="stroke"/>`;
    }
  });
  svg += `<text class="axis" x="${m.l + pw / 2}" y="${H - 4}" text-anchor="middle">${esc(col)}</text></svg>`;
  el.innerHTML = svg;
  el.querySelectorAll(".box-hit").forEach((b) => {
    const d = data[+b.dataset.i];
    const fire = (e) => onBox?.({ key: d.key, rows: d.rows.filter((r) => r[col] >= d.st.q1 && r[col] <= d.st.q3), label: `${col}：${d.key} の箱（${fmt(d.st.q1)}〜${fmt(d.st.q3)}）` }, e);
    b.addEventListener("click", fire);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
  });
  bindTips(el, ".box-hit", (b) => { const d = data[+b.dataset.i], s = d.st; return { value: `中央値 ${fmt(s.q2)}`, label: `${d.key}（${s.n.toLocaleString()}件）`, note: `平均 ${fmt(s.mean)}・箱 ${fmt(s.q1)}〜${fmt(s.q3)}・ひげ ${fmt(s.lo)}〜${fmt(s.hi)}` }; });
}
