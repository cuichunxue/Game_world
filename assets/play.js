/* GAME WORLD：気分を選ぶ → いま遊ぶ 1 本が決まる。下に全作品と検索 */
(() => {
  "use strict";
  const { $, esc, icon, GENRES, Stats, motion } = GW;
  const GAMES = GW.of("game"), TOOLS = GW.of("tool");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- 気分で決める ---------- */
  const MOODS = [["comedy", "笑いたい"], ["timing", "ドキドキしたい"], ["action", "動きまわりたい"], ["party", "みんなで遊びたい"], ["puzzle", "考えたい"], ["any", "おまかせ"]]
    .map(([k, label]) => ({ k, label, hits: k === "any" ? GAMES : GAMES.filter((g) => g.genres.includes(k)) })).filter((m) => m.hits.length);
  let mood = null, pickId = null;
  function choose(m, first) {
    const seen = GW.recent.list().map((r) => r.id);
    // 同じ気分をもう一度押したら別の 1 本。まだ遊んでいないものを先に
    let pool = m.hits.filter((g) => g.id !== pickId);
    if (!pool.length) pool = m.hits;
    const fresh = pool.filter((g) => !seen.includes(g.id));
    if (fresh.length) pool = fresh;
    const g = first ? pool.find((x) => x.clip) || pool[0] : pool[Math.floor(Math.random() * pool.length)];
    const same = m === mood && g.id === pickId;
    mood = first ? null : m; pickId = g.id;
    $("#moods").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mood === mood?.k));
    if (same) return GW.toast(`「${m.label}」は、いまはこの1本だけです`);
    $("#answer").innerHTML = `<p class="why">${first ? "まずは、これ" : m.k === "any" ? "きょうの1本は、これ" : `「${esc(m.label)}」なら、これ`}</p>
      <h2>${esc(g.title)}</h2><p class="lead">${esc(g.catch)}</p>
      <div class="row">${GW.startBtn(g, "いますぐ遊ぶ")}<a class="btn" href="#game=${encodeURIComponent(g.id)}">くわしく</a></div>${GW.specs(g)}`;
    const pic = $("#heroPic"), next = document.createElement("div");
    next.className = "hp"; next.innerHTML = GW.coverHTML(g, { eager: true });
    const olds = [...pic.children];
    pic.append(next);
    if (olds.length && !reduce.matches) next.classList.add("in");
    olds.forEach((o) => { if (reduce.matches || o.classList.contains("out")) return o.remove(); o.classList.add("out"); setTimeout(() => o.remove(), 450); });
    GW.clip($(".cover", next), true);
  }
  $("#moods").innerHTML = MOODS.map((m) => `<button type="button" class="mood" data-mood="${m.k}" aria-pressed="false">${m.k === "any" ? icon("shuffle") : ""}${m.label}</button>`).join("");
  $("#moods").addEventListener("click", (e) => { const b = e.target.closest("[data-mood]"); if (b) choose(MOODS.find((m) => m.k === b.dataset.mood)); });

  /* ---------- 一覧 ---------- */
  const P = new URLSearchParams(location.search), state = { q: P.get("q") || "", f: P.get("f") || "all", sort: P.get("sort") || "new" };
  const FILTERS = () => [["all", "すべて", GAMES], ["fav", "お気に入り", GAMES.filter((g) => GW.favs.has(g.id))], ["recent", "最近遊んだ", GAMES.filter((g) => GW.recent.list().some((r) => r.id === g.id))],
    ["phone", "スマホで遊べる", GAMES.filter((g) => (g.devices || []).includes("mobile"))], ["quick", "1分で終わる", GAMES.filter((g) => g.minutes <= 1)],
    ...Object.entries(GENRES).filter(([, v]) => v.kind !== "tool").map(([k, v]) => [k, v.label, GAMES.filter((g) => g.genres.includes(k))])].filter(([k, , l]) => k === "all" || k === state.f || (l.length && (["fav", "recent"].includes(k) || l.length < GAMES.length)));
  const SORT = { new: (a, b) => b.added.localeCompare(a.added), hot: (a, b) => (Stats.plays(b.id) || 0) - (Stats.plays(a.id) || 0), short: (a, b) => a.minutes - b.minutes, name: (a, b) => a.title.localeCompare(b.title, "ja") };
  const card = (g) => `<article class="poster"><a class="p-link" href="#game=${encodeURIComponent(g.id)}">${GW.coverHTML(g)}${GW.isNew(g) ? `<span class="new">新着</span>` : ""}<h3>${esc(g.title)}</h3><p>${esc(g.catch)}</p></a>
    <div class="row"><button class="btn main" type="button" data-play="${esc(g.id)}" aria-label="${esc(g.title)} を遊ぶ">${icon("play")}遊ぶ</button>${GW.favBtn(g, "icon-btn")}<span class="small">約${g.minutes || "?"}分</span></div></article>`;
  let seenIO;
  function draw() {
    const fs = FILTERS(), pool = (fs.find(([k]) => k === state.f) || fs[0])[2];
    let { list, fuzzy } = GW.search(pool, state.q);
    if (!state.q.trim()) list = state.f === "recent" ? GW.recent.list().map((r) => pool.find((g) => g.id === r.id)).filter(Boolean) : [...list].sort(SORT[state.sort] || SORT.new);
    const plain = !state.q.trim() && state.f === "all", tools = state.q.trim() ? GW.search(TOOLS, state.q) : { list: [], fuzzy: true };
    $("#chips").innerHTML = fs.map(([k, l, x]) => `<button type="button" class="chip" data-f="${k}" aria-pressed="${k === state.f}">${esc(l)}<b>${x.length}</b></button>`).join("");
    $("#found").textContent = plain ? "" : list.length ? `${list.length}件${fuzzy && state.q.trim() ? "（ぴったりのものがないので、近いもの）" : ""}` : "";
    $("#grid").innerHTML = list.map(card).join("") + (plain ? `<a class="poster new-one" href="../submit/">${icon("plus")}<h3>つぎは、あなたのゲーム</h3><p>作ったものを無料で並べられます</p></a>` : "");
    const none = !list.length, cross = !tools.fuzzy && tools.list.length;
    $("#none").hidden = !(none || cross);
    $("#none").innerHTML = (none ? (state.f === "fav" && !state.q ? "<p><b>お気に入りは、まだありません。</b>ハートを押すと、ここに集まります。</p>" : `<p><b>${state.q ? `「${esc(state.q)}」のゲームは、まだありません。` : "あてはまるゲームは、まだありません。"}</b></p>`) + `<div class="row">${state.q ? `<a class="btn main" href="${esc(GW.requestURL("game", state.q))}" target="_blank" rel="noopener">${icon("out")}「${esc(state.q)}」をリクエスト</a>` : ""}<button class="btn" type="button" data-clear>ぜんぶ見る</button></div>` : "")
      + (cross ? `<p>ツールのほうに <a href="../?q=${encodeURIComponent(state.q)}">${tools.list.length}件</a> あります。</p>` : "");
    const u = new URLSearchParams(Object.entries({ q: state.q.trim(), f: state.f === "all" ? "" : state.f, sort: state.sort === "new" ? "" : state.sort }).filter(([, v]) => v));
    history.replaceState(history.state, "", (String(u) ? "?" + u : location.pathname) + location.hash);
    watch();
  }
  /* 表紙の動き：マウスを乗せた 1 本だけ。タッチ画面では、いちばんよく見えている 1 本だけ */
  function watch() {
    seenIO?.disconnect();
    if (matchMedia("(hover: hover)").matches) return;
    const vis = new Map();
    seenIO = new IntersectionObserver((es) => {
      es.forEach((e) => vis.set(e.target, e.intersectionRatio));
      const top = [...vis].sort((a, b) => b[1] - a[1])[0];
      vis.forEach((r, el) => GW.clip(el, r > 0.75 && el === top[0]));
    }, { threshold: [0, 0.75, 1] });
    $("#grid").querySelectorAll(".cover").forEach((c) => seenIO.observe(c));
  }
  for (const [on, off] of [["pointerenter", "pointerleave"], ["focusin", "focusout"]]) {
    $("#grid").addEventListener(on, (e) => { const p = e.target.closest?.(".poster"); if (p) GW.clip($(".cover", p), true); }, true);
    $("#grid").addEventListener(off, (e) => { const p = e.target.closest?.(".poster"); if (p && !p.contains(e.relatedTarget)) GW.clip($(".cover", p), false); }, true);
  }
  const drawMotion = () => { $("#motion").innerHTML = motion.on ? `${icon("pause")}動きを止める` : `${icon("play")}動きを見る`; };
  $("#motion").addEventListener("click", () => { motion.on = !motion.on; drawMotion(); document.querySelectorAll(".cover").forEach((c) => GW.clip(c, motion.on && !!c.closest(".hero-pic"))); });

  $("#q").value = state.q; $("#sort").value = SORT[state.sort] ? state.sort : "new";
  $("#q").addEventListener("input", (e) => { state.q = e.target.value; draw(); });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; draw(); });
  $("#chips").addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (!b) return; state.f = b.dataset.f; draw(); $(`[data-f="${state.f}"]`).focus(); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-clear]")) { state.q = $("#q").value = ""; state.f = "all"; draw(); $("#q").focus(); } });
  document.addEventListener("gw:favs", () => { if (state.f === "fav") draw(); });
  document.addEventListener("gw:played", () => { const y = scrollY; draw(); scrollTo(0, y); });
  $("#want").addEventListener("submit", (e) => { e.preventDefault(); window.open(GW.requestURL("game", $("#wantIn").value.trim()), "_blank", "noopener"); });

  $("#makers").innerHTML = [...new Set(GW.ALL.map((g) => g.author))].map((id) => { const c = GW.creatorOf(id), n = GW.LIST.filter((g) => g.author === id).length; return `<li><a href="#creator=${encodeURIComponent(id)}"><span class="ava" style="--ac:${esc(c.color)}" aria-hidden="true">${esc(c.avatar)}</span><span><b>${esc(c.name)}</b>${c.bio ? `<span>${esc(c.bio)}</span>` : ""}<small>${n}作品・反応を見る</small></span></a></li>`; }).join("");

  if (GAMES.length) choose(MOODS.at(-1), true);
  drawMotion();
  draw();
  GW.mountWishes($("#wishes"), "game");
  // 「よく遊ばれている順」を選んでいるときだけ、回数が届いたら並べ直す
  Stats.load(GAMES.map((g) => ["g", g.id])).then(() => { if (state.sort === "hot" && !$("#grid").contains(document.activeElement)) draw(); });
  GW.route();
})();
