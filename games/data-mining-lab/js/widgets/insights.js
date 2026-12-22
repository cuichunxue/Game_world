// widgets/insights.js — 気づき：当てたい列との差・相関・欠損・外れ値などを自動で提案する（IN-07）。調べ方は insight.js
import { register } from "../registry.js";
import { h, esc } from "../util.js";
import { engine } from "../engine.js";
import { openPanel } from "../panel.js";
import { bus } from "../store.js";
import { analyze } from "../insight.js";
import { emptyView } from "./_shared.js";
import { helpBtn } from "../glossary.js";

/** 気づきのボタン → 同じデータにつながったウィジェットを開く（なければ追加してつなぐ） */
function ensureWidget(node, type, params, from) {
  const up = engine.upstreamOf(node.id, "Data")[0];
  if (!up) return;
  let target = engine.downstreamOf(up.node.id).find((n) => n.type === type);
  if (!target) {
    target = engine.addNode(type, node.x + 150, node.y + 120 + Math.random() * 40, {});
    engine.addLink(up.node.id, up.port, target.id, "Data");
  }
  if (Object.keys(params).length) engine.setParams(target.id, params);
  // 「気づき」を隠さないよう、左に余白があればその隣に開く（続けて次の項目を押せる）
  const r = from?.getBoundingClientRect(), w = r ? Math.min(620, Math.round(r.left) - 18) : 0;
  setTimeout(() => { openPanel(target, w >= 380 ? { x: r.left - w - 10, y: r.top, w, h: r.height } : undefined); bus.emit("node:reset", target); }, 60);
}

register({
  type: "insights", name: "気づき", category: "explore", icon: "💡",
  desc: "データを自動で調べて、目立つ差・相関・欠損・外れ値を文章で示します。ボタンで該当のグラフを開けます。",
  inputs: [{ name: "Data", type: "Data" }],
  panelSize: [560, 500],
  run(inp, _, node) {
    node.state.insights = analyze(inp.Data);
    node.state.badge = `${node.state.insights.length}件`;
    return {};
  },
  renderPanel(el, api) {
    const box = h("div", { class: "pn-fill scroll" });
    el.append(box);
    box.addEventListener("click", (e) => {
      if (e.target.closest("[data-src]")) { let f = engine.upstreamOf(api.node.id, "Data")[0]?.node; while (f && !["file", "selectcols"].includes(f.type) && engine.upstreamOf(f.id, "Data")[0]) f = engine.upstreamOf(f.id, "Data")[0].node; if (f) openPanel(f); return; }
      if (e.target.closest("[data-report]")) return bus.emit("report");
      const b = e.target.closest("[data-i]");
      if (!b) return;
      const it = api.node.state.insights[+b.dataset.i];
      ensureWidget(api.node, it.act.type, it.act.params, box.closest(".panel"));
      bus.emit("insight:open");
    });
    return {
      update() {
        const list = api.node.state.insights;
        if (!list || !api.inputs.Data) return emptyView(box);
        const t = api.inputs.Data.target, link = (label) => `<button type="button" class="mini-btn" data-src>${label}</button>`;
        box.innerHTML = `<p class="pn-note in-target">${t ? `当てたい列：<b>${esc(t)}</b>　${link("変える")}` : `結果を表す列（判定・売上など）を選ぶと、何が影響しているかを調べます。${link("当てたい列を選ぶ")}`}</p><ul class="insights">${list.map((it, i) => `<li><span class="ic" aria-hidden="true">${it.icon}</span><div><p>${it.text} ${it.term ? helpBtn(it.term).outerHTML : ""}</p>${it.act ? `<button type="button" class="mini-btn" data-i="${i}">${esc(it.act.label)} →</button>` : ""}</div></li>`).join("")}</ul><p class="pn-note">差や関係があっても、それが原因とは限りません。現場の状況とあわせて確かめてください。</p><button type="button" class="mini-btn" data-report>📄 この結果をレポートにする</button>`;
      },
    };
  },
});
