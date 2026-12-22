// ui.js — パネルで使う入力部品（スライダー・選択・トグル）。すべてキーボードで操作できる標準の input を使う
import { h, fmt } from "./util.js";
import { helpBtn } from "./glossary.js";

let uid = 0;
const label = (text, id, term) => h("label", { class: "f-label", for: id }, text, term ? helpBtn(term) : null);

/** IN-01 スライダー：動かしている最中（input イベント）に値を反映する */
export function slider({ label: text, min, max, step = 1, value, format = fmt, help, onInput, onChange }) {
  const id = "f" + ++uid;
  const out = h("output", { class: "f-out", for: id }, format(value));
  const input = h("input", { type: "range", id, min, max, step, value });
  input.addEventListener("input", () => { const v = +input.value; out.textContent = format(v); onInput?.(v); });
  input.addEventListener("change", () => onChange?.(+input.value));
  const wrap = h("div", { class: "field f-slider" }, h("div", { class: "f-row" }, label(text, id, help), out), input);
  wrap.set = (v) => { input.value = v; out.textContent = format(v); };
  return wrap;
}

export function select({ label: text, options, value, help, onChange }) {
  const id = "f" + ++uid;
  const sel = h("select", { id });
  const fill = (opts, v) => {
    sel.innerHTML = "";
    for (const o of opts) {
      const op = typeof o === "object" ? o : { value: o, label: o };
      sel.append(h("option", { value: op.value ?? "", selected: String(op.value ?? "") === String(v ?? "") || null }, op.label));
    }
  };
  fill(options, value);
  sel.addEventListener("change", () => onChange?.(sel.value));
  const wrap = h("div", { class: "field" }, label(text, id, help), sel);
  wrap.set = (opts, v) => fill(opts, v);
  wrap.input = sel;
  return wrap;
}

export function toggle({ label: text, value, help, onChange }) {
  const id = "f" + ++uid;
  const input = h("input", { type: "checkbox", id, checked: value || null, role: "switch" });
  input.addEventListener("change", () => onChange?.(input.checked));
  return h("div", { class: "field f-toggle" }, input, label(text, id, help));
}

/** セグメント（ラジオボタン） */
export function seg({ label: text, options, value, help, onChange }) {
  const name = "s" + ++uid;
  const box = h("div", { class: "seg", role: "radiogroup", "aria-label": text });
  for (const o of options) {
    const id = name + o.value;
    const input = h("input", { type: "radio", name, id, value: o.value, checked: String(o.value) === String(value) || null });
    input.addEventListener("change", () => input.checked && onChange?.(o.value));
    box.append(input, h("label", { for: id }, o.label));
  }
  const wrap = h("div", { class: "field" }, h("span", { class: "f-label" }, text, help ? helpBtn(help) : null), box);
  wrap.set = (v) => { for (const i of box.querySelectorAll("input")) i.checked = i.value === String(v); };
  return wrap;
}

export const note = (html, cls = "") => h("p", { class: "pn-note " + cls, html });

/** パネルの基本レイアウト：左に操作、右に結果 */
export function layout(el, { wide = false } = {}) {
  const controls = h("div", { class: "pn-controls" });
  const view = h("div", { class: "pn-view" });
  el.append(h("div", { class: "pn-grid" + (wide ? " wide" : "") }, controls, view));
  return { controls, view };
}
export function stat(labelText, value, cls = "") {
  return `<div class="stat ${cls}"><span>${labelText}</span><b>${value}</b></div>`;
}
