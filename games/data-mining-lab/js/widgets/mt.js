// widgets/mt.js — MT法（マハラノビス・タグチ法）による異常検知
//  単位空間（正常データ）を基準に、各行が「正常のまとまり」からどれだけ外れているかを MD²（マハラノビス距離の2乗／項目数）で測る。
//  ・単位空間の決め方：列の値で指定（例：判定＝正常）／別データ（Reference 入力）／全データ
//  ・しきい値：カイ二乗分布の 99%・99.9% 点（自動）または手入力
//  ・なぜ異常？：項目ごとの寄与（合計が MD²）
//  ・項目選択：2水準直交表＋望大特性 SN 比の要因効果（利得）で、異常の検出に効く項目を選ぶ
import { register, UserError } from "../registry.js";
import { select as storeSelect, clearSelection, modeFromEvent, store, bus } from "../store.js";
import { h, esc, fmt, pct, palHex } from "../util.js";
import { showTip, hideTip } from "../charts/tip.js";
import { fitMT, mdOf, contributions, chi2Quantile, itemSelection } from "../ml/mt.js";
import { aucBinary } from "../ml/common.js";
import { emptyView, colOpts } from "./_shared.js";
import { layout, select, seg, slider, note } from "../ui.js";
import { helpBtn } from "../glossary.js";
import { saveCSV } from "../export.js";

const MD = "MD", JUDGE = "MT判定";
const NORMAL_WORDS = ["正常", "良品", "OK", "ok", "Normal", "normal", "合格", "0", "いいえ", "No", "no", "False", "false"];
const SEL_MAX_UNIT = 4000, SEL_MAX_ABN = 1500; // 項目選択の計算量の上限（等間隔に間引く）

const thin = (rows, max) => (rows.length <= max ? rows : rows.filter((_, i) => i % Math.ceil(rows.length / max) === 0));

/** 単位空間の候補列（カテゴリ列）と正常値を推定 */
function guessUnit(d, prefer) {
  const cats = d.columns.filter((c) => c.type === "cat" && !c.date && !c.mtOut);
  const small = cats.filter((c) => (c.values?.length ?? 99) <= 20);
  const tgt = cats.find((c) => c.name === prefer) || small.find((c) => c.name === d.target) || small[0];
  if (!tgt) return null;
  const counts = new Map();
  for (const r of d.rows) if (r[tgt.name] != null) counts.set(r[tgt.name], (counts.get(r[tgt.name]) || 0) + 1);
  const val = NORMAL_WORDS.find((w) => counts.has(w)) ?? [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return val == null ? null : { col: tgt.name, val: String(val) };
}

export function itemCandidates(d, unitCol) {
  return d.columns.filter((c) => c.type === "num" && !c.ignore && !c.mtOut && c.name !== d.target && c.name !== unitCol).map((c) => c.name);
}

register({
  type: "mt", name: "MT法（異常検知）", category: "model", icon: "🩺", help: "MT法",
  desc: "正常データ（単位空間）を基準に、各行が「いつもの状態」からどれだけ外れているかをマハラノビス距離で測り、異常を見つけます。",
  inputs: [{ name: "Data", type: "Data" }, { name: "Reference", type: "Data", optional: true, label: "単位空間（正常データ）" }],
  outputs: [{ name: "Data", type: "Data" }, { name: "Anomalies", type: "Data", label: "異常と判定された行" }],
  params: { unit: "col", col: "", val: "", items: null, thrMode: "p99", thr: 4 },
  panelSize: [900, 620],
  run(inp, p, node) {
    const d = inp.Data, ref = inp.Reference;
    let mode = p.unit, col = p.col, val = p.val;
    if (mode === "ref" && !ref) throw new UserError("「単位空間」の入力に正常データをつなぐか、単位空間の決め方を変えてください。");
    if (mode === "col") {
      const c = d.columns.find((x) => x.name === col && x.type === "cat");
      const hasVal = c && d.rows.some((r) => String(r[col]) === val);
      if (!c || !hasVal) { const g = guessUnit(d, c ? col : null); if (g) ({ col, val } = g); else mode = "all"; }
    }
    const cand = itemCandidates(d, mode === "col" ? col : null);
    const items = p.items ? p.items.filter((i) => cand.includes(i)) : cand;
    if (!items.length) throw new UserError("MT法に使える数値の列がありません（左の「使う項目」を確認してください）。");
    const isUnit = mode === "col" ? (r) => String(r[col]) === val : () => true;
    const unitRows = mode === "ref" ? ref.rows : d.rows.filter(isUnit);
    if (unitRows.length < 3) throw new UserError(`単位空間（正常データ）が ${unitRows.length} 行しかありません。もっと多くの正常データが必要です。`);
    const model = fitMT(unitRows, items);
    if (!model.k) throw new UserError("選んだ項目は、単位空間の中で値がすべて同じです。ばらつきのある項目を選んでください。");
    if (unitRows.length <= model.k) throw new UserError(`単位空間の行数（${unitRows.length}行）が項目数（${model.k}）以下のため計算できません。正常データを増やすか、項目を減らしてください。`);
    const thr = p.thrMode === "manual" ? p.thr : chi2Quantile(p.thrMode === "p999" ? 0.999 : 0.99, model.k) / model.k;
    const md = d.rows.map((r) => mdOf(model, r));
    const flag = md.map((v) => v > thr);
    // 正解ラベル（単位空間を列の値で決めたとき：それ以外の値＝既知の異常）
    let labels = null, ev = null, sel = null;
    if (mode === "col") {
      labels = d.rows.map((r) => r[col] != null && String(r[col]) !== val);
      const pos = labels.filter(Boolean).length, neg = labels.length - pos;
      if (pos && neg) {
        let tp = 0, fp = 0;
        labels.forEach((l, i) => { if (flag[i]) l ? tp++ : fp++; });
        ev = { pos, neg, tp, fp, detect: tp / pos, falarm: fp / neg, auc: aucBinary(md, labels) };
        const abn = d.rows.filter((_, i) => labels[i]);
        if (model.k >= 2) sel = itemSelection(thin(unitRows, SEL_MAX_UNIT), thin(abn, SEL_MAX_ABN), model.items);
      } else labels = null;
    }
    const cnt = flag.filter(Boolean).length;
    node.state.mt = { mode, col, val, md, thr, flag, labels, ev, sel, model, n: unitRows.length, ids: d.rows.map((r) => r._id), cand, items, auto: p.items == null };
    node.state.badge = `異常 ${cnt.toLocaleString()}件`;
    const rows = d.rows.map((r, i) => ({ ...r, [MD]: Math.round(md[i] * 1e4) / 1e4, [JUDGE]: flag[i] ? "異常" : "正常" }));
    const columns = [...d.columns.filter((c) => c.name !== MD && c.name !== JUDGE),
      { name: MD, type: "num", derived: true, mtOut: true }, { name: JUDGE, type: "cat", values: ["正常", "異常"], derived: true, mtOut: true }];
    const out = { ...d, columns, rows };
    const anomalies = cnt ? { ...out, rows: rows.filter((_, i) => flag[i]), name: `${d.name || "データ"}（異常）` } : null;
    bus.emit("mt:done", { node, count: cnt, ev });
    return { Data: out, Anomalies: anomalies };
  },

  renderPanel(el, api) {
    const { controls, view } = layout(el, { wide: true });
    const st = api.node.state;
    const P = api.params;
    const unitSeg = seg({ label: "単位空間（正常データ）", help: "単位空間", value: P.unit, options: [{ value: "col", label: "列の値" }, { value: "ref", label: "別データ" }, { value: "all", label: "全データ" }], onChange: (v) => api.set({ unit: v }) });
    const colSel = select({ label: "どの列で決める？", options: [], value: P.col, onChange: (v) => api.set({ col: v, val: "" }) });
    const valSel = select({ label: "正常を表す値", options: [], value: P.val, onChange: (v) => api.set({ val: v }) });
    const thrSeg = seg({ label: "しきい値", help: "しきい値", value: P.thrMode, options: [{ value: "p99", label: "自動 99%" }, { value: "p999", label: "99.9%" }, { value: "manual", label: "手入力" }], onChange: (v) => api.set({ thrMode: v }) });
    const thrSl = slider({ label: "MD² のしきい値", min: 1, max: 30, step: 0.5, value: P.thr, onInput: (v) => api.set({ thr: v }, "debounce") });
    const itemsBox = h("div", { class: "field mt-items" });
    controls.append(unitSeg, colSel, valSel, thrSeg, thrSl, itemsBox,
      note("MD² は単位空間の平均がおよそ 1。しきい値を超えた行を「異常」と判定します。"));

    const kpi = h("div", { class: "mt-kpi" });
    const warn = h("div");
    const box = h("div", { class: "pn-chart mt-chart" });
    const cv = h("canvas", { role: "img", "aria-label": "各行の MD² とのしきい値" });
    box.append(cv);
    const tools = h("div", { class: "mt-tools" },
      h("span", { class: "pn-hint" }, "点をクリック／ドラッグで囲んで選択（Shift：追加）"),
      h("span", { class: "mt-legend" }),
      h("button", { type: "button", class: "mini-btn", onclick: () => { const m = st.mt; if (!m) return; const ids = m.ids.filter((_, i) => m.flag[i]); if (ids.length) storeSelect(ids, { source: api.node.id, data: api.outputs.Data }); } }, "異常と判定された行を選ぶ"));
    const why = h("div", { class: "mt-card" });
    const selCard = h("div", { class: "mt-card" });
    view.append(kpi, warn, tools, box, h("div", { class: "mt-cols" }, why, selCard));

    let focus = null, pts = [], brush = null, sizeKey = "";
    const css = (v) => getComputedStyle(el).getPropertyValue(v).trim();

    function controlsSync() {
      const d = api.inputs.Data, m = st.mt;
      colSel.hidden = valSel.hidden = P.unit !== "col";
      thrSl.hidden = P.thrMode !== "manual";
      if (!d) return;
      const cats = d.columns.filter((c) => c.type === "cat" && !c.date && !c.mtOut).map((c) => c.name);
      const col = m?.col || P.col;
      colSel.set(colOpts(cats), col);
      const vals = [...new Set(d.rows.map((r) => r[col]).filter((v) => v != null).map(String))].slice(0, 50);
      valSel.set(colOpts(vals), m?.val || P.val);
      const cand = m?.cand || itemCandidates(d, P.unit === "col" ? col : null);
      const on = new Set(P.items || cand);
      itemsBox.innerHTML = "";
      itemsBox.append(h("div", { class: "f-row" }, h("span", { class: "f-label" }, `使う項目（${cand.filter((c) => on.has(c)).length}/${cand.length}）`),
        h("button", { type: "button", class: "link-btn", onclick: () => api.set({ items: null }) }, "すべて")));
      const list = h("div", { class: "mt-checks" });
      for (const c of cand) {
        const id = `mt${api.node.id}-${c}`.replace(/\s/g, "_");
        const cb = h("input", { type: "checkbox", id, checked: on.has(c) || null });
        cb.addEventListener("change", () => { const next = cand.filter((x) => (x === c ? cb.checked : on.has(x))); api.set({ items: next.length === cand.length ? null : next }); });
        list.append(h("label", { for: id, class: "mt-check" }, cb, c));
      }
      itemsBox.append(list);
    }

    function drawChart() {
      const m = st.mt;
      const W = box.clientWidth, H = box.clientHeight;
      if (!m || !W || !H) return;
      const dpr = devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      const L = 52, R = 12, T = 10, B = 26;
      const n = m.md.length;
      const lo = Math.log10(Math.max(0.01, m.md.reduce((a, v) => (v > 0 && v < a ? v : a), m.thr) * 0.8));
      const hi = Math.log10(m.md.reduce((a, v) => (v > a ? v : a), m.thr) * 1.25);
      const X = (i) => L + (n <= 1 ? 0 : (i / (n - 1)) * (W - L - R));
      const Y = (v) => T + (1 - (Math.log10(Math.max(v, 1e-3)) - lo) / (hi - lo)) * (H - T - B);
      const ink = css("--ink"), sub = css("--sub"), grid = css("--grid");
      g.font = "11px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
      for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const k of [1, 2, 5]) {
        const v = k * 10 ** e, lv = Math.log10(v);
        if (lv < lo || lv > hi) continue;
        const y = Y(v);
        g.strokeStyle = grid; g.lineWidth = 1; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
        g.fillStyle = sub; g.fillText(fmt(v), L - 6, y);
      }
      g.save(); g.translate(12, (T + H - B) / 2); g.rotate(-Math.PI / 2); g.textAlign = "center"; g.fillStyle = sub; g.fillText("MD²（対数目盛）", 0, 0); g.restore();
      g.textAlign = "center"; g.fillStyle = sub; g.fillText("行の順番 →", (L + W - R) / 2, H - 9);
      const sel = store.selected;
      pts = new Array(n);
      // 系列色は固定順の 1 番（単位空間・各行）と 2 番（既知の異常、形も三角）。点は半径 4px＋2px の背景色の縁（多いときは小さく）
      const C_UNIT = palHex(0), C_ABN = palHex(1), surf = css("--panel") || "#fff";
      const dense = n > 2000, r0 = dense ? 2.6 : 4;
      const mark = (x, y, tri) => {
        g.beginPath();
        if (tri) { const r = r0 * 1.15; g.moveTo(x, y - r * 1.1); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8); g.closePath(); }
        else g.arc(x, y, r0, 0, Math.PI * 2);
      };
      const order = [...Array(n).keys()].sort((a, b) => (m.labels ? (m.labels[a] === true) - (m.labels[b] === true) : 0) || m.flag[a] - m.flag[b]);
      for (const i of order) {
        const x = X(i), y = Y(m.md[i]);
        pts[i] = [x, y];
        const known = m.labels ? m.labels[i] : null;
        mark(x, y, known === true);
        g.globalAlpha = m.flag[i] ? 1 : 0.5;
        if (!dense) { g.strokeStyle = surf; g.lineWidth = 2; g.stroke(); }
        g.fillStyle = known === true ? C_ABN : known === false || !m.labels ? C_UNIT : palHex(-1); g.fill();
      }
      g.globalAlpha = 1;
      if (sel.size) {
        g.strokeStyle = ink; g.lineWidth = 1.5;
        for (let i = 0; i < n; i++) if (sel.has(m.ids[i])) { g.beginPath(); g.arc(pts[i][0], pts[i][1], r0 + 3, 0, Math.PI * 2); g.stroke(); }
      }
      const ty = Y(m.thr);
      // しきい値は「参照線」：1.5px の破線・補助の文字色（系列色は使わない）。名前と数値を線の端に
      g.strokeStyle = sub; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(L, ty); g.lineTo(W - R, ty); g.stroke(); g.setLineDash([]);
      g.fillStyle = sub; g.textAlign = "right"; g.textBaseline = "bottom"; g.font = "600 11px system-ui, sans-serif";
      g.fillText(`しきい値 ${fmt(m.thr)}`, W - R - 2, ty - 3);
      if (focus != null && pts[focus]) { g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.arc(pts[focus][0], pts[focus][1], r0 + 4, 0, Math.PI * 2); g.stroke(); }
      if (brush) { g.fillStyle = "rgba(127,127,127,.12)"; g.strokeStyle = sub; g.lineWidth = 1; const [x0, y0, x1, y1] = brush; g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); g.strokeRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)); }
    }

    // クリック・ドラッグで選択
    const at = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener("pointerdown", (e) => { const [x, y] = at(e); brush = [x, y, x, y]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", (e) => {
      const [x, y] = at(e);
      if (brush) { brush[2] = x; brush[3] = y; hideTip(); drawChart(); return; }
      // いちばん近い点（24px 以内）の値を出す。値（MD²）が先、行が後
      const m = st.mt; if (!m) return;
      let best = -1, bd = 24 * 24;
      pts.forEach(([px, py], i) => { const dd = (px - x) ** 2 + (py - y) ** 2; if (dd < bd) { bd = dd; best = i; } });
      if (best < 0) return hideTip();
      const known = m.labels ? m.labels[best] : null;
      showTip(e, { value: `MD² ${fmt(m.md[best])}`, label: `${best + 1}行目`, note: `${m.flag[best] ? "⚠ 異常と判定" : "正常と判定"}${known === true ? "（既知の異常）" : known === false ? "（単位空間）" : ""}・しきい値 ${fmt(m.thr)}` });
    });
    cv.addEventListener("pointerleave", hideTip);
    cv.addEventListener("pointerup", (e) => {
      const m = st.mt; if (!brush || !m) { brush = null; return; }
      const [x0, y0, x1, y1] = brush; brush = null;
      const d = api.outputs.Data;
      if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 5) { // クリック：最も近い点
        let best = -1, bd = 81;
        pts.forEach(([x, y], i) => { const dd = (x - x1) ** 2 + (y - y1) ** 2; if (dd < bd) { bd = dd; best = i; } });
        if (best < 0) { if (modeFromEvent(e) === "new") clearSelection(api.node.id); drawChart(); return; }
        focus = best; drawWhy();
        storeSelect([m.ids[best]], { mode: modeFromEvent(e), source: api.node.id, data: d });
      } else {
        const [a, b, c, dd] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
        const ids = m.ids.filter((_, i) => pts[i] && pts[i][0] >= a && pts[i][0] <= b && pts[i][1] >= c && pts[i][1] <= dd);
        if (ids.length) storeSelect(ids, { mode: modeFromEvent(e), source: api.node.id, data: d });
        drawChart();
      }
    });

    function drawWhy() {
      const m = st.mt, d = api.inputs.Data;
      if (!m || !d) { why.innerHTML = ""; return; }
      if (focus == null || focus >= m.md.length) { let b = 0; m.md.forEach((v, i) => { if (v > m.md[b]) b = i; }); focus = b; }
      const row = d.rows[focus];
      const cs = contributions(m.model, row).slice(0, 8);
      const max = Math.max(1e-9, ...cs.map((c) => Math.abs(c.contrib)));
      why.innerHTML = `<h4>なぜ異常？ ${helpBtn("マハラノビス距離").outerHTML}</h4>
        <p class="mt-sub">${focus + 1}行目　MD² <b class="${m.flag[focus] ? "mt-ng" : ""}">${fmt(m.md[focus])}</b>（${m.flag[focus] ? "異常" : "正常"}）　点をクリックすると切り替わります</p>
        <div class="mt-bars">${cs.map((c) => `<div class="mt-bar" title="${esc(c.item)}：標準化した値 ${fmt(c.z)}、寄与 ${fmt(c.contrib)}">
          <span class="mt-bl">${esc(c.item)}</span><span class="mt-track"><i class="${c.contrib < 0 ? "neg" : ""}" style="width:${(Math.abs(c.contrib) / max) * 100}%"></i></span>
          <span class="mt-bv">${fmt(c.contrib)}<small>z=${c.z >= 0 ? "+" : ""}${fmt(c.z, 2)}</small></span></div>`).join("")}</div>
        <p class="pn-note">寄与の合計が MD² です。z は単位空間の平均から標準偏差いくつ分ずれているか。z が小さくても寄与が大きい項目は「項目どうしの関係」が崩れています。</p>`;
    }

    function drawSel() {
      const m = st.mt;
      if (!m) { selCard.innerHTML = ""; return; }
      if (!m.sel) {
        selCard.innerHTML = `<h4>項目選択（直交表・SN比） ${helpBtn("SN比").outerHTML}</h4><p class="pn-note">単位空間を「列の値」で決め、正常以外の値（既知の異常）が含まれていると、直交表で異常の検出に効く項目を調べられます。</p>`;
        return;
      }
      const s = m.sel, max = Math.max(1e-9, ...s.gains.map((g) => Math.abs(g.gain)));
      const sorted = [...s.gains].sort((a, b) => b.gain - a.gain);
      const db = (v) => (Number.isFinite(v) ? v.toFixed(2) + " dB" : "—");
      selCard.innerHTML = `<h4>項目選択（直交表 L${s.oa.N}・SN比） ${helpBtn("SN比").outerHTML}</h4>
        <p class="mt-sub">異常データの SN 比：全項目 <b>${db(s.snAll)}</b> → 利得がプラスの項目だけ <b>${db(s.snBest)}</b></p>
        <div class="mt-gain">${sorted.map((g) => `<div class="mt-g" title="使う ${db(g.sn1)} ／ 使わない ${db(g.sn2)}">
          <span class="mt-bl">${esc(g.item)}</span>
          <span class="mt-gt"><span class="mt-neg">${g.gain < 0 ? `<i style="width:${(-g.gain / max) * 100}%"></i>` : ""}</span><span class="mt-pos">${g.gain > 0 ? `<i style="width:${(g.gain / max) * 100}%"></i>` : ""}</span></span>
          <span class="mt-bv ${g.gain > 0 ? "" : "mt-off"}">${g.gain >= 0 ? "+" : ""}${g.gain.toFixed(2)}</span></div>`).join("")}</div>
        <p class="pn-note">利得（dB）＝その項目を「使う」ときと「使わない」ときの SN 比の差。プラスの項目が異常の検出に効いています。</p>`;
      if (s.best.length && s.best.length < s.gains.length) {
        selCard.append(h("button", { type: "button", class: "btn", onclick: () => api.set({ items: s.best }) }, `✔ おすすめの ${s.best.length} 項目だけで計算する`));
      }
    }

    function render() {
      controlsSync();
      const m = st.mt, d = api.inputs.Data;
      if (!m || !d || api.node.status !== "done") {
        kpi.innerHTML = ""; warn.innerHTML = ""; why.innerHTML = ""; selCard.innerHTML = ""; tools.hidden = true; box.hidden = false;
        const g = cv.getContext("2d"); g.clearRect(0, 0, cv.width, cv.height);
        emptyView(why, api.node.message || "Data をつなぐと、各行の異常度（MD²）が出ます。正常データだけの表を「単位空間」入力につなぐこともできます。");
        return;
      }
      tools.hidden = false;
      tools.querySelector(".mt-legend").innerHTML = m.labels
        ? `<span><i class="dot" style="background:var(--s1)"></i>単位空間（${esc(m.val)}）</span><span><i class="tri"></i>既知の異常</span>${m.labels.some((v) => v == null) ? `<span><i class="dot" style="background:var(--s-other)"></i>その他の行</span>` : ""}<span><i class="lg-line" style="background:var(--sub)"></i>しきい値</span>`
        : `<span><i class="dot" style="background:var(--s1)"></i>各行</span><span><i class="lg-line" style="background:var(--sub)"></i>しきい値</span>`;
      const cnt = m.flag.filter(Boolean).length;
      const unitTxt = m.mode === "col" ? `${esc(m.col)} ＝ ${esc(m.val)}` : m.mode === "ref" ? "別データ" : "全データ";
      kpi.innerHTML = `<div class="stat"><span>単位空間</span><b>${m.n.toLocaleString()}行</b><small>${unitTxt}</small></div>
        <div class="stat"><span>項目数</span><b>${m.model.k}</b></div>
        <div class="stat"><span>しきい値（MD²）</span><b>${fmt(m.thr)}</b></div>
        <div class="stat ${cnt ? "alert" : ""}"><span>異常と判定</span><b>${cnt.toLocaleString()}行</b><small>${pct(cnt / m.md.length)}</small></div>
        ${m.ev ? `<div class="stat"><span>検出率 ${helpBtn("再現率").outerHTML}</span><b>${pct(m.ev.detect)}</b><small>既知の異常 ${m.ev.pos}行中 ${m.ev.tp}行</small></div>
        <div class="stat"><span>誤報率</span><b>${pct(m.ev.falarm)}</b><small>正常 ${m.ev.neg}行中 ${m.ev.fp}行</small></div>
        <div class="stat"><span>AUC ${helpBtn("AUC").outerHTML}</span><b>${m.ev.auc == null ? "—" : m.ev.auc.toFixed(3)}</b></div>` : ""}`;
      const w = [];
      if (m.model.dropped.length) w.push(`単位空間で値が一定のため外した項目：${m.model.dropped.map(esc).join("、")}`);
      if (m.model.ridge) w.push("項目どうしの相関が強すぎて（多重共線性）逆行列が不安定なため、補正して計算しています。似た項目を外すと安定します。");
      else if (m.model.collinear.length) w.push(`ほぼ同じ動きをする項目があります：${m.model.collinear.slice(0, 3).map(([a, b, r]) => `${esc(a)}×${esc(b)}（r=${r.toFixed(3)}）`).join("、")}。どちらかを外すと安定します。`);
      if (m.n < m.model.k * 3) w.push(`単位空間の行数（${m.n}行）が項目数の3倍未満です。正常データを増やすと判定が安定します。`);
      if (m.mode === "all") w.push("全データを単位空間にしています。異常が多く混ざっていると基準がぶれるため、可能なら正常データだけを指定してください。");
      warn.innerHTML = w.map((t) => `<p class="pn-msg m-warn">ℹ ${t}</p>`).join("");
      drawChart(); drawWhy(); drawSel();
    }

    const ro = new ResizeObserver(() => { const k = box.clientWidth + "x" + box.clientHeight; if (k !== sizeKey) { sizeKey = k; drawChart(); } });
    ro.observe(box);
    api.on("selection", () => drawChart());
    api.on("theme", () => drawChart());
    return {
      update() { focus = null; render(); },
      destroy() { ro.disconnect(); },
      chartEl: () => box,
      canExport: () => !!st.mt && api.node.status === "done",
      exportCSV() {
        const m = st.mt, d = api.inputs.Data;
        const cols = d.columns.filter((c) => !c.mtOut).map((c) => c.name);
        saveCSV("MT法の結果", [...cols, "MD²", "MT判定"], d.rows.map((r, i) => [...cols.map((c) => r[c]), m.md[i], m.flag[i] ? "異常" : "正常"]));
      },
    };
  },
});
