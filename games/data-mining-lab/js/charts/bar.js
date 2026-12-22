// charts/bar.js — 棒・横棒・折れ線・面グラフ（SVG）
// dataviz スキルの仕様：棒は太さ 24px まで・値の端だけ 4px 角丸（基線側は四角）・隣り合う棒と積み上げの間は 2px の隙間、
// 線は 2px、点は半径 4px＋2px の背景色の縁、面は 10% の薄い塗り、格子は 1px の実線。系列は固定順の色＋点の形で区別し、2 系列以上で凡例。
// ホバー：棒は棒ごと、折れ線・面は縦の十字線がいちばん近い X に吸い付き、その X の全系列の値を出す（値が先、名前が後）。
import { esc, fmt, pal, SHAPES } from "../util.js";
import { niceTicks } from "../ml/stats.js";
import { showTip, showTipAt, hideTip } from "./tip.js";

const BAR_MAX = 24, GAP = 2, R = 4;
const tickOf = (v) => (Math.abs(v) >= 1e6 ? fmt(v / 1e6) + "M" : Math.abs(v) >= 1e4 ? fmt(v / 1e3) + "K" : fmt(v));

/** 値の端（end）だけ角丸の棒。end: "top" | "bottom" | "left" | "right" */
function barPath(x, y, w, h, end, round) {
  const r = round ? Math.min(R, w / 2, h / 2) : 0;
  if (r <= 0.3) return `M${x},${y}h${w}v${h}h${-w}Z`;
  const X1 = x + w, Y1 = y + h;
  switch (end) {
    case "top": return `M${x},${Y1}V${y + r}Q${x},${y} ${x + r},${y}H${X1 - r}Q${X1},${y} ${X1},${y + r}V${Y1}Z`;
    case "bottom": return `M${x},${y}V${Y1 - r}Q${x},${Y1} ${x + r},${Y1}H${X1 - r}Q${X1},${Y1} ${X1},${Y1 - r}V${y}Z`;
    case "right": return `M${x},${y}H${X1 - r}Q${X1},${y} ${X1},${y + r}V${Y1 - r}Q${X1},${Y1} ${X1 - r},${Y1}H${x}Z`;
    default: return `M${X1},${y}H${x + r}Q${x},${y} ${x},${y + r}V${Y1 - r}Q${x},${Y1} ${x + r},${Y1}H${X1}Z`;
  }
}
function marker(shape, x, y, r, fill, cls = "mk") {
  const a = `class="${cls}" fill="${fill}"`;
  if (shape === "square") return `<rect ${a} x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" rx="1"/>`;
  if (shape === "triangle") return `<path ${a} d="M${x},${y - r * 1.25}L${x + r * 1.15},${y + r * 0.85}L${x - r * 1.15},${y + r * 0.85}Z"/>`;
  if (shape === "diamond") return `<path ${a} d="M${x},${y - r * 1.3}L${x + r * 1.3},${y}L${x},${y + r * 1.3}L${x - r * 1.3},${y}Z"/>`;
  return `<circle ${a} cx="${x}" cy="${y}" r="${r}"/>`;
}
const legendKey = (kind, k, shape) => (kind === "line"
  ? `<svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true"><line x1="1" x2="21" y1="6" y2="6" stroke="${pal(k)}" stroke-width="2" stroke-linecap="round"/>${marker(shape, 11, 6, 3.2, pal(k), "lg-mk")}</svg>`
  : `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2" fill="${pal(k)}"/></svg>`);

/**
 * @param o.cats   横軸のラベル配列
 * @param o.series [{ name, other?, values:[{ v, ids, sel }] }]（cats と同じ順）
 * @param o.kind   "bar" | "hbar" | "line" | "area"
 * @param o.stack  積み上げ
 * @param o.onBar  (catIndex, seriesIndex|null, event) => void
 */
export function renderBar(el, o) {
  const { cats, series, kind, stack, showValues, unit = "" } = o;
  const tick = (v) => tickOf(v) + unit, num = (v) => (unit === "%" ? v.toFixed(1) : fmt(v)) + unit, lab1 = unit === "%" ? num : tick;
  const multi = series.length > 1;
  const W = Math.max(280, el.clientWidth || 520), H = Math.max(200, (el.clientHeight || 320) - (multi ? 30 : 4));
  const horiz = kind === "hbar", isLine = kind === "line" || kind === "area";
  const longest = Math.max(1, ...cats.map((c) => String(c).length));
  const m = horiz ? { l: Math.min(160, 14 + longest * 11), r: 40, t: 14, b: 34 } : { l: 58, r: 18, t: 18, b: Math.min(90, 26 + (cats.length > 8 ? longest * 6 : 8)) };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const stacked = stack && multi && kind !== "line";
  const colorOf = (k) => (series[k].other ? pal(-1) : pal(k));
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
  const anySel = series.some((s) => s.values.some((x) => x?.sel > 0));
  const parts = [], labels = [];
  // 格子（1px の実線）と目盛り
  for (const t of ticks) {
    const p = Math.round(V(t)) + 0.5;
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
  const tipOf = (i, k) => {
    const x = series[k].values[i];
    return { value: num(x.v), label: `${cats[i]}${multi ? "／" + series[k].name : ""}`, note: `${x.ids.length.toLocaleString()}件${x.sel ? `・うち選択 ${x.sel.toLocaleString()}件` : ""}` };
  };

  if (isLine) {
    const showMk = cats.length <= 40;
    series.forEach((s, k) => {
      const color = colorOf(k);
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
          parts.push(`<path d="${d}${bottom.map((p) => `L${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("")}Z" fill="${color}" fill-opacity=".1" stroke="none"/>`);
        }
        parts.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${anySel ? 'stroke-opacity=".45"' : ""}/>`);
      }
      pts.forEach((p) => {
        if (!p) return;
        const x = s.values[p[2]], sel = x.sel > 0;
        if (!showMk && !sel) return;
        parts.push(`<g class="bar-hit" data-i="${p[2]}" data-k="${k}" tabindex="0" role="button" aria-label="${esc(cats[p[2]])} ${esc(s.name)}：${num(x.v)}">${marker(SHAPES[k % SHAPES.length], p[0], p[1], sel ? 5.5 : 4, color)}${sel ? `<circle cx="${p[0]}" cy="${p[1]}" r="9" fill="none" stroke="var(--ink)" stroke-width="1.5"/>` : ""}</g>`);
      });
      // 値の表示は控えめに：最後の点と最大の点だけ
      if (showValues) {
        const valid = pts.filter(Boolean);
        if (valid.length) {
          const last = valid.at(-1), top = valid.reduce((a, b) => (s.values[b[2]].v > s.values[a[2]].v ? b : a));
          for (const p of new Set([top, last])) labels.push(`<text class="val" x="${p[0]}" y="${p[1] - 10}" text-anchor="middle">${lab1(s.values[p[2]].v)}</text>`);
        }
      }
    });
    // 十字線：いちばん近い X に吸い付き、その X の全系列を出す
    parts.push(`<line class="xhair" x1="0" x2="0" y1="0" y2="${ih}" visibility="hidden"/><rect class="xh-hit" x="0" y="0" width="${iw}" height="${ih}" fill="transparent"/>`);
  } else {
    const nS = stacked ? 1 : series.length;
    const slot = band * 0.8;
    const bw = Math.max(1, Math.min(BAR_MAX, (slot - GAP * (nS - 1)) / nS));
    const groupW = nS * bw + GAP * (nS - 1);
    const end = horiz ? (pos) => (pos ? "right" : "left") : (pos) => (pos ? "top" : "bottom");
    // ラベルは控えめに：棒が 24 本以下なら全部の先端、多いときは最大と最小だけ
    const nBars = cats.length * nS;
    let vMax = -Infinity, vMin = Infinity;
    if (showValues && !stacked) series.forEach((s) => s.values.forEach((x) => { if (Number.isFinite(x?.v)) { vMax = Math.max(vMax, x.v); vMin = Math.min(vMin, x.v); } }));
    cats.forEach((_, i) => {
      // 積み上げで、正・負それぞれ一番外側の要素だけ角を丸める
      let lastPos = -1, lastNeg = -1;
      if (stacked) series.forEach((s, k) => { const v = s.values[i]?.v; if (v > 0) lastPos = k; else if (v < 0) lastNeg = k; });
      let pos = 0, neg = 0;
      series.forEach((s, k) => {
        const x = s.values[i];
        if (!x || !Number.isFinite(x.v) || x.v === 0) return;
        let a, b;
        if (stacked) { if (x.v >= 0) { a = pos; b = pos += x.v; } else { a = neg; b = neg += x.v; } }
        else { a = 0; b = x.v; }
        const positive = x.v >= 0;
        const round = stacked ? k === (positive ? lastPos : lastNeg) : true;
        const off = stacked ? -bw / 2 : -groupW / 2 + k * (bw + GAP);
        let p0 = V(a), p1 = V(b);
        if (stacked && a !== 0) { // 積み上げの境目に 2px の隙間
          const dir = Math.sign(p1 - p0) || 1;
          p0 += dir * GAP;
          if ((p1 - p0) * dir < 0.5) p0 = p1 - dir * 0.5;
        }
        const c0 = C(i) + off;
        const rect = horiz ? { x: Math.min(p0, p1), y: c0, w: Math.abs(p1 - p0), h: bw } : { x: c0, y: Math.min(p0, p1), w: bw, h: Math.abs(p1 - p0) };
        rect.w = Math.max(0.5, rect.w); rect.h = Math.max(0.5, rect.h);
        const e = end(positive), color = colorOf(k);
        const frac = x.ids.length ? x.sel / x.ids.length : 0;
        // 当たり判定は棒より大きく：並べた棒は帯の端から端まで、積み上げは自分の区間（＋隙間）だけ
        const hit = stacked
          ? (horiz ? `<rect class="hit" x="${rect.x - GAP / 2}" y="${c0 - GAP / 2}" width="${rect.w + GAP}" height="${bw + GAP}" fill="transparent"/>` : `<rect class="hit" x="${c0 - GAP / 2}" y="${rect.y - GAP / 2}" width="${bw + GAP}" height="${rect.h + GAP}" fill="transparent"/>`)
          : (horiz ? `<rect class="hit" x="0" y="${c0 - GAP / 2}" width="${iw}" height="${bw + GAP}" fill="transparent"/>` : `<rect class="hit" x="${c0 - GAP / 2}" y="0" width="${bw + GAP}" height="${ih}" fill="transparent"/>`);
        let selPart = "";
        if (frac > 0) {
          // 選択中の行の割合だけ、基線側から濃く塗る（他は薄く）
          const sr = { ...rect };
          if (horiz) { sr.w = rect.w * frac; if (!positive) sr.x = rect.x + rect.w - sr.w; }
          else { sr.h = rect.h * frac; if (positive) sr.y = rect.y + rect.h - sr.h; }
          selPart = `<path class="bar bar-on" d="${barPath(sr.x, sr.y, sr.w, sr.h, e, round && frac > 0.999)}" fill="${color}"/>`;
        }
        parts.push(`<g class="bar-hit" data-i="${i}" data-k="${k}" tabindex="0" role="button" aria-label="${esc(cats[i])}${multi ? " " + esc(s.name) : ""}：${num(x.v)}">${hit}<path class="bar" d="${barPath(rect.x, rect.y, rect.w, rect.h, e, round)}" fill="${color}"${anySel ? ' fill-opacity=".3"' : ""}/>${selPart}</g>`);
        if (showValues && !stacked && (nBars <= 24 || x.v === vMax || x.v === vMin)) {
          labels.push(horiz
            ? `<text class="val" x="${positive ? rect.x + rect.w + 4 : rect.x - 4}" y="${rect.y + rect.h / 2 + 4}" text-anchor="${positive ? "start" : "end"}">${lab1(x.v)}</text>`
            : `<text class="val" x="${rect.x + rect.w / 2}" y="${positive ? rect.y - 5 : rect.y + rect.h + 12}" text-anchor="middle">${lab1(x.v)}</text>`);
        }
      });
    });
  }
  // 基線（0 の線）は格子より少し濃い 1px
  parts.push(horiz ? `<line class="axisline" x1="${Math.round(zero) + 0.5}" x2="${Math.round(zero) + 0.5}" y1="0" y2="${ih}"/>` : `<line class="axisline" x1="0" x2="${iw}" y1="${Math.round(zero) + 0.5}" y2="${Math.round(zero) + 0.5}"/>`);
  if (o.yLabel) parts.push(horiz ? `<text class="ax-t" x="${iw / 2}" y="${ih + 30}" text-anchor="middle">${esc(o.yLabel)}</text>` : `<text class="ax-t" transform="translate(${-m.l + 12},${ih / 2}) rotate(-90)" text-anchor="middle">${esc(o.yLabel)}</text>`);
  el.innerHTML = `<svg class="bar-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title || "グラフ")}">
    <g transform="translate(${m.l},${m.t})">${parts.join("")}${labels.join("")}</g></svg>`;
  if (multi) el.insertAdjacentHTML("beforeend", `<div class="sc-legend">${series.map((s, k) => `<span>${legendKey(kind === "line" ? "line" : "bar", s.other ? -1 : k, SHAPES[k % SHAPES.length])}${esc(s.name)}</span>`).join("")}</div>`);

  el.querySelectorAll(".bar-hit").forEach((g) => {
    const i = +g.dataset.i, k = +g.dataset.k;
    const fire = (e) => o.onBar?.(i, multi ? k : null, e);
    g.addEventListener("click", fire);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
    g.addEventListener("focus", () => showTipAt(g, tipOf(i, k)));
    g.addEventListener("blur", hideTip);
    if (!isLine) {
      g.addEventListener("pointermove", (e) => showTip(e, tipOf(i, k)));
      g.addEventListener("pointerleave", hideTip);
    }
  });
  if (isLine) {
    const hitEl = el.querySelector(".xh-hit"), xh = el.querySelector(".xhair");
    const near = (e) => {
      const b = hitEl.getBoundingClientRect(), sx = iw / (b.width || iw);
      const px = (e.clientX - b.left) * sx, py = (e.clientY - b.top) * sx;
      const i = Math.max(0, Math.min(cats.length - 1, Math.round((px - band / 2) / band)));
      // 押したときの系列：その X でポインタに一番近い点
      let k = null, bd = Infinity;
      series.forEach((s, kk) => {
        const v = s.values[i]?.v;
        if (!Number.isFinite(v)) return;
        const y = stacked ? V(series.slice(0, kk + 1).reduce((a, t) => a + (t.values[i]?.v || 0), 0)) : V(v);
        if (Math.abs(y - py) < bd) { bd = Math.abs(y - py); k = kk; }
      });
      return { i, k };
    };
    hitEl.addEventListener("pointermove", (e) => {
      const { i } = near(e);
      xh.setAttribute("x1", C(i)); xh.setAttribute("x2", C(i)); xh.setAttribute("visibility", "visible");
      const rows = series.map((s, k) => ({ s, k, x: s.values[i] })).filter((r) => Number.isFinite(r.x?.v));
      showTip(e, { title: String(cats[i]), rows: rows.map((r) => ({ color: colorOf(r.k), label: multi ? r.s.name : `${r.x.ids.length.toLocaleString()}件`, value: num(r.x.v) })) });
    });
    hitEl.addEventListener("pointerleave", () => { xh.setAttribute("visibility", "hidden"); hideTip(); });
    hitEl.addEventListener("click", (e) => { const { i, k } = near(e); if (k != null) o.onBar?.(i, multi ? k : null, e); });
  }
}
