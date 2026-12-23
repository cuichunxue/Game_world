/* TOOL WORLD：やりたいことを選ぶ → どうなるかを見る → 表を貼って始める */
(() => {
  "use strict";
  const { $, esc, icon, href, store, Stats } = GW;
  // 以前のゲーム広場のリンク（#submit など）は、いまの場所へ送る
  const moved = { "#submit": "submit/", "#games": "games/", "#ranking": "games/", "#creators": "games/#creators" }[location.hash];
  if (moved) return location.replace(moved);

  const TOOLS = GW.of("tool"), GAMES = GW.of("game");
  const TASKS = TOOLS.flatMap((g) => (g.tasks?.length ? g.tasks : [{ title: g.catch, out: g.desc }]).map((t, i) => ({ ...t, tool: g, key: `${g.id}:${i}` }))).sort((a, b) => !!a.last - !!b.last);
  const taskKeys = (t) => [t.title, ...(t.tags || []), t.tool.title], taskText = (t) => [t.out, t.tool.catch, t.tool.desc, ...(t.tool.tags || [])].join(" ");
  const narrow = matchMedia("(max-width: 860px)");
  const stage = $("#stage"), bench = $(".bench");
  let list = TASKS, cur = null, pasted = "";

  const urlOf = (t, how = "") => href(t.tool.url) + (t.start ? `#start=${t.start}${how}` : "");
  const shape = (text) => { const l = text.trim().split(/\r?\n/); return { rows: l.length - 1, cols: Math.max(...l.slice(0, 10).map((x) => x.split(/\t|,/).length)) }; };

  function drawTasks() {
    bench.append(stage); // 一覧を書き直す前に、中に入れた内容を外へ出しておく
    $("#tasks").innerHTML = list.map((t) => `<li><button type="button" class="task" data-task="${esc(t.key)}" aria-pressed="${t === cur}"><b>${esc(t.title)}</b><span>${esc(t.out)}</span>${icon("next")}</button></li>`).join("");
    place();
  }
  /** 狭い画面では、選んだことのすぐ下に内容を開く */
  function place() {
    const li = $(`[aria-pressed="true"]`, $("#tasks"))?.parentElement;
    (narrow.matches && li ? li : bench).append(stage);
  }
  function drawStage() {
    const st = stage;
    st.hidden = !cur;
    if (!cur) return;
    const g = cur.tool, canPaste = g.paste && cur.shot, small = !(g.devices || []).includes("mobile") && narrow.matches;
    st.innerHTML = `
      ${cur.shot ? `<figure><img src="${esc(cur.shot)}" alt="「${esc(cur.title)}」${cur.page ? "のページ" : "の結果の画面"}" width="1000" height="624"><figcaption>${cur.page ? "ページの一部" : "実際の結果（データは見本で、架空のものです）"}</figcaption></figure>` : ""}
      <div class="stage-in"><h2 class="${cur.shot ? "sr" : ""}">${esc(cur.title)}</h2>
      ${small ? `<p class="heads">この道具はパソコン向けです。<button class="btn" type="button" data-share="${esc(g.id)}">${icon("share")}パソコンにリンクを送る</button></p>` : ""}
      ${canPaste ? `<label class="paste"><span>Excel の表を、見出しごとコピーして貼り付け</span><textarea id="paste" rows="3" spellcheck="false" placeholder="ここに Ctrl+V（Mac は ⌘+V）"></textarea></label><p class="got" id="got" role="status"></p>` : cur.shot && !cur.open ? "" : `<p>${esc(cur.shot ? "" : cur.out)}${esc(cur.open || "")}</p>`}
      <div class="row">${canPaste
        ? `<button class="btn main" type="button" id="go">${icon("next")}この表で始める</button><a class="btn" href="${esc(urlOf(cur, "&try"))}" data-use="${esc(g.id)}">見本の表で試す</a>`
        : `<a class="btn main" href="${esc(urlOf(cur))}" data-use="${esc(g.id)}">${icon("next")}${cur.page ? "開く" : "始める"}</a>`}</div>
      <p class="small">使う道具：<a href="#tool=${encodeURIComponent(g.id)}">${esc(g.title)}</a>${canPaste ? "。貼った表はこのブラウザの中だけで計算し、どこにも送りません。" : ""}</p></div>`;
    const ta = $("#paste");
    if (!ta) return;
    ta.value = pasted;
    const check = () => {
      pasted = ta.value;
      const s = pasted.trim() ? shape(pasted) : null, ok = s && s.rows >= 1 && s.cols >= 2;
      $("#got").textContent = !s ? "" : ok ? `${s.rows.toLocaleString()}行 × ${s.cols}列を受け取りました` : "表として読めませんでした。見出しを含めて、2行・2列以上をコピーしてください。";
      $("#got").classList.toggle("ng", !!s && !ok);
      $("#go").classList.toggle("ready", !!ok);
      return ok;
    };
    ta.addEventListener("input", check);
    $("#go").addEventListener("click", () => {
      if (!pasted.trim()) { $("#got").textContent = "先に、上の枠へ表を貼り付けてください。手元になければ「見本の表で試す」をどうぞ。"; $("#got").classList.add("ng"); return ta.focus(); }
      if (!check()) return ta.focus();
      try { sessionStorage.setItem("gw:handoff", pasted); } catch { GW.toast("表が大きいので、開いた先の枠にもう一度貼り付けてください"); }
      GW.recent.add(g.id); Stats.hit(g.id);
      location.href = urlOf(cur);
    });
    check();
  }
  function pick(t, focus) { cur = t; drawTasks(); drawStage(); if (focus) $(`[data-task="${focus}"]`)?.focus(); }

  function find(q) {
    const r = GW.search(TASKS, q, taskKeys, taskText), games = q.trim() ? GW.search(GAMES, q) : { list: [], fuzzy: true };
    list = r.list;
    const none = !list.length;
    $("#none").hidden = !(none || (!games.fuzzy && games.list.length));
    $("#none").innerHTML = (none ? `<p><b>「${esc(q)}」に合う道具は、まだありません。</b></p><div class="row"><a class="btn main" href="${esc(GW.requestURL("tool", q))}" target="_blank" rel="noopener">${icon("out")}「${esc(q)}」をリクエスト</a><button class="btn" type="button" data-clear>ぜんぶ見る</button></div>` : "")
      + (!games.fuzzy && games.list.length ? `<p>ゲームのほうに <a href="games/?q=${encodeURIComponent(q)}">${games.list.length}件</a> あります。</p>` : "");
    $("#found").textContent = q.trim() ? (none ? "見つかりませんでした" : `${list.length}件${r.fuzzy ? "（近いもの）" : ""}`) : "";
    $(".bench").hidden = none;
    pick(list.includes(cur) ? cur : narrow.matches && !q ? null : list[0] || null);
    history.replaceState(history.state, "", (q.trim() ? `?q=${encodeURIComponent(q)}` : location.pathname) + location.hash);
  }

  $("#tools").innerHTML = TOOLS.map((g) => { const u = g.updates?.[0]; return `<article class="tool">
      <div><h3><a href="#tool=${encodeURIComponent(g.id)}">${esc(g.title)}</a></h3><p>${esc(g.catch)}</p>${GW.specs(g)}${u ? `<p class="small">${GW.fmtDate(u.date)}　${esc(u.text)}</p>` : ""}</div>
      <div class="row">${GW.startBtn(g)}${GW.favBtn(g, "icon-btn")}<a class="btn" href="#tool=${encodeURIComponent(g.id)}">くわしく・感想</a></div></article>`; }).join("")
    + `<a class="tool new" href="submit/?kind=tool">${icon("plus")}<span><b>あなたの道具も、ここに</b>URL か HTML ファイルで登録できます</span></a>`;

  /* 使ったあとに戻ってきた人へ：感想と「続きから」 */
  function welcome() {
    const r = GW.recent.list().find((x) => GW.byId(x.id).kind === "tool"), el = $("#back");
    if (!r || Date.now() - r.t > 6048e5) return;
    const g = GW.byId(r.id), said = Stats.did("r-good", g.id) || Stats.did("r-again", g.id) || store.get("gw:skipfb", "") === g.id;
    el.hidden = false;
    el.innerHTML = `<p><b>${esc(g.title)}</b>${said ? "の続きから始められます" : "、役に立ちましたか？"}</p>${said || !Stats.enabled ? "" : `<div class="votes">${`<button class="vote" type="button" data-vote="r-good" data-id="${esc(g.id)}"><span>役に立った</span><b></b></button>`}<button class="vote" type="button" data-more>気になるところがある</button></div>`}<a class="btn" href="${esc(href(g.url))}" data-use="${esc(g.id)}">${icon("next")}続きから</a>`;
    GW.paintVotes(el);
    $("[data-more]", el)?.addEventListener("click", () => { store.set("gw:skipfb", g.id); GW.openDetail(g.id); requestAnimationFrame(() => $(".fb", document.querySelector("dialog[open]")).scrollIntoView({ block: "start" })); });
  }

  $("#tasks").addEventListener("click", (e) => { const b = e.target.closest("[data-task]"); if (!b) return; const t = TASKS.find((x) => x.key === b.dataset.task); pick(narrow.matches && t === cur ? null : t, b.dataset.task); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { $("#q").value = ""; find(""); $("#q").focus(); } });
  $("#q").addEventListener("input", (e) => find(e.target.value));
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && list[0]) { pick(list[0]); ($("#paste") || $("#stage a.main"))?.focus(); } });
  $("#want").addEventListener("submit", (e) => { e.preventDefault(); window.open(GW.requestURL("tool", $("#wantIn").value.trim()), "_blank", "noopener"); });
  // どこで Ctrl+V しても、表なら貼り付け欄に入れる
  document.addEventListener("paste", (e) => {
    if (e.target.closest?.("input,textarea") || document.querySelector("dialog[open]")) return;
    const t = e.clipboardData?.getData("text/plain") || "";
    if (!/\t/.test(t)) return;
    e.preventDefault(); pasted = t;
    if (!cur?.shot) cur = TASKS.find((x) => x.tool.paste && x.shot);
    pick(cur); $("#paste").scrollIntoView({ block: "center" }); $("#go").focus();
  });
  narrow.addEventListener("change", () => { drawTasks(); drawStage(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) welcome(); });

  $("#q").value = new URLSearchParams(location.search).get("q") || "";
  find($("#q").value);
  welcome();
  GW.mountWishes($("#wishes"), "tool");
  GW.route();
})();
