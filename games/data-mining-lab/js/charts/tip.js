// charts/tip.js — グラフ共通のツールチップ（dataviz スキル：値が先・名前が後。文字は textContent で入れる。フォーカスでも同じ内容）
let tipEl = null;

function el() {
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.className = "viz-tip";
    tipEl.setAttribute("role", "tooltip");
    tipEl.hidden = true;
    document.body.append(tipEl);
  }
  return tipEl;
}
const span = (cls, text) => { const s = document.createElement("span"); s.className = cls; s.textContent = text ?? ""; return s; };
const div = (cls, ...kids) => { const d = document.createElement("div"); if (cls) d.className = cls; d.append(...kids); return d; };

/**
 * spec:
 *  { value, label, note }                 … 1 つの値（棒・セル・点）
 *  { title, rows:[{ color, value, label }] } … 同じ X の全系列（折れ線の十字線）
 */
function fill(spec) {
  const t = el();
  t.replaceChildren();
  if (spec.rows) {
    if (spec.title != null) t.append(div("tl", span("", spec.title)));
    for (const r of spec.rows) {
      const key = span("key", "");
      key.style.background = r.color || "var(--sub)";
      t.append(div("tr", key, span("tl", r.label), span("tv", r.value)));
    }
  } else {
    t.append(div("", span("tv", spec.value)));
    if (spec.label != null) t.append(div("", span("tl", spec.label)));
  }
  if (spec.note) t.append(div("", span("tl", spec.note)));
}
// 出した元の要素が消えたら（パネルを閉じた・描き直した）ツールチップも消す。pointerleave は要素が消えると来ないため
let owner = null, watch = 0;
function own(target) {
  owner = target || null;
  if (!watch) watch = setInterval(() => { if (!owner || !owner.isConnected) hideTip(); }, 250);
}
function place(x, y) {
  const t = el();
  t.hidden = false;
  const w = t.offsetWidth, h = t.offsetHeight, vw = innerWidth, vh = innerHeight;
  let left = x + 14, top = y - h - 10;
  if (left + w > vw - 6) left = x - w - 14;
  if (top < 6) top = y + 16;
  t.style.position = "fixed";
  t.style.left = Math.max(6, Math.min(vw - w - 6, left)) + "px";
  t.style.top = Math.max(6, Math.min(vh - h - 6, top)) + "px";
}

/** ポインタ位置に出す */
export function showTip(e, spec) { if (!spec) return hideTip(); fill(spec); place(e.clientX, e.clientY); own(e.currentTarget || e.target); }
/** 要素の位置に出す（キーボードのフォーカス用） */
export function showTipAt(target, spec) {
  if (!spec) return hideTip();
  const b = target.getBoundingClientRect();
  fill(spec);
  place(b.left + b.width / 2, b.top);
  own(target);
}
export function hideTip() {
  if (tipEl) tipEl.hidden = true;
  owner = null;
  if (watch) { clearInterval(watch); watch = 0; }
}

/** root の中の selector 要素にツールチップを付ける。specOf(要素) が内容を返す */
export function bindTips(root, selector, specOf) {
  root.querySelectorAll(selector).forEach((m) => {
    m.addEventListener("pointermove", (e) => showTip(e, specOf(m)));
    m.addEventListener("pointerleave", hideTip);
    m.addEventListener("focus", () => showTipAt(m, specOf(m)));
    m.addEventListener("blur", hideTip);
  });
}
