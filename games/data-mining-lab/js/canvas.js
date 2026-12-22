// canvas.js — キャンバス・接続線・ズーム
// WF-02 配置と移動 / WF-03 ベジェ曲線の接続 / WF-04 型チェック / WF-06 光の粒 / WF-07 ズーム・パン・選択・削除 / WF-08 状態表示
import { engine } from "./engine.js";
import { bus } from "./store.js";
import { PORT_TYPES, CATEGORIES, canConnect } from "./registry.js";
import { h, esc, toast } from "./util.js";
import { openMenu } from "./charts/table.js";

const NODE_W = 96, R_L = 18, R_R = 78, R_CY = 30, PORT_GAP = 20;

export function createCanvas(root, { onOpen, onFiles }) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = "links";
  const temp = document.createElementNS(svg.namespaceURI, "path");
  temp.setAttribute("class", "link temp");
  const world = h("div", { id: "world" });
  world.append(svg);
  // 入口：自分のデータ（貼り付け／CSV）を先頭に、はじめて／すぐ体験
  const route = (act, icon, title, sub) => h("button", { type: "button", class: `ce-route r-${act}`, "data-act": act },
    h("span", { class: "cr-icon", "aria-hidden": "true" }, icon), h("b", {}, title), h("small", {}, sub));
  const empty = h("div", { class: "canvas-empty", role: "region", "aria-label": "始め方を選ぶ" },
    h("div", { class: "ce-art", "aria-hidden": "true" }, "🧪"),
    h("h2", { class: "ce-title" }, "どこから始める？"),
    h("p", { class: "ce-mobile" }, "📱 スマホでは「完成例をさわる」がおすすめ。組み立てはパソコンが快適です。"),
    h("div", { class: "ce-routes" },
      route("paste", "📋", "Excel から貼り付け", matchMedia("(pointer: coarse)").matches ? "表をコピーして貼り付け" : "表をコピーして Ctrl+V"),
      route("csv", "📄", "CSV ファイルで分析", "ファイルを選ぶ／ここへドロップ"),
      route("tour", "🧭", "ガイド付きで作る", "はじめての方・3分"),
      route("demo", "⚡", "完成例をさわる", "グラフと表の連動をすぐ体験")),
    h("p", { class: "ce-foot" }, "自分で組むときは、左のパレットからウィジェットを置き、右の●（出力）から左の●（入力）へ線を引きます。Excel の表は、この画面で Ctrl+V するだけでも読み込めます。🔒 データは外部に送信されません。"));
  root.append(world, empty, h("div", { class: "zoom-ctl" },
    h("button", { type: "button", "data-z": "in", title: "拡大", "aria-label": "拡大" }, "＋"),
    h("button", { type: "button", "data-z": "out", title: "縮小", "aria-label": "縮小" }, "－"),
    h("button", { type: "button", "data-z": "fit", title: "全体を表示", "aria-label": "全体を表示" }, "⤢")));
  svg.append(temp);

  const view = { x: 40, y: 30, k: 1 };
  const els = new Map(); // nodeId → element
  const paths = new Map(); // linkId → { path, hit }
  let selected = null; // { kind, id }

  const applyView = () => {
    world.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
    root.style.backgroundPosition = `${view.x}px ${view.y}px`;
    root.style.backgroundSize = `${24 * view.k}px ${24 * view.k}px`;
  };
  applyView();
  const toWorld = (cx, cy) => { const b = root.getBoundingClientRect(); return { x: (cx - b.left - view.x) / view.k, y: (cy - b.top - view.y) / view.k }; };

  function portPos(node, dir, name) {
    const ports = dir === "in" ? node.def.inputs : node.def.outputs;
    const i = ports.findIndex((p) => p.name === name), n = ports.length;
    return { x: node.x + (dir === "in" ? R_L : R_R), y: node.y + R_CY + (i - (n - 1) / 2) * PORT_GAP };
  }
  const curve = (a, b) => {
    const dx = Math.max(40, Math.abs(b.x - a.x) / 2);
    return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
  };

  /* ---------- ノード ---------- */
  function renderNode(node) {
    const cat = CATEGORIES.find((c) => c.id === node.def.category);
    const el = h("div", { class: "node", "data-id": node.id, "data-type": node.type, tabindex: "0", role: "button", style: { left: node.x + "px", top: node.y + "px", "--cat": cat?.color } },
      h("div", { class: "node-ring st-idle" }, h("span", { class: "node-icon", "aria-hidden": "true" }, node.def.icon)),
      h("div", { class: "node-name" }, node.def.name),
      h("div", { class: "node-msg" }));
    const add = (ports, dir) => ports.forEach((p, i) => {
      const t = PORT_TYPES[p.type];
      el.append(h("span", {
        class: `port ${dir} pt-${p.type}`, "data-port": p.name, "data-dir": dir, "data-ptype": p.type,
        style: { top: R_CY + (i - (ports.length - 1) / 2) * PORT_GAP + "px", "--pc": t.color },
        title: `${dir === "in" ? "入力" : "出力"}：${p.label || p.name}（${t.label}＝${t.ja}）${p.multi ? "・複数つなげる" : ""}`,
      }, h("i", { class: `shape shape-${t.shape}` }), h("em", {}, p.label || p.name)));
    });
    add(node.def.inputs, "in");
    add(node.def.outputs, "out");
    world.append(el);
    els.set(node.id, el);
    updateStatus(node);
    empty.hidden = true;
  }
  function updateStatus(node) {
    const el = els.get(node.id);
    if (!el) return;
    const ring = el.querySelector(".node-ring");
    ring.className = `node-ring st-${node.status}`;
    const msg = el.querySelector(".node-msg");
    const short = node.status === "error" ? "⚠ エラー" : node.status === "running" ? "計算中…" : node.status === "idle" && node.message ? "入力待ち" : node.state.badge || "";
    msg.textContent = short;
    msg.className = `node-msg m-${node.status}`;
    el.title = `${node.def.name}：${engine.STATUS_JA[node.status]}${node.message ? "\n" + node.message : ""}\nダブルクリック（Enter）で開く`;
    el.setAttribute("aria-label", `${node.def.name}（${engine.STATUS_JA[node.status]}）${node.message ? "。" + node.message : ""}`);
  }

  /* ---------- 接続線 ---------- */
  function renderLink(l) {
    const a = engine.get(l.from), b = engine.get(l.to);
    if (!a || !b) return;
    const type = a.def.outputs.find((p) => p.name === l.fromPort)?.type || "Data";
    const t = PORT_TYPES[type];
    const hit = document.createElementNS(svg.namespaceURI, "path");
    hit.setAttribute("class", "link-hit");
    hit.dataset.id = l.id;
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("class", "link");
    path.setAttribute("stroke", t.color);
    if (t.dash) path.setAttribute("stroke-dasharray", t.dash);
    svg.insertBefore(hit, temp);
    svg.insertBefore(path, temp);
    paths.set(l.id, { path, hit, l });
    updateLink(l);
  }
  function updateLink(l) {
    const p = paths.get(l.id);
    if (!p) return;
    const a = engine.get(l.from), b = engine.get(l.to);
    const d = curve(portPos(a, "out", l.fromPort), portPos(b, "in", l.toPort));
    p.path.setAttribute("d", d);
    p.hit.setAttribute("d", d);
  }
  const linksOf = (id) => engine.links.filter((l) => l.from === id || l.to === id);

  /* ---------- WF-06 光の粒 ---------- */
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function flow(node) {
    if (reduce.matches) return;
    for (const l of engine.links.filter((x) => x.from === node.id)) {
      const p = paths.get(l.id);
      if (!p) continue;
      const len = p.path.getTotalLength(), color = p.path.getAttribute("stroke");
      for (let k = 0; k < 3; k++) {
        const dot = document.createElementNS(svg.namespaceURI, "circle");
        dot.setAttribute("r", "4.5"); dot.setAttribute("class", "flow-dot"); dot.setAttribute("fill", color);
        svg.append(dot);
        const t0 = performance.now() + k * 140, dur = 720;
        const step = (t) => {
          const f = (t - t0) / dur;
          if (f < 0) { dot.setAttribute("opacity", "0"); return requestAnimationFrame(step); }
          if (f >= 1 || !p.path.isConnected) return dot.remove();
          const pt = p.path.getPointAtLength(len * f);
          dot.setAttribute("cx", pt.x); dot.setAttribute("cy", pt.y); dot.setAttribute("opacity", String(Math.sin(f * Math.PI)));
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    }
  }

  /* ---------- 選択 ---------- */
  function select(sel) {
    selected = sel;
    for (const [id, el] of els) el.classList.toggle("selected", sel?.kind === "node" && sel.id === id);
    for (const [id, p] of paths) p.path.classList.toggle("selected", sel?.kind === "link" && sel.id === id);
  }
  function deleteSelected() {
    if (!selected) return false;
    if (selected.kind === "node") engine.removeNode(selected.id);
    else engine.removeLink(selected.id);
    selected = null;
    return true;
  }

  /* ---------- ポインタ操作 ---------- */
  let drag = null;
  root.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const port = e.target.closest(".port"), nodeEl = e.target.closest(".node"), hit = e.target.closest(".link-hit");
    if (port && nodeEl) {
      // WF-03 ポートから線を引く
      e.preventDefault();
      const node = engine.get(nodeEl.dataset.id);
      drag = { kind: "link", node, dir: port.dataset.dir, port: port.dataset.port, type: port.dataset.ptype };
      markPorts(drag);
      return;
    }
    if (nodeEl) {
      const node = engine.get(nodeEl.dataset.id);
      select({ kind: "node", id: node.id });
      const w = toWorld(e.clientX, e.clientY);
      drag = { kind: "node", node, dx: w.x - node.x, dy: w.y - node.y, moved: false };
      return;
    }
    if (hit) { select({ kind: "link", id: hit.dataset.id }); return; }
    if (e.target.closest(".zoom-ctl, .canvas-empty button")) return;
    select(null);
    drag = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
    root.classList.add("panning");
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (drag.kind === "pan") {
      view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy;
      applyView();
    } else if (drag.kind === "node") {
      const w = toWorld(e.clientX, e.clientY);
      const x = Math.round(w.x - drag.dx), y = Math.round(w.y - drag.dy);
      if (Math.abs(x - drag.node.x) + Math.abs(y - drag.node.y) > 1) drag.moved = true;
      engine.moveNode(drag.node.id, x, y);
    } else if (drag.kind === "link") {
      const w = toWorld(e.clientX, e.clientY);
      const p = portPos(drag.node, drag.dir, drag.port);
      temp.setAttribute("d", drag.dir === "out" ? curve(p, w) : curve(w, p));
      temp.setAttribute("stroke", PORT_TYPES[drag.type].color);
    }
  });
  window.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    root.classList.remove("panning");
    if (d.kind === "node" && d.moved) engine.commit();
    if (d.kind !== "link") return;
    temp.setAttribute("d", "");
    markPorts(null);
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const port = target?.closest(".port"), nodeEl = target?.closest(".node");
    if (!nodeEl || nodeEl.dataset.id === d.node.id) return;
    const other = engine.get(nodeEl.dataset.id);
    let res;
    if (port) {
      if (port.dataset.dir === d.dir) { toast(`${d.dir === "out" ? "出力" : "入力"}どうしはつなげません。出力（右の●）から入力（左の●）へつなぎます。`, { type: "warn", ms: 3800 }); return; }
      res = d.dir === "out" ? engine.addLink(d.node.id, d.port, other.id, port.dataset.port) : engine.addLink(other.id, port.dataset.port, d.node.id, d.port);
    } else {
      // ノード本体に落としたら、つなげるポートを自動で選ぶ
      const cands = d.dir === "out" ? other.def.inputs : other.def.outputs;
      let firstErr = null;
      const ordered = [...cands].sort((a, b) => occupied(other, a) - occupied(other, b));
      for (const p of ordered) {
        const c = d.dir === "out" ? engine.checkLink(d.node.id, d.port, other.id, p.name) : engine.checkLink(other.id, p.name, d.node.id, d.port);
        if (c.ok) { res = d.dir === "out" ? engine.addLink(d.node.id, d.port, other.id, p.name) : engine.addLink(other.id, p.name, d.node.id, d.port); break; }
        firstErr ||= c;
      }
      res ||= firstErr || { ok: false, reason: `「${other.def.name}」にはつなげるポートがありません。` };
    }
    reportLink(res);
  });
  const occupied = (node, p) => (engine.links.some((l) => l.to === node.id && l.toPort === p.name) ? 1 : 0);
  function reportLink(res) {
    if (!res.ok) toast("⛔ " + res.reason, { type: "error", ms: 5200 });
    else if (res.replaced) toast("入力は1本だけなので、前の接続を置き換えました。", { ms: 2600 });
  }
  function markPorts(d) {
    for (const el of world.querySelectorAll(".port")) {
      el.classList.remove("ok", "ng");
      if (!d || el.closest(".node").dataset.id === d.node.id || el.dataset.dir === d.dir) continue;
      const ok = d.dir === "out" ? canConnect(d.type, el.dataset.ptype).ok : canConnect(el.dataset.ptype, d.type).ok;
      el.classList.add(ok ? "ok" : "ng");
    }
    root.classList.toggle("linking", !!d);
  }

  root.addEventListener("dblclick", (e) => {
    const nodeEl = e.target.closest(".node");
    if (nodeEl && !e.target.closest(".port")) onOpen(engine.get(nodeEl.dataset.id));
  });
  // WF-07 ズーム（ホイール）
  root.addEventListener("wheel", (e) => {
    e.preventDefault();
    const b = root.getBoundingClientRect();
    zoomAt(e.clientX - b.left, e.clientY - b.top, e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }, { passive: false });
  function zoomAt(px, py, f) {
    const k = Math.max(0.3, Math.min(2.5, view.k * f));
    view.x = px - ((px - view.x) * k) / view.k;
    view.y = py - ((py - view.y) * k) / view.k;
    view.k = k;
    applyView();
  }
  function fit() {
    const ns = [...engine.nodes.values()];
    if (!ns.length) { view.x = 40; view.y = 30; view.k = 1; return applyView(); }
    const x0 = Math.min(...ns.map((n) => n.x)) - 50, x1 = Math.max(...ns.map((n) => n.x)) + NODE_W + 50;
    const y0 = Math.min(...ns.map((n) => n.y)) - 40, y1 = Math.max(...ns.map((n) => n.y)) + 110;
    const W = root.clientWidth, H = root.clientHeight;
    view.k = Math.max(0.3, Math.min(1.2, Math.min(W / (x1 - x0), H / (y1 - y0))));
    view.x = (W - (x1 - x0) * view.k) / 2 - x0 * view.k;
    view.y = (H - (y1 - y0) * view.k) / 2 - y0 * view.k;
    applyView();
  }
  /** パネルを画面の下側に並べるとき、ノードが隠れないよう全体を上へ寄せる */
  function reveal(bottomY) {
    const top = root.getBoundingClientRect().top, room = bottomY - top, ns = [...engine.nodes.values()];
    if (!ns.length || room < 160) return;
    const y0 = Math.min(...ns.map((n) => n.y)) - 20, y1 = Math.max(...ns.map((n) => n.y)) + 110;
    const k = Math.max(0.5, Math.min(view.k, room / (y1 - y0))), cx = root.clientWidth / 2;
    view.x = cx - ((cx - view.x) * k) / view.k;
    view.k = k;
    view.y = Math.max(0, (room - (y1 - y0) * k) / 2) - y0 * k;
    applyView();
  }
  root.querySelector(".zoom-ctl").addEventListener("click", (e) => {
    const z = e.target.closest("button")?.dataset.z;
    if (z === "fit") return fit();
    if (z) zoomAt(root.clientWidth / 2, root.clientHeight / 2, z === "in" ? 1.2 : 1 / 1.2);
  });

  // パレットからのドロップ
  // パレットからのドロップ／CSV・JSON ファイルのドロップ（Orange と同じく、ファイルを落とせば読み込む）
  root.addEventListener("dragover", (e) => {
    const t = e.dataTransfer.types;
    if (t.includes("application/x-widget") || t.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; root.classList.toggle("file-over", t.includes("Files")); }
  });
  root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("file-over"); });
  root.addEventListener("drop", (e) => {
    root.classList.remove("file-over");
    const w = toWorld(e.clientX, e.clientY);
    if (e.dataTransfer.files?.length) { e.preventDefault(); onFiles?.(e.dataTransfer.files, { x: Math.round(w.x - NODE_W / 2), y: Math.round(w.y - R_CY) }); return; }
    const type = e.dataTransfer.getData("application/x-widget");
    if (!type) return;
    e.preventDefault();
    const n = engine.addNode(type, Math.round(w.x - NODE_W / 2), Math.round(w.y - R_CY));
    select({ kind: "node", id: n.id });
  });

  /* ---------- キーボード（主要操作をキーボードでも） ---------- */
  root.addEventListener("keydown", (e) => {
    const nodeEl = e.target.closest?.(".node");
    if (nodeEl && document.activeElement === nodeEl) {
      const node = engine.get(nodeEl.dataset.id);
      select({ kind: "node", id: node.id });
      if (e.key === "Enter") { e.preventDefault(); onOpen(node); return; }
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10") || e.key === "m") { e.preventDefault(); nodeMenu(node, nodeEl); return; }
      const mv = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
      if (mv) { e.preventDefault(); engine.moveNode(node.id, node.x + mv[0], node.y + mv[1]); engine.commitSoon(); return; }
    }
    if ((e.key === "Delete" || e.key === "Backspace") && selected) { e.preventDefault(); deleteSelected(); }
  });
  root.addEventListener("contextmenu", (e) => {
    const nodeEl = e.target.closest(".node");
    if (!nodeEl) return;
    e.preventDefault();
    nodeMenu(engine.get(nodeEl.dataset.id), nodeEl);
  });

  /** ノードのメニュー（キーボードでも接続できるように） */
  function nodeMenu(node, anchor) {
    const items = [{ label: "開く", run: () => onOpen(node) }];
    const conns = [];
    for (const other of engine.nodes.values()) {
      if (other === node) continue;
      for (const op of node.def.outputs) for (const ip of other.def.inputs) {
        if (engine.checkLink(node.id, op.name, other.id, ip.name).ok) conns.push({ label: `→ ${other.def.name}（${ip.label || ip.name}）へつなぐ`, run: () => reportLink(engine.addLink(node.id, op.name, other.id, ip.name)) });
      }
      for (const ip of node.def.inputs) for (const op of other.def.outputs) {
        if (engine.checkLink(other.id, op.name, node.id, ip.name).ok) conns.push({ label: `← ${other.def.name}（${op.label || op.name}）からつなぐ`, run: () => reportLink(engine.addLink(other.id, op.name, node.id, ip.name)) });
      }
    }
    if (conns.length) items.push("-", ...conns.slice(0, 14));
    const ins = engine.links.filter((l) => l.to === node.id || l.from === node.id);
    if (ins.length) {
      items.push("-");
      for (const l of ins) {
        const a = engine.get(l.from), b = engine.get(l.to);
        items.push({ label: `✂ ${a.def.name} → ${b.def.name} の線を外す`, run: () => engine.removeLink(l.id) });
      }
    }
    items.push("-", { label: "複製", run: () => engine.addNode(node.type, node.x + 30, node.y + 30, node.params) }, { label: "削除", run: () => engine.removeNode(node.id) });
    openMenu(anchor, items);
  }

  /* ---------- エンジンのイベント ---------- */
  bus.on("node:add", renderNode);
  bus.on("node:remove", (n) => { els.get(n.id)?.remove(); els.delete(n.id); if (selected?.id === n.id) selected = null; empty.hidden = engine.nodes.size > 0; });
  bus.on("node:move", (n) => {
    const el = els.get(n.id);
    if (el) { el.style.left = n.x + "px"; el.style.top = n.y + "px"; }
    linksOf(n.id).forEach(updateLink);
  });
  bus.on("node:status", updateStatus);
  bus.on("link:add", renderLink);
  bus.on("link:remove", (l) => { const p = paths.get(l.id); p?.path.remove(); p?.hit.remove(); paths.delete(l.id); });
  bus.on("flow", flow);

  /** 新しいノードを置く場所（重ならないように） */
  function freeSpot(near) {
    let x, y;
    if (near) { x = near.x + 150; y = near.y; }
    else { const b = root.getBoundingClientRect(); const c = toWorld(b.left + b.width * 0.4, b.top + b.height * 0.4); x = Math.round(c.x); y = Math.round(c.y); }
    for (let i = 0; i < 40; i++) {
      if (![...engine.nodes.values()].some((n) => Math.abs(n.x - x) < 110 && Math.abs(n.y - y) < 100)) break;
      y += 110;
      if (i % 4 === 3) { x += 150; y -= 440; }
    }
    return { x, y };
  }

  return {
    fit, reveal, select, deleteSelected, freeSpot,
    get selected() { return selected; },
    nodeEl: (id) => els.get(id),
    emptyEl: empty,
  };
}
