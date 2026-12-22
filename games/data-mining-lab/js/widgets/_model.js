// widgets/_model.js — モデル系ウィジェットの共通部分
// IN-01 スライダーを動かすと交差検証の成績と決定境界がその場で変わる / IN-02 決定境界の表示
import { register } from "../registry.js";
import { select as storeSelect, clearSelection, modeFromEvent, viewRows, bus } from "../store.js";
import { h, esc, fmt, pct, colorScale, palHex, MAX_SERIES, gradient, rafThrottle } from "../util.js";
import { fit } from "../ml/learners.js";
import { taskOf, classesOf, rng, baseline } from "../ml/common.js";
import { numValues, isNum } from "../ml/stats.js";
import { runCV } from "../ml/remote.js";
import { createScatter } from "../charts/scatter.js";
import { emptyView, colOpts } from "./_shared.js";
import { layout, select } from "../ui.js";
import { helpBtn } from "../glossary.js";

const LIVE_MAX = 2000;
export function sampleRows(rows, n, seed = 3) {
  if (rows.length <= n) return rows;
  const r = rng(seed), idx = rows.map((_, i) => i);
  for (let i = 0; i < n; i++) { const j = i + Math.floor(r() * (idx.length - i)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, n).sort((a, b) => a - b).map((i) => rows[i]);
}

/** 目的変数をよく分ける数値列のペア（決定境界の初期表示用） */
export function bestPair(d, features) {
  const nums = features.filter((f) => d.columns.find((c) => c.name === f)?.type === "num");
  if (nums.length < 2) return nums;
  const task = taskOf(d);
  const score = (c) => {
    const vals = numValues(d.rows, c);
    const m = vals.reduce((a, b) => a + b, 0) / (vals.length || 1);
    let tot = 0;
    for (const v of vals) tot += (v - m) ** 2;
    if (!tot) return 0;
    if (task === "classification") {
      const g = new Map();
      for (const r of d.rows) if (isNum(r[c])) { const k = r[d.target]; if (!g.has(k)) g.set(k, []); g.get(k).push(r[c]); }
      let between = 0;
      for (const a of g.values()) { const ma = a.reduce((x, y) => x + y, 0) / a.length; between += a.length * (ma - m) ** 2; }
      return between / tot;
    }
    return 0;
  };
  return [...nums].sort((a, b) => score(b) - score(a)).slice(0, 2);
}

/** IN-02 決定境界：2つの列だけで同じ設定のモデルを学習し、格子ごとに予測して塗り分ける */
export function boundaryImage(kind, params, d, fx, fy) {
  const rows = sampleRows(d.rows.filter((r) => isNum(r[fx]) && isNum(r[fy]) && r[d.target] != null), 1500);
  if (rows.length < 5) return null;
  const sub = { ...d, rows, columns: d.columns.filter((c) => c.name === fx || c.name === fy || c.name === d.target) };
  const task = taskOf(d), classes = classesOf(d);
  let m;
  try { m = fit(kind, params, sub, { classes, features: [fx, fy] }); } catch { return null; }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of d.rows) { const a = r[fx], b = r[fy]; if (!isNum(a) || !isNum(b)) continue; x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
  const px = (x1 - x0 || 1) * 0.08, py = (y1 - y0 || 1) * 0.08;
  x0 -= px; x1 += px; y0 -= py; y1 += py;
  const G = 72, cv = document.createElement("canvas");
  cv.width = G; cv.height = G;
  const ctx = cv.getContext("2d"), img = ctx.createImageData(G, G);
  const hex = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const pal = Array.from({ length: MAX_SERIES + 1 }, (_, k) => hex(palHex(k < MAX_SERIES ? k : -1)));
  let lo = Infinity, hi = -Infinity;
  if (task === "regression") for (const r of rows) { lo = Math.min(lo, r[d.target]); hi = Math.max(hi, r[d.target]); }
  const probe = {};
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    probe[fx] = x0 + ((i + 0.5) / G) * (x1 - x0);
    probe[fy] = y1 - ((j + 0.5) / G) * (y1 - y0);
    const p = m.predict(probe), o = (j * G + i) * 4;
    let rgb, a = 255;
    if (task === "classification") {
      const k = classes.indexOf(p.value);
      rgb = pal[k >= 0 && k < MAX_SERIES ? k : MAX_SERIES];
      const pm = Math.max(...p.probs), K = classes.length;
      a = Math.round(255 * (0.35 + 0.65 * Math.max(0, (pm - 1 / K) / (1 - 1 / K))));
    } else rgb = gradient((p.value - lo) / (hi - lo || 1)).match(/\d+/g).map(Number);
    img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: cv, x0, x1, y0, y1 };
}

/** スコアの表示（前回との差を矢印で） */
/** 正解率は「全部いちばん多い値と答える」場合と比べて初めて良し悪しがわかる */
export function baselineHTML(metrics) {
  const b = baseline(metrics);
  if (!b) return "";
  const gain = metrics.acc - b.acc;
  return `<small class="base${gain <= 0 ? " bad" : ""}">全部「${esc(b.cls)}」と答えた場合 ${pct(b.acc)}${gain <= 0 ? "<br>⚠ このモデルの正解率は、それを上回っていません" : ""}</small>`;
}
export function scoreHTML(task, metrics, prev) {
  if (!metrics) return "—";
  if (task === "classification") {
    const d = prev?.acc != null ? metrics.acc - prev.acc : 0;
    return `<span class="big">${pct(metrics.acc)}</span>${Math.abs(d) > 0.0005 ? `<span class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${(Math.abs(d) * 100).toFixed(1)}pt</span>` : ""}<small>正解率 ${helpBtn("正解率").outerHTML}　F1 ${fmt(metrics.f1)} ${helpBtn("F1").outerHTML}</small>${baselineHTML(metrics)}`;
  }
  const d = prev?.rmse != null ? metrics.rmse - prev.rmse : 0;
  return `<span class="big">${fmt(metrics.rmse)}</span>${Math.abs(d) > 1e-4 ? `<span class="delta ${d < 0 ? "up" : "down"}">${d < 0 ? "▲ 改善" : "▼ 悪化"} ${fmt(Math.abs(d))}</span>` : ""}<small>RMSE（ズレの大きさ）${helpBtn("RMSE").outerHTML}　R² ${fmt(metrics.r2)} ${helpBtn("R²").outerHTML}</small>`;
}

/**
 * モデル系ウィジェットを登録する
 * @param o.controls (api) => 要素の配列（パラメータのスライダーなど）
 * @param o.extra (box, api, model) => 追加の表示（決定木の図・係数など）
 */
export function modelWidget(o) {
  register({
    type: o.type, name: o.name, category: "model", icon: o.icon, desc: o.desc, help: o.help,
    inputs: [{ name: "Data", type: "Data" }],
    outputs: [{ name: "Model", type: "Model" }],
    params: o.params,
    panelSize: o.panelSize || [760, 560],
    run(inp, p, node) {
      const m = fit(o.kind, p, inp.Data);
      m.trainData = inp.Data;
      node.state.badge = o.badge ? o.badge(p, m) : "";
      bus.emit("model:trained", { node, model: m });
      return { Model: m };
    },
    renderPanel(el, api) {
      const { controls, view } = layout(el, { wide: true });
      const score = h("div", { class: "live-score", "aria-live": "polite" }, h("small", {}, "5分割交差検証の成績（ライブ）", helpBtn("交差検証")), h("div", { class: "ls-body" }, "—"));
      controls.append(...o.controls(api), score);
      const bwrap = h("section", { class: "bd" });
      const bhead = h("div", { class: "bd-head" });
      const chartBox = h("div", { class: "pn-chart bd-chart" });
      bwrap.append(bhead, chartBox);
      const extraBox = h("section", { class: "extra" });
      view.append(bwrap, extraBox);
      let chart = null, prev = null, lastKey = "", lastData = null;
      const fx = select({ label: "横軸", options: [], value: "", onChange: (v) => { api.node.state.bx = v; drawBoundary(); } });
      const fy = select({ label: "縦軸", options: [], value: "", onChange: (v) => { api.node.state.by = v; drawBoundary(); } });
      bhead.append(h("h4", {}, "決定境界 ", helpBtn("決定境界")), fx, fy);

      function drawBoundary() {
        const d = api.inputs.Data, m = api.outputs.Model;
        if (!d || !m) { bwrap.hidden = true; return; }
        const nums = m.features.filter((f) => d.columns.find((c) => c.name === f)?.type === "num");
        if (nums.length < 2) { bwrap.hidden = true; return; }
        bwrap.hidden = false;
        let [bx, by] = [api.node.state.bx, api.node.state.by];
        if (!nums.includes(bx) || !nums.includes(by) || bx === by) [bx, by] = bestPair(d, nums);
        api.node.state.bx = bx; api.node.state.by = by;
        fx.set(colOpts(nums), bx); fy.set(colOpts(nums), by);
        if (!chart) chart = createScatter(chartBox, {
          nodeId: api.node.id,
          onSelect: (ids, e) => (ids && ids.length ? storeSelect(ids, { mode: modeFromEvent(e), source: api.node.id, data: api.inputs.Data }) : clearSelection(api.node.id)),
        });
        const t0 = performance.now();
        const b = boundaryImage(o.kind, api.params, d, bx, by);
        api.node.state.bdMs = performance.now() - t0;
        chart.setData({ rows: viewRows(d.rows, api.node.id), columns: d.columns, x: bx, y: by, colorCol: d.target, scale: colorScale(d, d.target), boundary: b });
      }
      const drawLater = rafThrottle(drawBoundary);

      function liveCV() {
        const d = api.inputs.Data, m = api.outputs.Model;
        const body = score.querySelector(".ls-body");
        if (!d || !m) { body.textContent = "—"; return; }
        const key = JSON.stringify(api.params);
        if (key === lastKey && d === lastData) return; // 行数が同じでも中身が変われば測り直す
        if (d !== lastData) prev = null;
        lastKey = key; lastData = d;
        const data = d.rows.length > LIVE_MAX ? { ...d, rows: sampleRows(d.rows, LIVE_MAX) } : d;
        score.classList.add("busy");
        runCV("live:" + api.node.id, { kind: o.kind, params: api.params, data, folds: 5 })
          .then((res) => {
            score.classList.remove("busy");
            body.innerHTML = scoreHTML(res.task, res.metrics, prev) + (d.rows.length > LIVE_MAX ? `<small>（${LIVE_MAX.toLocaleString()}行で概算）</small>` : "");
            prev = res.metrics;
            api.node.state.live = res;
            o.onLive?.(api, res);
            bus.emit("live:score", { node: api.node, res, data: d });
          })
          .catch((e) => { if (!e.superseded) { score.classList.remove("busy"); body.textContent = e.message; } });
      }

      return {
        update() {
          const d = api.inputs.Data, m = api.outputs.Model;
          if (!d || !m) {
            chart?.destroy(); chart = null; chartBox.innerHTML = ""; bwrap.hidden = true;
            extraBox.innerHTML = ""; emptyView(extraBox, api.node.status === "error" ? "設定やデータを見直してください（上のメッセージ）。" : undefined);
            score.querySelector(".ls-body").textContent = "—";
            return;
          }
          drawLater();
          liveCV();
          if (o.extra) o.extra(extraBox, api, m); else extraBox.innerHTML = "";
        },
        destroy() { chart?.destroy(); },
      };
    },
  });
}
export { esc, fmt, pct, h };
