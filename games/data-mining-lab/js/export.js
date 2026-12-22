// export.js — 結果の書き出し（CSV：Excel で開ける BOM 付き UTF-8 ／ 画像：グラフを PNG に）
import { toCSV } from "./csv.js";
import { download, esc } from "./util.js";

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
const safe = (s) => String(s || "data").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 60);

/** CSV を保存 */
export function saveCSV(name, header, rows) {
  download(`${safe(name)}-${stamp()}.csv`, toCSV(header, rows), "text/csv;charset=utf-8");
}
/** データ形式（columns/rows）をそのまま CSV に */
export function saveDataCSV(name, d, rows = d.rows) {
  const cols = d.columns.filter((c) => !c.derived || c.value).map((c) => c);
  saveCSV(name, cols.map((c) => c.name), rows.map((r) => cols.map((c) => (c.value ? c.value(r) : r[c.name]))));
}

const STYLE_PROPS = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-dasharray", "stroke-opacity", "opacity", "font-size", "font-family", "font-weight", "text-anchor", "dominant-baseline", "visibility", "paint-order", "stroke-linecap", "stroke-linejoin"];
/** SVG を、CSS 変数やクラスに頼らない自己完結した SVG 文字列に（計算済みのスタイルを直接書き込む） */
function inlineSVG(svg) {
  const clone = svg.cloneNode(true);
  const src = [svg, ...svg.querySelectorAll("*")], dst = [clone, ...clone.querySelectorAll("*")];
  src.forEach((el, i) => {
    const cs = getComputedStyle(el);
    dst[i].setAttribute("style", STYLE_PROPS.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(";") + `;color:${cs.color}`);
  });
  const r = svg.getBoundingClientRect();
  clone.setAttribute("width", r.width); clone.setAttribute("height", r.height);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return new XMLSerializer().serializeToString(clone);
}
const loadImg = (url) => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ng; im.src = url; });

/** 要素の中のグラフ（canvas と svg を重ね順どおりに合成）を 1 枚の canvas に描く。skipLegend：凡例の記号は描かない */
async function draw(container, { scale = 2, title = "", skipLegend = false } = {}) {
  const box = container.getBoundingClientRect();
  const pad = title ? 34 : 12;
  const W = Math.ceil(box.width), H = Math.ceil(box.height);
  const cv = document.createElement("canvas");
  cv.width = (W + 24) * scale; cv.height = (H + pad + 12) * scale;
  const ctx = cv.getContext("2d");
  ctx.scale(scale, scale);
  const cs = getComputedStyle(document.body);
  ctx.fillStyle = cs.getPropertyValue("--panel").trim() || "#fff";
  ctx.fillRect(0, 0, W + 24, H + pad + 12);
  if (title) { ctx.fillStyle = cs.color; ctx.font = `700 15px ${cs.fontFamily}`; ctx.fillText(title, 12, 22); }
  const layers = [...container.querySelectorAll("canvas, svg")].filter((el) => !el.closest("svg svg") && el.getBoundingClientRect().width > 0 && !(el.tagName === "svg" && el.parentElement.closest("svg")) && !(skipLegend && el.closest(".sc-legend, .mt-legend")));
  for (const el of layers) {
    const r = el.getBoundingClientRect(), x = r.left - box.left + 12, y = r.top - box.top + pad;
    if (el.tagName === "CANVAS") ctx.drawImage(el, x, y, r.width, r.height);
    else {
      const url = URL.createObjectURL(new Blob([inlineSVG(el)], { type: "image/svg+xml" }));
      try { ctx.drawImage(await loadImg(url), x, y, r.width, r.height); } finally { URL.revokeObjectURL(url); }
    }
  }
  return { cv, w: W + 24 };
}
/** グラフを PNG の data URL に（レポート用）。w は等倍での幅 */
export async function imageDataURL(container) {
  const { cv, w } = await draw(container, { skipLegend: true });
  return { url: cv.toDataURL("image/png"), w };
}
/** パネルの凡例を、CSS に頼らない HTML に（記号は計算済みの色を書き込む） */
export function legendHTML(root) {
  const box = root.querySelector(".sc-legend:not(:empty), .mt-legend:not(:empty)");
  if (!box || !box.offsetWidth) return "";
  const items = [...box.children].map((el) => {
    const svg = el.querySelector("svg"), i = el.querySelector("i"), cs = i && getComputedStyle(i);
    const mark = svg ? inlineSVG(svg) : i ? `<i style="display:inline-block;width:${cs.width};height:${cs.height};background:${cs.background.replace(/"/g, "'")};border:${cs.border};border-radius:${cs.borderRadius}"></i>` : "";
    return el.classList.contains("lg-grad") ? `<span>${esc(el.firstElementChild.textContent)}${mark}${esc(el.lastElementChild.textContent)}</span>` : `<span>${mark}${esc(el.textContent)}</span>`;
  });
  return `<div class="lg">${items.join("")}</div>`;
}
/** グラフを PNG で保存。scale=2 で高解像度 */
export async function saveImage(container, name, opts = {}) {
  const { cv } = await draw(container, opts);
  const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `${safe(name)}-${stamp()}.png`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
