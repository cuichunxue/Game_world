// widgets/tree.js — 決定木：深さと最小サンプル数を指定、木を表示（IN-04 成長の様子・ノードのクリックで該当データが光る）
import { modelWidget, h, esc, fmt } from "./_model.js";
import { slider } from "../ui.js";
import { renderTree } from "../charts/treeview.js";
import { select as storeSelect, modeFromEvent, setFilter, bus } from "../store.js";

modelWidget({
  type: "tree", kind: "tree", name: "決定木", icon: "🌳", help: "決定木",
  desc: "はい/いいえ の質問をくり返して予測します。木の形で中身が読めます。",
  params: { maxDepth: 3, minSamples: 5 },
  badge: (p, m) => `深さ${m.info.depth}・葉${m.info.leaves}`,
  panelSize: [820, 620],
  controls: (api) => [
    slider({ label: "最大の深さ", help: "過学習", min: 1, max: 10, value: api.params.maxDepth, onInput: (v) => api.set({ maxDepth: v }, "debounce") }),
    slider({ label: "葉の最小サンプル数", min: 1, max: 50, value: api.params.minSamples, onInput: (v) => api.set({ minSamples: v }, "debounce") }),
  ],
  extra(box, api, m) {
    const st = api.node.state;
    if (!box.querySelector(".tree-tools")) {
      box.innerHTML = "";
      const play = h("button", { type: "button", class: "btn primary", "data-act": "grow" }, "▶ 成長を再生");
      const lvl = h("span", { class: "tree-lvl" });
      const imp = h("div", { class: "imp" });
      const tv = h("div", { class: "tree-box" });
      box.append(h("div", { class: "tree-tools" }, h("h4", {}, "木の中身"), play, lvl), tv, imp);
      play.addEventListener("click", () => {
        clearInterval(st.timer);
        st.show = 0;
        draw();
        st.timer = setInterval(() => {
          st.show++;
          draw();
          if (st.show >= (api.outputs.Model?.info.depth ?? 0)) { clearInterval(st.timer); st.show = 99; bus.emit("tree:grown"); }
        }, 750);
      });
    }
    const draw = () => {
      const model = api.outputs.Model;
      if (!model) return;
      const tv = box.querySelector(".tree-box");
      const shown = Math.min(st.show ?? 99, model.info.depth);
      box.querySelector(".tree-lvl").textContent = `深さ ${shown} / ${model.info.depth}　葉 ${model.info.leaves}`;
      renderTree(tv, {
        root: model.info.root, classes: model.classes, showDepth: st.show ?? 99, activeId: st.activeNode,
        onNode(n, e) {
          st.activeNode = n.id;
          const ids = new Set(n.ids);
          storeSelect([...ids], { mode: modeFromEvent(e), source: api.node.id, data: api.inputs.Data });
          setFilter(null);
          draw();
          bus.emit("toast", { msg: `このノードに来た ${n.n}件のデータを選びました。散布図と表で光ります。` });
        },
      });
      const imp = Object.entries(model.info.importance).sort((a, b) => b[1] - a[1]);
      const tot = imp.reduce((s, x) => s + x[1], 0) || 1;
      box.querySelector(".imp").innerHTML = imp.length ? `<h4>よく使われた列（重要度）</h4>${imp.map(([k, v]) => `<div class="imp-row"><span>${esc(k)}</span><i style="width:${(v / tot) * 100}%"></i><b>${Math.round((v / tot) * 100)}%</b></div>`).join("")}` : "";
    };
    draw();
  },
});
export { fmt };
