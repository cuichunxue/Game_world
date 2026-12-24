/* KNOWLEDGE WORLD：資料を選ぶ → 中身を見る → 開く */
(() => {
  "use strict";
  const { $, esc, icon, href, store, Stats } = GW;
  // 以前のゲーム広場のリンク（#submit など）は、いまの場所へ送る
  const moved = { "#submit": "submit/", "#games": "games/", "#ranking": "games/", "#creators": "games/#creators" }[location.hash];
  if (moved) return location.replace(moved);

  const DOCS = GW.of("knowledge"), GAMES = GW.of("game");
  const keys = (g) => [g.title, ...(g.tags || []), ...g.genres.map((k) => GENRES[k]?.label || "")], text = (g) => `${g.catch} ${g.desc}`;
  const narrow = matchMedia("(max-width: 860px)");
  const stage = $("#stage"), bench = $(".bench");
  let list = DOCS, cur = null;

  function drawList() {
    bench.append(stage); // 一覧を書き直す前に、中に入れた内容を外へ出しておく
    $("#tasks").innerHTML = list.map((g) => `<li><button type="button" class="task" data-task="${esc(g.id)}" aria-pressed="${g === cur}"><b>${esc(g.title)}</b><span>${esc(g.catch)}</span>${icon("next")}</button></li>`).join("");
    place();
  }
  /** 狭い画面では、選んだ資料のすぐ下に内容を開く */
  function place() {
    const li = $(`[aria-pressed="true"]`, $("#tasks"))?.parentElement;
    (narrow.matches && li ? li : bench).append(stage);
  }
  function drawStage() {
    stage.hidden = !cur;
    if (!cur) return;
    const g = cur;
    stage.innerHTML = `
      ${g.shot ? `<figure><img src="${esc(href(g.shot))}" alt="「${esc(g.title)}」の画面" width="1000" height="624"></figure>` : ""}
      <div class="stage-in"><h2 class="sr">${esc(g.title)}</h2>
      <p>${esc(g.desc)}</p>${GW.specs(g)}
      <div class="row">${GW.startBtn(g)}${GW.favBtn(g, "icon-btn")}<a class="btn" href="#knowledge=${encodeURIComponent(g.id)}">くわしく・感想</a></div></div>`;
  }
  function pick(g, focus) { cur = g; drawList(); drawStage(); if (focus) $(`[data-task="${focus}"]`)?.focus(); }

  function find(q) {
    const r = GW.search(DOCS, q, keys, text), games = q.trim() ? GW.search(GAMES, q) : { list: [], fuzzy: true };
    list = r.list;
    const none = !list.length;
    $("#none").hidden = !(none || (!games.fuzzy && games.list.length));
    $("#none").innerHTML = (none ? `<p><b>「${esc(q)}」に合う資料は、まだありません。</b></p><div class="row"><a class="btn main" href="${esc(GW.requestURL("knowledge", q))}" target="_blank" rel="noopener">${icon("out")}「${esc(q)}」をリクエスト</a><button class="btn" type="button" data-clear>ぜんぶ見る</button></div>` : "")
      + (!games.fuzzy && games.list.length ? `<p>ゲームのほうに <a href="games/?q=${encodeURIComponent(q)}">${games.list.length}件</a> あります。</p>` : "");
    $("#found").textContent = q.trim() ? (none ? "見つかりませんでした" : `${list.length}件${r.fuzzy ? "（近いもの）" : ""}`) : "";
    bench.hidden = none;
    pick(list.includes(cur) ? cur : narrow.matches && !q ? null : list[0] || null);
    history.replaceState(history.state, "", (q.trim() ? `?q=${encodeURIComponent(q)}` : location.pathname) + location.hash);
  }

  /* 読んだあとに戻ってきた人へ：感想と「続きから」 */
  function welcome() {
    const r = GW.recent.list().find((x) => GW.byId(x.id)?.kind === "knowledge"), el = $("#back");
    if (!r || Date.now() - r.t > 6048e5) return;
    const g = GW.byId(r.id), said = Stats.did("r-good", g.id) || Stats.did("r-again", g.id) || store.get("gw:skipfb", "") === g.id;
    el.hidden = false;
    el.innerHTML = `<p><b>${esc(g.title)}</b>${said ? "をもう一度開けます" : "、役に立ちましたか？"}</p>${said || !Stats.enabled ? "" : `<div class="votes"><button class="vote" type="button" data-vote="r-good" data-id="${esc(g.id)}"><span>役に立った</span><b></b></button><button class="vote" type="button" data-more>気になるところがある</button></div>`}<a class="btn" href="${esc(href(g.url))}" data-use="${esc(g.id)}">${icon("next")}もう一度開く</a>`;
    GW.paintVotes(el);
    $("[data-more]", el)?.addEventListener("click", () => { store.set("gw:skipfb", g.id); GW.openDetail(g.id); requestAnimationFrame(() => $(".fb", document.querySelector("dialog[open]")).scrollIntoView({ block: "start" })); });
  }

  $("#tasks").addEventListener("click", (e) => { const b = e.target.closest("[data-task]"); if (!b) return; const g = GW.byId(b.dataset.task); pick(narrow.matches && g === cur ? null : g, g.id); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { $("#q").value = ""; find(""); $("#q").focus(); } });
  $("#q").addEventListener("input", (e) => find(e.target.value));
  $("#q").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && list[0]) { pick(list[0]); $("#stage a.main")?.focus(); } });
  $("#want").addEventListener("submit", (e) => { e.preventDefault(); window.open(GW.requestURL("knowledge", $("#wantIn").value.trim()), "_blank", "noopener"); });
  narrow.addEventListener("change", () => { drawList(); drawStage(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) welcome(); });

  $("#q").value = new URLSearchParams(location.search).get("q") || "";
  find($("#q").value);
  welcome();
  GW.mountWishes($("#wishes"), "knowledge");
  GW.route();
})();
