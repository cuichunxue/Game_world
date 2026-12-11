// charts/scatter.js — 散布図（Canvas 描画。1万行でも動くように）
// LK-02 ホバーで拡大・点滅 / LK-06 クリック・囲みで選択 / LK-08 ズーム / LK-09 ツールチップ / LK-10・11 選択の共有
import { store, bus, setHover, activeSelection, groupOf } from "../store.js";
import { h, esc, fmt, drawShape, shapeSVG, rafThrottle, palHex } from "../util.js";
import { niceTicks } from "../ml/stats.js";

const M = { l: 50, r: 14, t: 12, b: 38 };

export function createScatter(el, { nodeId, onSelect, onZoom }) {
  const base = h("canvas", { class: "sc-base" });
  const over = h("canvas", { class: "sc-over", tabindex: "0", "aria-label": "散布図。ドラッグで囲んで選択、ホイールでズーム、ダブルクリックで元に戻す" });
  const tip = h("div", { class: "sc-tip", hidden: true });
  const legend = h("div", { class: "sc-legend" });
  const resetBtn = h("button", { class: "mini-btn sc-reset", type: "button", hidden: true, title: "ズームを元に戻す" }, "全体を表示");
  const wrap = h("div", { class: "scatter" }, base, over, tip, resetBtn);
  el.append(wrap, legend);

  const S = { rows: [], columns: [], x: null, y: null, scale: null, sizeCol: null, subset: null, boundary: null, centroids: null };
  let W = 300, H = 240, dpr = 1, full = null, view = null;
  let px = new Float32Array(0), py = new Float32Array(0), pr = new Float32Array(0), ids = [], idIndex = new Map();
  let brush = null, hoverIdx = -1, anim = 0;
  const bctx = base.getContext("2d"), octx = over.getContext("2d");

  const plotW = () => W - M.l - M.r, plotH = () => H - M.t - M.b;
  const sx = (v) => M.l + ((v - view.x0) / (view.x1 - view.x0)) * plotW();
  const sy = (v) => H - M.b - ((v - view.y0) / (view.y1 - view.y0)) * plotH();
  const ix = (p) => view.x0 + ((p - M.l) / plotW()) * (view.x1 - view.x0);
  const iy = (p) => view.y0 + ((H - M.b - p) / plotH()) * (view.y1 - view.y0);

  // カテゴリ列も軸に使えるように（番号＋少しずらす）
  function accessor(col) {
    const c = S.columns.find((cc) => cc.name === col);
    if (!c) return null;
    if (c.type === "num") return { get: (r) => (typeof r[col] === "number" && Number.isFinite(r[col]) ? r[col] : null), cats: null };
    const cats = c.values?.length ? c.values : [...new Set(S.rows.map((r) => r[col]).filter((v) => v != null))];
    const idx = new Map(cats.map((v, i) => [v, i]));
    return { get: (r) => (idx.has(r[col]) ? idx.get(r[col]) + (((r._id * 2654435761) % 1000) / 1000 - 0.5) * 0.5 : null), cats };
  }
  let ax = null, ay = null;

  function computeDomain() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const r of S.rows) {
      const a = ax?.get(r), b = ay?.get(r);
      if (a == null || b == null) continue;
      if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b;
    }
    if (!(x1 >= x0)) { x0 = 0; x1 = 1; }
    if (!(y1 >= y0)) { y0 = 0; y1 = 1; }
    const px_ = (x1 - x0 || 1) * 0.06, py_ = (y1 - y0 || 1) * 0.06;
    return { x0: x0 - px_, x1: x1 + px_, y0: y0 - py_, y1: y1 + py_ };
  }

  function setData(d) {
    const sameAxes = d.x === S.x && d.y === S.y && d.columns === S.columns;
    Object.assign(S, d);
    ax = accessor(S.x); ay = accessor(S.y);
    const nf = computeDomain();
    const keepZoom = sameAxes && view && full && !isFull();
    full = nf;
    if (!keepZoom) view = { ...full };
    draw();
    renderLegend();
  }
  const isFull = () => !view || !full || (view.x0 <= full.x0 + 1e-9 && view.x1 >= full.x1 - 1e-9 && view.y0 <= full.y0 + 1e-9 && view.y1 >= full.y1 - 1e-9);

  function renderLegend() {
    const lg = S.scale?.legend || [];
    if (S.scale?.kind === "num") legend.innerHTML = `<span class="lg-grad"><span>${esc(lg[0].label)}</span><i></i><span>${esc(lg[1].label)}</span></span>`;
    else legend.innerHTML = lg.map((l) => `<span class="lg">${shapeSVG(l.shape, l.color)}${esc(l.label)}</span>`).join("");
    const groups = store.groups.filter((g) => S.rows.some((r) => g.ids.has(r._id)));
    legend.innerHTML += groups.map((g) => `<span class="lg"><i class="lg-ring" style="border-color:${g.color}"></i>${esc(g.name)}</span>`).join("");
  }

  function radius(n) {
    return n > 4000 ? 2 : n > 1500 ? 2.6 : n > 500 ? 3.4 : 4;
  }

  function draw() {
    if (!view) return;
    const ctx = bctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cs = getComputedStyle(wrap);
    const ink = cs.getPropertyValue("--ink").trim() || "#222", sub = cs.getPropertyValue("--sub").trim() || "#888", grid = cs.getPropertyValue("--grid").trim() || "#eee";
    const surf = cs.getPropertyValue("--panel").trim() || "#fff", axl = cs.getPropertyValue("--axisline").trim() || sub;

    ctx.save();
    ctx.beginPath(); ctx.rect(M.l, M.t, plotW(), plotH()); ctx.clip();
    // IN-02 決定境界（色の塗り分け）
    if (S.boundary) {
      const b = S.boundary;
      ctx.globalAlpha = 0.33;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(b.canvas, sx(b.x0), sy(b.y1), sx(b.x1) - sx(b.x0), sy(b.y0) - sy(b.y1));
      ctx.globalAlpha = 1;
    }
    // 目盛り線
    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    const xt = ax?.cats ? ax.cats.map((_, i) => i).filter((v) => v >= view.x0 && v <= view.x1) : niceTicks(view.x0, view.x1, Math.max(2, Math.floor(plotW() / 80)));
    const yt = ay?.cats ? ay.cats.map((_, i) => i).filter((v) => v >= view.y0 && v <= view.y1) : niceTicks(view.y0, view.y1, Math.max(2, Math.floor(plotH() / 50)));
    ctx.beginPath();
    for (const t of xt) { ctx.moveTo(Math.round(sx(t)) + 0.5, M.t); ctx.lineTo(Math.round(sx(t)) + 0.5, H - M.b); }
    for (const t of yt) { ctx.moveTo(M.l, Math.round(sy(t)) + 0.5); ctx.lineTo(W - M.r, Math.round(sy(t)) + 0.5); }
    ctx.stroke();

    // 点
    const n = S.rows.length, sel = activeSelection(S.rows), r0 = radius(n), ring = n <= 1500;
    px = new Float32Array(n); py = new Float32Array(n); pr = new Float32Array(n); ids = new Array(n); idIndex = new Map();
    let sMin = Infinity, sMax = -Infinity;
    if (S.sizeCol) for (const r of S.rows) { const v = r[S.sizeCol]; if (typeof v === "number") { if (v < sMin) sMin = v; if (v > sMax) sMax = v; } }
    const order = [];
    for (let i = 0; i < n; i++) {
      const r = S.rows[i], a = ax?.get(r), b = ay?.get(r);
      ids[i] = r._id;
      if (a == null || b == null) { px[i] = NaN; continue; }
      px[i] = sx(a); py[i] = sy(b);
      const sv = S.sizeCol ? r[S.sizeCol] : null;
      pr[i] = typeof sv === "number" && sMax > sMin ? 2 + ((sv - sMin) / (sMax - sMin)) * 8 : r0;
      idIndex.set(r._id, i);
      order.push(i);
    }
    const drawPt = (i, alpha, stroke) => {
      const r = S.rows[i], col = S.scale ? S.scale.color(S.colorCol ? r[S.colorCol] : null) : palHex(0);
      const shape = S.scale && S.colorCol ? S.scale.shape(r[S.colorCol]) : "circle";
      drawShape(ctx, shape, px[i], py[i], pr[i]);
      ctx.globalAlpha = alpha;
      const hollow = S.subset && !S.subset.has(r._id);
      if (hollow) { ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke(); }
      else {
        if (ring) { const a = ctx.globalAlpha; ctx.globalAlpha = 1; ctx.strokeStyle = surf; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = a; }
        ctx.fillStyle = col; ctx.fill();
      }
      if (stroke) { ctx.globalAlpha = 1; ctx.strokeStyle = ink; ctx.lineWidth = 1.2; ctx.stroke(); }
      const g = store.groups.length ? groupOf(r._id) : null;
      if (g) { ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(px[i], py[i], pr[i] + 2.5, 0, Math.PI * 2); ctx.strokeStyle = palHex(g.slot ?? 0); ctx.lineWidth = 2; ctx.stroke(); }
    };
    if (sel) {
      for (const i of order) if (!sel.has(ids[i])) drawPt(i, 0.16, false);
      for (const i of order) if (sel.has(ids[i])) drawPt(i, 1, true);
    } else for (const i of order) drawPt(i, n > 3000 ? 0.55 : 0.82, false);
    ctx.globalAlpha = 1;

    // k-Means の中心点
    if (S.centroids) {
      for (const c of S.centroids) {
        const x = sx(c.x), y = sy(c.y);
        ctx.lineWidth = 4; ctx.strokeStyle = surf;
        ctx.beginPath(); ctx.moveTo(x - 9, y - 9); ctx.lineTo(x + 9, y + 9); ctx.moveTo(x + 9, y - 9); ctx.lineTo(x - 9, y + 9); ctx.stroke();
        ctx.lineWidth = 2.4; ctx.strokeStyle = c.color; ctx.stroke();
        if (c.trail?.length > 1) {
          ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.beginPath();
          c.trail.forEach((p, k) => ctx[k ? "lineTo" : "moveTo"](sx(p[0]), sy(p[1])));
          ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();

    // 軸
    ctx.fillStyle = sub; ctx.font = "11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const t of xt) ctx.fillText(ax?.cats ? String(ax.cats[t]) : fmt(t), sx(t), H - M.b + 4);
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (const t of yt) ctx.fillText(ay?.cats ? String(ay.cats[t]) : fmt(t), M.l - 5, sy(t));
    ctx.fillStyle = sub; ctx.font = "600 11.5px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    ctx.fillText(S.x || "", M.l + plotW() / 2, H - 2);
    ctx.save(); ctx.translate(12, M.t + plotH() / 2); ctx.rotate(-Math.PI / 2); ctx.textBaseline = "middle"; ctx.fillText(S.y || "", 0, 0); ctx.restore();
    ctx.strokeStyle = axl; ctx.lineWidth = 1; ctx.strokeRect(M.l + 0.5, M.t + 0.5, plotW() - 1, plotH() - 1);
    resetBtn.hidden = isFull();
    drawOverlay();
  }

  // LK-02 / LK-09 ホバー中の点を拡大・点滅
  function drawOverlay(t = performance.now()) {
    const ctx = octx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (brush) {
      ctx.fillStyle = "rgba(127,127,127,.12)"; ctx.strokeStyle = getComputedStyle(wrap).getPropertyValue("--sub").trim() || "#888"; ctx.lineWidth = 1; ctx.setLineDash([]);
      const x = Math.min(brush.x0, brush.x1), y = Math.min(brush.y0, brush.y1);
      ctx.fillRect(x, y, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
      ctx.strokeRect(x, y, Math.abs(brush.x1 - brush.x0), Math.abs(brush.y1 - brush.y0));
      ctx.setLineDash([]);
    }
    const i = store.hover != null ? idIndex.get(store.hover) : undefined;
    if (i != null && !Number.isNaN(px[i])) {
      const pulse = Math.sin(t / 120) * 0.5 + 0.5;
      const r = S.rows[i], col = S.scale && S.colorCol ? S.scale.color(r[S.colorCol]) : palHex(0);
      ctx.beginPath(); ctx.arc(px[i], py[i], pr[i] + 8 + pulse * 6, 0, Math.PI * 2);
      ctx.strokeStyle = col; ctx.globalAlpha = 0.35 + 0.5 * (1 - pulse); ctx.lineWidth = 3; ctx.stroke();
      ctx.globalAlpha = 1;
      drawShape(ctx, S.scale && S.colorCol ? S.scale.shape(r[S.colorCol]) : "circle", px[i], py[i], pr[i] * 2 + 1);
      ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = getComputedStyle(wrap).getPropertyValue("--ink").trim() || "#111"; ctx.lineWidth = 1.5; ctx.stroke();
      if (!anim) anim = requestAnimationFrame((tt) => { anim = 0; drawOverlay(tt); });
    }
  }

  function hitTest(x, y) {
    let best = -1, bd = 144; // 半径 12px（直径 24px）以内の一番近い点
    for (let i = 0; i < px.length; i++) {
      if (Number.isNaN(px[i])) continue;
      const d = (px[i] - x) ** 2 + (py[i] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function showTip(i, x, y) {
    if (i < 0) { tip.hidden = true; return; }
    const r = S.rows[i];
    const cols = S.columns.slice(0, 8);
    tip.innerHTML = `<b>行 ${esc(r._label ?? r._id % 10000000)}</b>` + cols.map((c) => `<div><span>${esc(c.name)}</span><b>${esc(fmt(r[c.name]))}</b></div>`).join("");
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.min(W - tw - 4, x + 14) + "px";
    tip.style.top = Math.max(4, Math.min(H - th - 4, y - th / 2)) + "px";
  }

  const pos = (e) => { const b = over.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  over.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const p = pos(e);
    brush = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, moved: false };
    over.setPointerCapture(e.pointerId);
  });
  over.addEventListener("pointermove", (e) => {
    const p = pos(e);
    if (brush) {
      brush.x1 = p.x; brush.y1 = p.y;
      if (Math.abs(brush.x1 - brush.x0) + Math.abs(brush.y1 - brush.y0) > 4) brush.moved = true;
      tip.hidden = true;
      drawOverlay();
      return;
    }
    const i = hitTest(p.x, p.y);
    if (i !== hoverIdx) { hoverIdx = i; setHover(i >= 0 ? ids[i] : null, nodeId); }
    showTip(i, p.x, p.y);
  });
  over.addEventListener("pointerup", (e) => {
    if (!brush) return;
    const b = brush;
    brush = null;
    if (b.moved) {
      const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
      const hit = [];
      for (let i = 0; i < px.length; i++) if (px[i] >= x0 && px[i] <= x1 && py[i] >= y0 && py[i] <= y1) hit.push(ids[i]);
      onSelect?.(hit, e);
    } else {
      const i = hitTest(b.x0, b.y0);
      onSelect?.(i >= 0 ? [ids[i]] : null, e);
    }
    drawOverlay();
  });
  over.addEventListener("pointerleave", () => {
    tip.hidden = true; hoverIdx = -1;
    if (store.hoverSource === nodeId) setHover(null, nodeId);
  });
  // LK-08 ズーム（ホイール）
  over.addEventListener("wheel", (e) => {
    if (!view) return;
    e.preventDefault();
    const p = pos(e), f = e.deltaY < 0 ? 0.82 : 1 / 0.82;
    const cx = ix(p.x), cy = iy(p.y);
    let nv = { x0: cx - (cx - view.x0) * f, x1: cx + (view.x1 - cx) * f, y0: cy - (cy - view.y0) * f, y1: cy + (view.y1 - cy) * f };
    if (nv.x1 - nv.x0 >= full.x1 - full.x0 && nv.y1 - nv.y0 >= full.y1 - full.y0) nv = { ...full };
    view = nv;
    draw();
    zoomChanged();
  }, { passive: false });
  over.addEventListener("dblclick", () => resetZoom());
  over.addEventListener("keydown", (e) => {
    if (e.key === "0" || e.key === "Home") resetZoom();
  });
  resetBtn.addEventListener("click", () => resetZoom());

  function resetZoom() { if (!full) return; view = { ...full }; draw(); zoomChanged(); }
  function zoomChanged() {
    if (!onZoom) return;
    if (isFull()) return onZoom(null);
    const vis = [];
    for (const r of S.rows) {
      const a = ax?.get(r), b = ay?.get(r);
      if (a != null && b != null && a >= view.x0 && a <= view.x1 && b >= view.y0 && b <= view.y1) vis.push(r._id);
    }
    onZoom(vis, `散布図の表示範囲（${S.x} × ${S.y}）`);
  }

  const ro = new ResizeObserver(() => {
    dpr = window.devicePixelRatio || 1;
    W = Math.max(120, wrap.clientWidth); H = Math.max(120, wrap.clientHeight);
    for (const c of [base, over]) { c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px"; }
    draw();
  });
  ro.observe(wrap);

  const redraw = rafThrottle(() => draw());
  const offs = [
    bus.on("selection", redraw),
    bus.on("groups", () => { redraw(); renderLegend(); }),
    bus.on("hover", () => drawOverlay()),
    bus.on("theme", redraw),
  ];
  return {
    setData,
    redraw,
    view: () => view,
    destroy() { ro.disconnect(); offs.forEach((f) => f()); cancelAnimationFrame(anim); },
  };
}
