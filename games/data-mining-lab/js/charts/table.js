// charts/table.js — データテーブル（仮想スクロール。1万行以上でも軽く動く）
// LK-01 行クリックで選択 / LK-02 ホバー / LK-03 検索・列フィルタで絞り込み / LK-04 列見出しから散布図の軸へ
// LK-05 セル編集 / LK-06 他のビューで選んだ行までスクロール / LK-09 他のビューのホバーで行が光る
import { store, bus, setHover, requestAxis, activeSelection } from "../store.js";
import { h, esc, fmt, rafThrottle, debounce } from "../util.js";

const RH = 28;

function makePred(col, type, expr) {
  expr = expr.trim();
  if (!expr) return null;
  if (type === "num") {
    let m = expr.match(/^(<=|>=|<|>|=|≦|≧)\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      const v = +m[2], op = m[1];
      return (r) => {
        const x = r[col];
        if (typeof x !== "number") return false;
        return op === "<" ? x < v : op === ">" ? x > v : op === "<=" || op === "≦" ? x <= v : op === ">=" || op === "≧" ? x >= v : x === v;
      };
    }
    m = expr.match(/^(-?\d+(?:\.\d+)?)\s*(?:〜|~|\.\.)\s*(-?\d+(?:\.\d+)?)$/);
    if (m) { const a = +m[1], b = +m[2]; return (r) => typeof r[col] === "number" && r[col] >= a && r[col] <= b; }
    if (expr === "欠損" || expr === "空") return (r) => r[col] == null;
    if (Number.isFinite(+expr)) return (r) => r[col] === +expr;
  }
  if (expr === "欠損" || expr === "空") return (r) => r[col] == null || r[col] === "";
  const q = expr.toLowerCase();
  return (r) => String(r[col] ?? "").toLowerCase().includes(q);
}

export function createTable(el, { nodeId, onSelect, onEdit, onFilter, canEdit = () => false }) {
  const search = h("input", { type: "search", class: "tbl-search", placeholder: "検索（すべての列）", "aria-label": "表を検索" });
  const fbtn = h("button", { type: "button", class: "mini-btn", "aria-pressed": "false", title: "列ごとの条件で絞り込み（例：>5、2〜4、欠損）" }, "列フィルタ");
  const onlySel = h("label", { class: "tbl-only" }, h("input", { type: "checkbox" }), "選択中のみ");
  const count = h("span", { class: "tbl-count" });
  const head = h("div", { class: "tbl-head", role: "row" });
  const frow = h("div", { class: "tbl-frow", hidden: true });
  const body = h("div", { class: "tbl-body", role: "rowgroup" });
  const scroll = h("div", { class: "tbl-scroll", tabindex: "0", role: "grid", "aria-label": "データテーブル" }, h("div", { class: "tbl-sticky" }, head, frow), body);
  el.append(h("div", { class: "tbl" }, h("div", { class: "tbl-bar" }, search, fbtn, onlySel, count), scroll));

  let data = null, cols = [], view = [], sort = null, filters = {}, subset = null, lastKey = "", lastRows = null, template = "";

  function setData(d, opts = {}) {
    const changedCols = !data || d.columns !== data.columns;
    data = d;
    subset = opts.subset || null;
    cols = d.columns;
    if (changedCols) {
      for (const k of Object.keys(filters)) if (!cols.some((c) => c.name === k)) delete filters[k];
      buildHead();
    }
    recompute();
  }

  function buildHead() {
    template = `56px repeat(${cols.length}, minmax(96px, 1fr))`;
    for (const x of [head, frow]) x.style.gridTemplateColumns = template;
    body.style.minWidth = head.style.minWidth = frow.style.minWidth = 56 + cols.length * 96 + "px";
    head.innerHTML = `<div class="th" role="columnheader">#</div>` + cols.map((c, i) => {
      const arrow = sort?.col === c.name ? (sort.dir > 0 ? " ▲" : " ▼") : "";
      const tag = c.type === "cat" ? "abc" : "123";
      return `<button type="button" class="th${data.target === c.name ? " is-target" : ""}${c.derived ? " is-derived" : ""}" data-i="${i}" role="columnheader" title="クリックでメニュー（並べ替え・散布図の軸に使う）"><small>${tag}</small>${esc(c.label || c.name)}${data.target === c.name ? " 🎯" : ""}${arrow}</button>`;
    }).join("");
    frow.innerHTML = `<div></div>` + cols.map((c) => `<input data-col="${esc(c.name)}" placeholder="${c.type === "num" ? ">5 / 2〜4" : "含む文字"}" value="${esc(filters[c.name] || "")}" aria-label="${esc(c.name)} のフィルタ">`).join("");
  }

  function recompute() {
    if (!data) return;
    let rows = data.rows;
    const q = search.value.trim().toLowerCase();
    if (q) rows = rows.filter((r) => cols.some((c) => String(r[c.name] ?? "").toLowerCase().includes(q)));
    for (const [col, expr] of Object.entries(filters)) {
      const c = cols.find((cc) => cc.name === col);
      const p = c && makePred(col, c.type, expr);
      if (p) rows = rows.filter(p);
    }
    const sel = activeSelection(data.rows);
    if (onlySel.firstChild.checked && sel) rows = rows.filter((r) => sel.has(r._id));
    if (sort) {
      const { col, dir } = sort;
      rows = [...rows].sort((a, b) => {
        const x = a[col], y = b[col];
        if (x == null) return y == null ? 0 : 1;
        if (y == null) return -1;
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ja")) * dir;
      });
    }
    view = rows;
    body.style.height = view.length * RH + "px";
    count.textContent = view.length === data.rows.length ? `${data.rows.length.toLocaleString()}行` : `${view.length.toLocaleString()} / ${data.rows.length.toLocaleString()}行`;
    // LK-03 絞り込みを他のビューに伝える（条件が変わったときだけ）
    const active = q || Object.values(filters).some((v) => v.trim());
    const key = active ? `${q}|${JSON.stringify(filters)}|${data.rows.length}` : "";
    if (key !== lastKey || (active && data.rows !== lastRows)) { // 同じ条件でも、データが入れ替わったら伝え直す
      lastKey = key; lastRows = data.rows;
      const label = [q && `「${q}」を含む`, ...Object.entries(filters).filter(([, v]) => v.trim()).map(([k, v]) => `${k} ${v}`)].filter(Boolean).join("・");
      onFilter?.(active ? view.map((r) => r._id) : null, `表の絞り込み：${label}`);
    }
    render();
  }

  function render() {
    if (!data) return;
    const top = Math.max(0, scroll.scrollTop - 60);
    const start = Math.max(0, Math.floor(top / RH) - 4), end = Math.min(view.length, start + Math.ceil(scroll.clientHeight / RH) + 10);
    const sel = activeSelection(data.rows), hov = store.hover;
    let html = "";
    for (let i = start; i < end; i++) {
      const r = view[i];
      const cls = `tr${sel?.has(r._id) ? " sel" : ""}${hov === r._id ? " hov" : ""}${sel && !sel.has(r._id) ? " dim" : ""}`;
      html += `<div class="${cls}" role="row" data-id="${r._id}" style="top:${i * RH}px;grid-template-columns:${template}"><div class="td num">${subset?.has(r._id) ? "◆ " : ""}${esc(r._label ?? (r._id % 10000000) + 1)}</div>`;
      for (const c of cols) {
        const v = r[c.name];
        const extra = c.cellClass ? " " + c.cellClass(r) : "";
        html += `<div class="td${typeof v === "number" ? " num" : ""}${v == null ? " na" : ""}${extra}" data-col="${esc(c.name)}">${c.render ? c.render(r) : v == null ? "欠損" : esc(fmt(v))}</div>`;
      }
      html += `</div>`;
    }
    body.innerHTML = html;
  }

  /** LK-06 他のビューで選ばれた行が見えるようにスクロール */
  function scrollToSelection() {
    if (!data) return;
    const sel = activeSelection(data.rows);
    if (!sel) return;
    const i = view.findIndex((r) => sel.has(r._id));
    if (i < 0) return;
    const y = i * RH, top = scroll.scrollTop, hh = head.offsetHeight + (frow.hidden ? 0 : frow.offsetHeight);
    if (y < top || y > top + scroll.clientHeight - hh - RH) scroll.scrollTo({ top: Math.max(0, y - 40), behavior: "smooth" });
  }

  scroll.addEventListener("scroll", rafThrottle(render));
  body.addEventListener("click", (e) => {
    const tr = e.target.closest(".tr");
    if (tr) onSelect?.([+tr.dataset.id], e);
  });
  body.addEventListener("mouseover", (e) => {
    const tr = e.target.closest(".tr");
    if (tr) setHover(+tr.dataset.id, nodeId);
  });
  body.addEventListener("mouseleave", () => { if (store.hoverSource === nodeId) setHover(null, nodeId); });
  // LK-05 ダブルクリックでセル編集
  body.addEventListener("dblclick", (e) => {
    const td = e.target.closest(".td[data-col]");
    if (!td) return;
    const col = cols.find((c) => c.name === td.dataset.col);
    if (!col || col.derived || col.render) return;
    if (!canEdit()) { bus.emit("toast", { msg: "このデータは前処理やモデルの出力なので、ここでは編集できません。元データにつないだ表で編集してください。", type: "warn" }); return; }
    const id = +td.parentElement.dataset.id, row = data.rows.find((r) => r._id === id);
    const input = h("input", { class: "cell-edit", value: row[col.name] ?? "", "aria-label": `${col.name} を編集` });
    td.textContent = ""; td.append(input); input.focus(); input.select();
    let done = false;
    const commit = (ok) => {
      if (done) return;
      done = true;
      if (ok) {
        const raw = input.value.trim();
        let v = raw === "" ? null : col.type === "num" ? Number(raw) : raw;
        if (col.type === "num" && raw !== "" && !Number.isFinite(v)) { bus.emit("toast", { msg: `「${col.name}」は数値の列です。数字を入力してください。`, type: "warn" }); v = undefined; }
        if (v !== undefined && v !== row[col.name]) onEdit?.(id, col.name, v);
      }
      render();
    };
    input.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") commit(true); if (ev.key === "Escape") commit(false); });
    input.addEventListener("blur", () => commit(true));
  });

  // LK-04 列見出しのメニュー
  head.addEventListener("click", (e) => {
    const th = e.target.closest(".th[data-i]");
    if (!th) return;
    const c = cols[+th.dataset.i];
    openMenu(th, [
      { label: "▲ 小さい順に並べ替え", run: () => { sort = { col: c.name, dir: 1 }; buildHead(); recompute(); } },
      { label: "▼ 大きい順に並べ替え", run: () => { sort = { col: c.name, dir: -1 }; buildHead(); recompute(); } },
      sort && { label: "並べ替えを解除", run: () => { sort = null; buildHead(); recompute(); } },
      "-",
      { label: "散布図の X 軸にする", run: () => requestAxis({ x: c.name, from: nodeId }) },
      { label: "散布図の Y 軸にする", run: () => requestAxis({ y: c.name, from: nodeId }) },
      { label: "散布図の色分けに使う", run: () => requestAxis({ color: c.name, from: nodeId }) },
      { label: "ヒストグラムで見る", run: () => requestAxis({ hist: c.name, from: nodeId }) },
    ]);
  });
  fbtn.addEventListener("click", () => {
    frow.hidden = !frow.hidden;
    fbtn.setAttribute("aria-pressed", String(!frow.hidden));
    if (!frow.hidden) frow.querySelector("input")?.focus();
  });
  const refilter = debounce(recompute, 160);
  frow.addEventListener("input", (e) => { filters[e.target.dataset.col] = e.target.value; refilter(); });
  search.addEventListener("input", refilter);
  onlySel.addEventListener("change", recompute);

  const offs = [
    bus.on("selection", ({ source }) => {
      if (onlySel.firstChild.checked) recompute(); else render();
      if (source !== nodeId) scrollToSelection();
    }),
    bus.on("hover", ({ source }) => { if (source !== nodeId) render(); }),
  ];
  return {
    setData,
    rows: () => view,
    destroy() { offs.forEach((f) => f()); },
    clearFilters() { search.value = ""; filters = {}; buildHead(); recompute(); },
  };
}

/* ---------- 小さなポップアップメニュー（列見出しなどで使う） ---------- */
export function openMenu(anchor, items) {
  document.querySelector(".pop-menu")?.remove();
  const m = h("div", { class: "pop-menu", role: "menu" });
  for (const it of items) {
    if (!it) continue;
    if (it === "-") { m.append(h("hr")); continue; }
    m.append(h("button", { type: "button", role: "menuitem", disabled: it.disabled || null, onclick: () => { m.remove(); it.run(); } }, it.label));
  }
  document.body.append(m);
  const b = anchor.getBoundingClientRect();
  m.style.left = Math.min(innerWidth - m.offsetWidth - 8, b.left) + "px";
  m.style.top = (b.bottom + m.offsetHeight > innerHeight ? Math.max(8, b.top - m.offsetHeight) : b.bottom + 2) + "px";
  m.querySelector("button")?.focus();
  const close = (e) => { if (!m.contains(e.target)) { m.remove(); off(); } };
  const key = (e) => {
    if (e.key === "Escape") { m.remove(); off(); anchor.focus?.(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const bs = [...m.querySelectorAll("button:not([disabled])")], i = bs.indexOf(document.activeElement);
      bs[(i + (e.key === "ArrowDown" ? 1 : bs.length - 1)) % bs.length]?.focus(); e.preventDefault();
    }
  };
  const off = () => { document.removeEventListener("pointerdown", close, true); document.removeEventListener("keydown", key, true); };
  setTimeout(() => { document.addEventListener("pointerdown", close, true); document.addEventListener("keydown", key, true); });
  return m;
}
