// util.js — 共通ユーティリティ（DOM・乱数・書式・色・保存）

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** 要素を作る小さなヘルパー */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k === "style" && typeof v === "object") { for (const [sk, sv] of Object.entries(v)) { if (sv == null) continue; if (sk.startsWith("--")) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}

/** シード付き乱数（mulberry32） */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
export function shuffle(arr, r) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function fmt(v, digits = 3) {
  if (v == null || (typeof v === "number" && Number.isNaN(v))) return "—";
  if (typeof v !== "number") return String(v);
  if (Number.isInteger(v)) return v.toLocaleString("ja-JP");
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString("ja-JP");
  if (a >= 1) return String(+v.toFixed(2));
  if (a === 0) return "0";
  return String(+v.toPrecision(digits));
}
export const pct = (v) => (v == null || Number.isNaN(v) ? "—" : (v * 100).toFixed(1) + "%");

/** 連続イベントを1フレームにまとめる */
export function rafThrottle(fn) {
  let queued = false, lastArgs;
  return (...args) => {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fn(...lastArgs); });
  };
}
export function debounce(fn, ms) {
  let t;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  d.flush = (...args) => { clearTimeout(t); fn(...args); };
  return d;
}

/* ---------- 色と形（色だけに頼らない：形も変える） ---------- */
export const PALETTE = ["#3b82f6", "#f97316", "#10b981", "#e11d48", "#8b5cf6", "#eab308", "#06b6d4", "#ec4899", "#64748b", "#84cc16"];
export const SHAPES = ["circle", "square", "triangle", "diamond", "cross", "star"];
const GRAD = [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]];
export function gradient(t) {
  t = Math.max(0, Math.min(1, isNum(t) ? t : 0)) * (GRAD.length - 1);
  const i = Math.min(GRAD.length - 2, Math.floor(t)), f = t - i;
  const c = GRAD[i].map((v, k) => Math.round(v + (GRAD[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** 列から色・形のスケールを作る */
export function colorScale(data, colName) {
  const col = data?.columns.find((c) => c.name === colName);
  if (!col) return { kind: "none", color: () => PALETTE[0], shape: () => "circle", legend: [] };
  if (col.type === "cat") {
    const cats = col.values?.length ? col.values : [...new Set(data.rows.map((r) => r[colName]).filter((v) => v != null))];
    const idx = new Map(cats.map((c, i) => [c, i]));
    return {
      kind: "cat",
      color: (v) => (idx.has(v) ? PALETTE[idx.get(v) % PALETTE.length] : "#9ca3af"),
      shape: (v) => (idx.has(v) ? SHAPES[idx.get(v) % SHAPES.length] : "circle"),
      legend: cats.map((c, i) => ({ label: c, color: PALETTE[i % PALETTE.length], shape: SHAPES[i % SHAPES.length] })),
    };
  }
  let lo = Infinity, hi = -Infinity;
  for (const r of data.rows) { const v = r[colName]; if (isNum(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
  const span = hi - lo || 1;
  return {
    kind: "num", lo, hi,
    color: (v) => (isNum(v) ? gradient((v - lo) / span) : "#9ca3af"),
    shape: () => "circle",
    legend: [{ label: fmt(lo), color: gradient(0) }, { label: fmt(hi), color: gradient(1) }],
  };
}

/** キャンバスに形を描く */
export function drawShape(ctx, shape, x, y, r) {
  ctx.beginPath();
  switch (shape) {
    case "square": ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7); break;
    case "triangle": ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); ctx.closePath(); break;
    case "diamond": ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r, y); ctx.closePath(); break;
    case "cross": {
      const a = r * 0.4;
      ctx.moveTo(x - a, y - r); ctx.lineTo(x + a, y - r); ctx.lineTo(x + a, y - a); ctx.lineTo(x + r, y - a); ctx.lineTo(x + r, y + a);
      ctx.lineTo(x + a, y + a); ctx.lineTo(x + a, y + r); ctx.lineTo(x - a, y + r); ctx.lineTo(x - a, y + a); ctx.lineTo(x - r, y + a);
      ctx.lineTo(x - r, y - a); ctx.lineTo(x - a, y - a); ctx.closePath(); break;
    }
    case "star":
      for (let i = 0; i < 10; i++) {
        const ang = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.5 : r * 1.2;
        ctx[i ? "lineTo" : "moveTo"](x + Math.cos(ang) * rr, y + Math.sin(ang) * rr);
      }
      ctx.closePath(); break;
    default: ctx.arc(x, y, r, 0, Math.PI * 2);
  }
}
/** 凡例用の SVG 形 */
export function shapeSVG(shape, color, s = 12) {
  const c = s / 2, r = s * 0.38;
  const p = {
    square: `<rect x="${c - r}" y="${c - r}" width="${r * 2}" height="${r * 2}"/>`,
    triangle: `<polygon points="${c},${c - r * 1.1} ${c + r},${c + r * 0.8} ${c - r},${c + r * 0.8}"/>`,
    diamond: `<polygon points="${c},${c - r * 1.2} ${c + r},${c} ${c},${c + r * 1.2} ${c - r},${c}"/>`,
    cross: `<path d="M${c - r},${c}h${r * 2}M${c},${c - r}v${r * 2}" stroke="${color}" stroke-width="${r * 0.8}"/>`,
    star: `<polygon points="${Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.5 : r * 1.2; return `${c + Math.cos(a) * rr},${c + Math.sin(a) * rr}`; }).join(" ")}"/>`,
  }[shape] || `<circle cx="${c}" cy="${c}" r="${r}"/>`;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" fill="${color}" aria-hidden="true">${p}</svg>`;
}

/* ---------- トースト ---------- */
export function toast(msg, { type = "info", ms = 2600, html = false } = {}) {
  let box = $("#toasts");
  if (!box) { box = h("div", { id: "toasts", role: "status", "aria-live": "polite" }); document.body.append(box); }
  while (box.children.length >= 3) box.firstChild.remove();
  const t = h("div", { class: `toast toast-${type}` });
  if (html) t.innerHTML = msg; else t.textContent = msg;
  box.append(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => { t.classList.remove("show"); setTimeout(() => t.remove(), 300); }, ms);
}

/* ---------- 保存 ---------- */
export function lsGet(key, def) {
  try { const v = localStorage.getItem(key); return v == null ? def : JSON.parse(v); } catch { return def; }
}
export function lsSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch { return false; }
}
export function download(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 紙吹雪の演出（ED-05） */
export function confetti(n = 80) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = h("canvas", { class: "confetti" });
  document.body.append(cv);
  const W = (cv.width = innerWidth), H = (cv.height = innerHeight), ctx = cv.getContext("2d");
  const r = Math.random;
  const ps = Array.from({ length: n }, () => ({ x: W / 2 + (r() - 0.5) * 200, y: H * 0.35, vx: (r() - 0.5) * 14, vy: -r() * 14 - 4, s: 5 + r() * 6, c: PALETTE[(r() * PALETTE.length) | 0], a: r() * 6 }));
  let f = 0;
  (function tick() {
    ctx.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.vy += 0.35; p.x += p.vx; p.y += p.vy; p.a += 0.2;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (++f < 110) requestAnimationFrame(tick); else cv.remove();
  })();
}
