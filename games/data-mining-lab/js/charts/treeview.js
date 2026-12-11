// charts/treeview.js — 決定木の図。IN-04 成長の様子を深さごとに表示し、ノードのクリックで該当データを光らせる
import { esc, fmt, PALETTE } from "../util.js";

export function renderTree(el, { root, classes, showDepth = 99, activeId, onNode }) {
  const NW = 132, NH = 62, GX = 14, GY = 46;
  // 表示する深さまでで葉の並びを決める
  let leafX = 0;
  const nodes = [];
  (function layout(n) {
    const open = n.split && n.depth < showDepth;
    if (!open) { n._x = leafX++; }
    else { layout(n.left); layout(n.right); n._x = (n.left._x + n.right._x) / 2; }
    nodes.push(n);
  })(root);
  const W = Math.max(leafX, 1) * (NW + GX) + GX;
  const maxD = Math.max(...nodes.map((n) => n.depth));
  const H = (maxD + 1) * (NH + GY) + 10;
  const X = (n) => GX + n._x * (NW + GX), Y = (n) => 8 + n.depth * (NH + GY);
  let svg = `<svg class="tree" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="tree" aria-label="決定木">`;
  for (const n of nodes) {
    if (!(n.split && n.depth < showDepth)) continue;
    for (const [c, lab] of [[n.left, n.split.left], [n.right, n.split.right]]) {
      const x1 = X(n) + NW / 2, y1 = Y(n) + NH, x2 = X(c) + NW / 2, y2 = Y(c);
      svg += `<path class="t-edge grow" d="M${x1} ${y1}C${x1} ${y1 + GY / 2} ${x2} ${y2 - GY / 2} ${x2} ${y2}"/>`;
      svg += `<text class="t-lab" x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 + 4}" text-anchor="middle">${esc(lab)}</text>`;
    }
  }
  for (const n of nodes) {
    const x = X(n), y = Y(n), open = n.split && n.depth < showDepth;
    let bar = "";
    if (n.probs && classes) {
      let acc = 0;
      n.probs.forEach((p, k) => { if (p > 0) bar += `<rect x="${x + 6 + acc * (NW - 12)}" y="${y + NH - 13}" width="${p * (NW - 12)}" height="7" fill="${PALETTE[k % PALETTE.length]}"/>`; acc += p; });
    }
    const title = open ? n.split.text : classes ? `→ ${n.value}` : `→ ${fmt(n.value)}`;
    const conf = n.probs ? ` (${Math.round(Math.max(...n.probs) * 100)}%)` : "";
    svg += `<g class="t-node grow${n.id === activeId ? " act" : ""}${open ? "" : " leaf"}" data-id="${n.id}" tabindex="0" role="treeitem" aria-label="${esc(title)} ${n.n}件" style="animation-delay:${n.depth * 0.08}s">
      <rect x="${x}" y="${y}" width="${NW}" height="${NH}" rx="10"/>
      <text x="${x + NW / 2}" y="${y + 20}" text-anchor="middle" class="t-title">${esc(title.length > 17 ? title.slice(0, 16) + "…" : title)}</text>
      <text x="${x + NW / 2}" y="${y + 37}" text-anchor="middle" class="t-sub">${n.n}件${open ? "" : esc(conf)}</text>${bar}
      <title>${esc(title)}\n${n.n}件\n予測：${esc(classes ? n.value : fmt(n.value))}${conf}</title></g>`;
  }
  svg += `</svg>`;
  el.innerHTML = svg;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  el.querySelectorAll(".t-node").forEach((g) => {
    const fire = (e) => onNode?.(byId.get(+g.dataset.id), e);
    g.addEventListener("click", fire);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fire(e); } });
  });
  return maxD;
}
