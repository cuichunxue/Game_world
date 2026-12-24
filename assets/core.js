/* KNOWLEDGE WORLD ／ GAME WORLD 共通：作品データ・検索・集計・感想・詳細・プレイヤー
 * 各ページは <html data-root> にサイトの一番上までの相対パスを書く */
window.GW = (() => {
  "use strict";
  const ROOT = document.documentElement.dataset.root || "";
  const SITE = window.SITE || {}, REPO = SITE.repo || "", GENRES = window.GENRES || {};
  const COMMUNITY = window.COMMUNITY || { games: [], creators: {} };
  const CREATORS = { ...(COMMUNITY.creators || {}), ...(window.CREATORS || {}) };
  const EXTRAS = window.EXTRAS || {};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) ?? d : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const href = (u) => (/^[a-z]+:/i.test(u) ? u : ROOT + u);

  /* ---------- 作品 ---------- */
  const kindOf = (g) => ((g.genres || []).length && g.genres.every((k) => GENRES[k]?.kind === "knowledge") ? "knowledge" : "game");
  const ALL = [...(window.GAMES || []), ...(COMMUNITY.games || [])].map((g) => ({ ...g, ...EXTRAS[g.id], kind: kindOf(g) }));
  // 同じ URL の作品が 2 回登録されているときは、一覧には先に登録されたほうだけを出す（リンクからは両方開ける）
  const LIST = ALL.filter((g, i) => ALL.findIndex((x) => x.url === g.url) === i);
  for (const g of ALL) if (!g.still) { const twin = LIST.find((x) => x.url === g.url && x !== g); if (twin) Object.assign(g, { still: twin.still, clip: twin.clip }); }
  const byId = (id) => ALL.find((g) => g.id === id);
  const of = (kind) => LIST.filter((g) => g.kind === kind);
  const creatorOf = (id) => CREATORS[id] || { name: id, avatar: "🙂", color: "#dddddd" };
  const isNew = (g) => (Date.now() - new Date(g.added).getTime()) / 864e5 <= 30;
  const fmtDate = (d) => { const t = new Date(d); return isNaN(t) ? d : `${t.getFullYear()}年${t.getMonth() + 1}月${t.getDate()}日`; };
  const fmtNum = (n) => (n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, "") + "万" : n.toLocaleString("ja-JP"));
  const isExternal = (g) => { try { return new URL(href(g.url), location.href).origin !== location.origin; } catch { return false; } };
  const devices = (g) => { const d = g.devices || []; return d.includes("mobile") ? (d.includes("pc") ? "スマホ・パソコン" : "スマホ") : "パソコン向け"; };

  /* ---------- アイコン（線画） ---------- */
  const PATHS = {
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/>', play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
    heart: '<path d="M12 20S4 15 4 9.2A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 20 9.2C20 15 12 20 12 20z"/>', share: '<path d="M12 15V4M8 7.5 12 4l4 3.5M6 11H5v9h14v-9h-1"/>',
    close: '<path d="M5 5l14 14M19 5 5 19"/>', back: '<path d="M20 12H4M10 6l-6 6 6 6"/>', next: '<path d="M4 12h16M14 6l6 6-6 6"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>', theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>', check: '<path d="M4 12.5 9.5 18 20 6.5"/>', plus: '<path d="M12 5v14M5 12h14"/>', again: '<path d="M20 11a8 8 0 1 0-2.3 6M20 4v7h-7"/>',
  };
  const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[n] || ""}</svg>`;
  document.querySelectorAll("[data-ic]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.ic)));

  /* ---------- 検索：ひらがな・カタカナ・全角の違いを吸収し、見つからなければ近い言葉でも探す ---------- */
  const norm = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/[ー〜~\-_・、。，．!！?？'"（）()「」]/g, "");
  const words = (q) => String(q).normalize("NFKC").split(/\s+/).map(norm).filter(Boolean);
  const grams = (s) => { const m = new Set(); for (let i = 0; i < s.length - 1; i++) m.add(s.slice(i, i + 2)); return m; };
  const near = (a, b) => { const x = grams(a), y = grams(b); if (!x.size || !y.size) return 0; let n = 0; x.forEach((g) => { if (y.has(g)) n++; }); return (2 * n) / (x.size + y.size); };
  const keysOf = (g) => [g.title, ...(g.tags || []), ...(g.genres || []).map((k) => GENRES[k]?.label), creatorOf(g.author).name].filter(Boolean);
  /** items を q で探す。keys(it)=短い言葉の配列、text(it)=長い文。{ list, fuzzy } を返す */
  function search(items, q, keys = keysOf, text = (g) => [g.catch, g.desc, g.how].join(" ")) {
    const ws = words(q);
    if (!ws.length) return { list: items, fuzzy: false };
    const scored = items.map((it) => {
      const ks = keys(it).map(norm), tx = norm(text(it));
      let s = 0;
      for (const w of ws) { const v = ks.some((k) => k.startsWith(w)) ? 3 : ks.some((k) => k.includes(w) || (k.length > 1 && w.includes(k))) ? 2 : tx.includes(w) ? 1 : 0; if (!v) return [it, 0]; s += v; }
      return [it, s];
    }).filter((x) => x[1]);
    if (scored.length) return { list: scored.sort((a, b) => b[1] - a[1]).map((x) => x[0]), fuzzy: false };
    const w = ws.join("");
    const close = items.map((it) => [it, Math.max(...keys(it).map((k) => near(norm(k), w)))]).filter((x) => x[1] >= 0.4).sort((a, b) => b[1] - a[1]);
    return { list: close.map((x) => x[0]), fuzzy: true };
  }

  /* ---------- 通知 ---------- */
  const toastEl = document.body.appendChild(Object.assign(document.createElement("div"), { className: "toast" }));
  toastEl.setAttribute("role", "status");
  let toastT;
  function toast(msg) {
    toastEl.textContent = msg; toastEl.classList.add("show");
    if (toastEl.parentNode !== topLayer()) topLayer().append(toastEl);
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }
  const topLayer = () => document.querySelector("dialog[open]") || document.body; // dialog の上にも見えるように

  /* ---------- 回数と感想（無料カウンター API。端末ごとに 1 回） ---------- */
  const Stats = (() => {
    const BASE = "https://abacus.jasoncameron.dev", ns = SITE.stats?.namespace;
    const enabled = SITE.stats?.provider === "abacus" && /^[\w.-]{3,64}$/.test(ns || "");
    const CACHE = "gw:stats2", HITS = "gw:hits", REACTED = "gw:reacted", TTL = 3e5, HIT_GAP = 216e5;
    const cache = store.get(CACHE, {}), counts = new Map(Object.entries(cache).map(([k, [v]]) => [k, v])), subs = new Set();
    const key = (kind, id) => `${kind}-${id}`.slice(0, 64), fresh = (k) => cache[k] && Date.now() - cache[k][1] < TTL;
    const remember = (k, v) => { counts.set(k, v); cache[k] = [v, Date.now()]; store.set(CACHE, cache); };
    const emit = () => subs.forEach((f) => f()), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // API の制限（10 秒に 30 回）を超えないよう、2 並列・間隔を空けて送る。押された票を先に送る
    const queue = []; let running = 0;
    const pump = () => { while (running < 2 && queue.length) { const { path, done } = queue.shift(); running++; call(path).then(done).finally(() => setTimeout(() => { running--; pump(); }, 700)); } };
    const request = (path, first) => new Promise((done) => { queue[first ? "unshift" : "push"]({ path, done }); pump(); });
    async function call(path) {
      const tries = path.startsWith("hit") ? 1 : 2; // 二重に数えないよう、送信はやり直さない
      for (let i = 0; i < tries; i++) {
        try {
          const r = await fetch(`${BASE}/${path}`, { cache: "no-store", keepalive: true });
          if (r.ok) return Number((await r.json()).value) || 0;
          if ((r.status === 404 || r.status === 500) && /failed to get data|not found/i.test((await r.json().catch(() => ({}))).error || "")) return 0; // まだ数えられていない
          if (r.status === 429) await sleep(4000);
        } catch {}
        if (i < tries - 1) await sleep(800);
      }
      return null;
    }
    /** pairs = [[種類, id], …] を読み込む */
    async function load(pairs) {
      if (!enabled) return;
      const need = pairs.map((p) => key(...p)).filter((k) => !fresh(k));
      await Promise.all(need.map(async (k) => { const v = await request(`get/${ns}/${k}`); if (v !== null) { remember(k, v); emit(); } }));
      emit();
    }
    async function hit(id) {
      const hits = store.get(HITS, {});
      if (!enabled || (hits[id] && Date.now() - hits[id] < HIT_GAP)) return;
      hits[id] = Date.now(); store.set(HITS, hits);
      const v = await request(`hit/${ns}/${key("g", id)}`, true);
      if (v !== null) { remember(key("g", id), v); emit(); }
    }
    const mark = (kind, id) => `${id}:${kind.replace(/^r-/, "")}`;
    const did = (kind, id) => !!store.get(REACTED, {})[mark(kind, id)];
    /** 1 票を送る。失敗したら画面の数と「送信済み」を元に戻す */
    async function tap(kind, id) {
      if (!enabled || did(kind, id)) return false;
      const k = key(kind, id), set = (on) => { const m = store.get(REACTED, {}); on ? (m[mark(kind, id)] = Date.now()) : delete m[mark(kind, id)]; store.set(REACTED, m); };
      set(true); counts.set(k, (counts.get(k) || 0) + 1); emit();
      const v = await request(`hit/${ns}/${k}`, true);
      if (v === null) { set(false); counts.set(k, Math.max(0, counts.get(k) - 1)); } else remember(k, v);
      emit();
      return v !== null;
    }
    return { enabled, load, hit, tap, did, get: (kind, id) => counts.get(key(kind, id)), plays: (id) => counts.get(key("g", id)), onChange: (f) => subs.add(f) };
  })();

  /* ---------- 毎日の記録（data/stats-history.json。GitHub Actions が毎日 0 時に保存） ---------- */
  const History = (() => {
    let days = [];
    const jst = (t = Date.now()) => new Date(t + 324e5).toISOString().slice(0, 10), shift = (d, n) => jst(Date.parse(d + "T00:00:00+09:00") + n * 864e5);
    const snap = (d) => days.find((x) => x.date === d)?.plays;
    const load = async () => { try { const r = await fetch(ROOT + "data/stats-history.json", { cache: "no-cache" }); if (r.ok) days = ((await r.json()).days || []).sort((a, b) => a.date.localeCompare(b.date)); } catch {} };
    const day = (id, d) => { const s = snap(d); if (!s) return null; const next = d === jst() ? Stats.plays(id) : snap(shift(d, 1))?.[id]; return next == null ? null : Math.max(0, next - (s[id] ?? 0)); };
    const last7 = (id) => Array.from({ length: 7 }, (_, i) => { const d = shift(jst(), i - 6); return { date: d, n: day(id, d) }; });
    const week = (id) => { const b = days.find((d) => d.date >= shift(jst(), -6)), now = Stats.plays(id); return !b || now == null ? null : Math.max(0, now - (b.plays[id] ?? 0)); };
    return { load, last7, week, has: () => days.length > 0 };
  })();

  /* ---------- 感想 ---------- */
  const REACT = { game: [["lol", "😂", "笑った"], ["fire", "🔥", "熱い"], ["good", "👍", "よかった"]], knowledge: [["good", "👍", "役に立った"], ["again", "🔁", "また読む"]] };
  const TAGS = {
    game: [["hard", "むずかしい"], ["more", "もっと長く遊びたい"], ["how", "操作がわかりにくい"], ["sound", "音がほしい"], ["slow", "重い・動かない"]],
    knowledge: [["hard", "むずかしい"], ["short", "もっとくわしく"], ["long", "長い"], ["mobile", "スマホで読みにくい"], ["slow", "重い・動かない"]],
  };
  const voteBtn = (kind, id, label, emoji = "") => `<button class="vote" type="button" data-vote="${kind}" data-id="${esc(id)}">${emoji ? `<span class="em" aria-hidden="true">${emoji}</span>` : ""}<span>${esc(label)}</span><b></b></button>`;
  function paintVotes(root = document) {
    root.querySelectorAll("[data-vote]").forEach((b) => {
      const { vote, id } = b.dataset, n = Stats.get(vote, id), on = Stats.did(vote, id);
      b.setAttribute("aria-pressed", on);
      $("b", b).textContent = n ? fmtNum(n) : "";
      b.setAttribute("aria-label", `${b.querySelector("span:not(.em)").textContent}${n ? `、${n}人` : ""}${on ? "（送信済み）" : ""}`);
    });
  }
  Stats.onChange(() => paintVotes());
  const issueURL = (title, body) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ title, body })}`;
  function feedbackHTML(g) {
    return `<section class="fb" aria-label="感想">
      <h3>${g.kind === "knowledge" ? "読んでみて、どうでしたか？" : "遊んでみて、どうだった？"}</h3>
      <div class="votes big">${REACT[g.kind].map(([k, e, l]) => voteBtn("r-" + k, g.id, l, e)).join("")}</div>
      <p class="fb-sub">気になったところ（いくつでも）</p>
      <div class="votes">${TAGS[g.kind].map(([k, l]) => voteBtn("f-" + k, g.id, l)).join("")}</div>
      ${REPO ? `<details class="fb-text"><summary>ことばで伝える</summary>
        <label>作者へひとこと<textarea rows="3" maxlength="500" data-fbtext></textarea></label>
        <button class="btn" type="button" data-fbsend="${esc(g.id)}">${icon("out")}GitHub で送る</button>
        <p class="small">GitHub の無料アカウントが必要です。内容はだれでも読める場所に載ります。</p></details>` : ""}
      <p class="small">押すとすぐ作者に届きます。名前やログインはいりません（1台につき1回、取り消しはできません）。</p>
    </section>`;
  }
  /** 「次にほしいもの」の投票。画面に入ったら数を読み込む */
  function mountWishes(el, kind) {
    const list = SITE.wishes?.[kind] || [];
    if (!Stats.enabled || !list.length) { el.closest("section").hidden = true; return; }
    el.innerHTML = list.map(([k, l]) => voteBtn("w", k, l)).join("");
    paintVotes(el);
    new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { o.disconnect(); Stats.load(list.map(([k]) => ["w", k])); } }, { rootMargin: "200px" }).observe(el);
  }
  const requestURL = (kind, word) => issueURL(`[リクエスト] ${word || (kind === "knowledge" ? "読みたい資料" : "遊びたいゲーム")}`, `### ほしいもの\n\n${word || ""}\n\n### どんなときに？\n\n`);

  /* ---------- 表紙 ---------- */
  function coverHTML(g, { eager = false } = {}) {
    const [a, b] = g.colors || ["#ffc928", "#ff5a8f"];
    return `<span class="cover" style="--c1:${esc(a)};--c2:${esc(b)}">${g.still || g.thumb ? `<img src="${esc(href(g.still || g.thumb))}" alt="" width="600" height="800" ${eager ? "" : 'loading="lazy"'}>` : `<span class="em">${esc(g.emoji || "🎮")}</span>`}${g.clip ? `<video muted loop playsinline preload="none" data-src="${esc(href(g.clip))}" tabindex="-1" aria-hidden="true"></video>` : ""}</span>`;
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const motion = { get on() { return store.get("gw:motion", !calm.matches && !navigator.connection?.saveData); }, set on(v) { store.set("gw:motion", v); } };
  function clip(cover, on) {
    const v = cover && $("video", cover);
    if (!v) return;
    if (on && motion.on) { if (!v.src) { v.src = v.dataset.src; v.addEventListener("playing", () => cover.classList.add("live")); } v.play().catch(() => {}); }
    else { v.pause(); cover.classList.remove("live"); }
  }

  /* ---------- 履歴・お気に入り ---------- */
  const recent = { list: () => store.get("gw:recent", []).filter((r) => byId(r.id)), add(id) { store.set("gw:recent", [{ id, t: Date.now() }, ...store.get("gw:recent", []).filter((r) => r.id !== id)].slice(0, 12)); } };
  const favs = new Set(store.get("gw:favs", []));
  const favBtn = (g, cls = "") => `<button class="fav ${cls}" type="button" data-fav="${esc(g.id)}" aria-pressed="${favs.has(g.id)}" aria-label="${esc(g.title)} をお気に入り">${icon("heart")}</button>`;
  function toggleFav(id) {
    favs.has(id) ? favs.delete(id) : favs.add(id);
    store.set("gw:favs", [...favs]);
    document.querySelectorAll(`[data-fav="${CSS.escape(id)}"]`).forEach((b) => b.setAttribute("aria-pressed", favs.has(id)));
    toast(favs.has(id) ? "お気に入りに追加しました" : "お気に入りから外しました");
    document.dispatchEvent(new CustomEvent("gw:favs"));
  }
  /** 次に遊ぶもの：まだ遊んでいない・好みが近い順 */
  function nextOf(id) {
    const me = byId(id), seen = recent.list().map((r) => r.id);
    return of(me.kind).filter((g) => g.url !== me.url).map((g) => [g, (seen.includes(g.id) ? seen.indexOf(g.id) - 20 : 0) + g.genres.filter((k) => me.genres.includes(k)).length]).sort((a, b) => b[1] - a[1])[0]?.[0];
  }

  /* ---------- 共有 ---------- */
  const pageFor = (kind) => new URL(kind === "knowledge" ? ROOT || "./" : ROOT + "games/", location.href).href.replace(/index\.html$/, "").split("#")[0];
  async function shareLink(title, url) {
    try { if (navigator.share && matchMedia("(pointer:coarse)").matches) return await navigator.share({ title, url }); } catch { return; }
    try { await navigator.clipboard.writeText(url); toast("リンクをコピーしました"); } catch { prompt("このリンクをコピーしてください", url); }
  }

  /* ---------- 詳細 ---------- */
  const dlg = document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "sheet" }));
  const setHash = (h) => history.replaceState(history.state, "", h || location.pathname + location.search);
  const specs = (g) => `<ul class="specs"><li>${g.kind === "knowledge" ? "" : "1回 "}約${g.minutes || "?"}分</li><li>${devices(g)}</li><li>${g.genres.map((k) => esc(GENRES[k]?.label || k)).join("・")}</li></ul>`;
  const startBtn = (g, label) => (g.kind === "knowledge" ? `<a class="btn main" href="${esc(href(g.url))}" data-use="${esc(g.id)}">${icon("next")}${label || "開く"}</a>` : `<button class="btn main" type="button" data-play="${esc(g.id)}">${icon("play")}${label || "遊ぶ"}</button>`);
  const removeURL = (g) => `https://github.com/${REPO}/issues/new?${new URLSearchParams({ template: "remove-game.yml", title: `[削除依頼] ${g.title}`, game_id: g.id })}`;
  const mini = (g) => `<a class="mini" href="#${g.kind === "knowledge" ? "knowledge" : "game"}=${encodeURIComponent(g.id)}">${coverHTML(g)}<span><b>${esc(g.title)}</b><small>${esc(g.catch)}</small></span></a>`;
  function show(html, label, hash) {
    dlg.innerHTML = `<div class="sheet-in"><button class="icon-btn x" type="button" data-close aria-label="閉じる">${icon("close")}</button>${html}</div>`;
    dlg.setAttribute("aria-label", label);
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    paintVotes(dlg);
    setHash(hash);
  }
  const loadVotes = (g) => Stats.load([...REACT[g.kind].map(([k]) => ["r-" + k, g.id]), ...TAGS[g.kind].map(([k]) => ["f-" + k, g.id])]);
  function openDetail(id, { after = false } = {}) {
    const g = byId(id);
    if (!g) return;
    const c = creatorOf(g.author), nx = nextOf(id), plays = Stats.plays(id), ext = isExternal(g);
    show(after
      ? `<div class="after"><h2>おかえりなさい！</h2>
          <div class="row">${startBtn(g, "もう一回")}<button class="btn" type="button" data-share="${esc(id)}">${icon("share")}友だちに教える</button></div>
          ${feedbackHTML(g)}
          ${nx ? `<div class="nextup"><h3>つぎは、これ</h3>${mini(nx)}${startBtn(nx, "これを遊ぶ")}</div>` : ""}</div>`
      : `<div class="d-top">${g.still || g.kind === "game" ? coverHTML(g, { eager: true }) : ""}
          <div><h2>${esc(g.title)}</h2><p class="lead">${esc(g.catch)}</p>${specs(g)}
            ${g.how ? `<div class="how"><h3>あそびかた</h3><p>${esc(g.how)}</p></div>` : ""}
            <div class="row">${startBtn(g)}${favBtn(g, "icon-btn")}<button class="icon-btn" type="button" data-share="${esc(id)}" aria-label="共有">${icon("share")}</button>${g.kind === "game" && ext ? `<a class="btn" href="${esc(g.url)}" target="_blank" rel="noopener">${icon("out")}別のタブで遊ぶ</a>` : ""}</div>
          </div></div>
        <p class="desc">${esc(g.desc)}</p>
        ${(g.updates || []).length ? `<section class="ups"><h3>最近よくなったところ</h3><ul>${g.updates.map((u) => `<li><time datetime="${esc(u.date)}">${fmtDate(u.date)}</time>${esc(u.text)}</li>`).join("")}</ul></section>` : ""}
        ${feedbackHTML(g)}
        ${nx ? `<section class="nextup"><h3>${g.kind === "knowledge" ? "ほかの資料" : "こちらもどうぞ"}</h3>${mini(nx)}</section>` : ""}
        <p class="small foot"><a href="${ROOT}games/#creator=${encodeURIComponent(g.author)}">${esc(c.name)}</a> 作・${fmtDate(g.added)}公開${plays ? `・${fmtNum(plays)}回${g.kind === "knowledge" ? "読まれました" : "遊ばれました"}` : ""}${REPO ? `・<a href="${esc(removeURL(g))}" target="_blank" rel="noopener">削除を依頼（作者・権利者の方）</a>` : ""}</p>`,
    g.title, `#${g.kind}=${encodeURIComponent(id)}`);
    clip($(".cover", dlg), true);
    loadVotes(g);
    Stats.load([["g", id]]);
  }
  function openCreator(cid) {
    const works = ALL.filter((g) => g.author === cid), c = creatorOf(cid);
    if (!works.length) return;
    const draw = () => {
      const row = (g) => {
        const d = History.last7(g.id), max = Math.max(1, ...d.map((x) => x.n || 0)), w = History.week(g.id);
        return `<li>${mini(g)}<dl><div><dt>回数</dt><dd>${Stats.plays(g.id) == null ? "—" : fmtNum(Stats.plays(g.id))}</dd></div><div><dt>7日間</dt><dd>${w == null ? "—" : "+" + fmtNum(w)}</dd></div>${REACT[g.kind].map(([k, e, l]) => `<div><dt><span role="img" aria-label="${l}">${e}</span></dt><dd>${Stats.get("r-" + k, g.id) ?? "—"}</dd></div>`).join("")}</dl>
          ${History.has() ? `<div class="bars" role="img" aria-label="7日間の回数：${d.map((x) => `${x.date.slice(5)} ${x.n ?? "記録なし"}`).join("、")}">${d.map((x) => `<i style="height:${x.n == null ? 0 : Math.max(4, (x.n / max) * 100)}%"></i>`).join("")}</div>` : ""}
          ${(() => { const t = TAGS[g.kind].filter(([k]) => Stats.get("f-" + k, g.id)); return t.length ? `<p class="small">気になったところ：${t.map(([k, l]) => `${l} ${Stats.get("f-" + k, g.id)}`).join("、")}</p>` : ""; })()}</li>`;
      };
      return `<div class="who"><span class="ava" style="--ac:${esc(c.color)}" aria-hidden="true">${esc(c.avatar)}</span><div><h2>${esc(c.name)}</h2>${c.bio ? `<p>${esc(c.bio)}</p>` : ""}${c.link ? `<a href="${esc(c.link)}" target="_blank" rel="noopener">GitHub</a>` : ""}</div></div>
        <ul class="works">${works.map(row).join("")}</ul>
        <div class="row"><button class="btn" type="button" data-sharecreator="${esc(cid)}">${icon("share")}このページを共有</button></div>
        <p class="small">回数は、同じ端末からは6時間に1回だけ数えます。棒は直近7日間の1日ごとの回数（毎日0時に記録）です。</p>`;
    };
    const hash = `#creator=${encodeURIComponent(cid)}`;
    show(draw(), c.name, hash);
    Promise.all([History.load(), Stats.load(works.flatMap((g) => [["g", g.id], ...REACT[g.kind].map(([k]) => ["r-" + k, g.id]), ...TAGS[g.kind].map(([k]) => ["f-" + k, g.id])]))])
      .then(() => { if (dlg.open && location.hash === hash) { const y = dlg.scrollTop, f = dlg.contains(document.activeElement); show(draw(), c.name, hash); dlg.scrollTop = y; if (f) $("[data-close]", dlg).focus(); } });
  }
  dlg.addEventListener("close", () => { dlg.querySelectorAll("video").forEach((v) => v.pause()); if (/^#(game|knowledge|creator)=/.test(location.hash)) setHash(""); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

  /* ---------- プレイヤー ---------- */
  let player = null, backTo = null;
  function play(id) {
    const g = byId(id);
    if (!g) return;
    backTo = dlg.open ? null : document.activeElement;
    if (dlg.open) dlg.close();
    if (player) player.remove();
    player = document.createElement("div");
    player.className = "player"; player.dataset.id = id;
    player.setAttribute("role", "dialog"); player.setAttribute("aria-modal", "true"); player.setAttribute("aria-label", g.title);
    // iframe は毎回作り直す（同じ iframe の src を変えると「戻る」の履歴が増えるため）
    player.innerHTML = `<div class="p-bar"><button class="btn" type="button" data-quit>${icon("back")}やめる</button><strong>${esc(g.title)}</strong>${g.how ? `<span class="p-how">${esc(g.how)}</span>` : ""}
      <button class="icon-btn" type="button" data-full aria-label="全画面">${icon("full")}</button><a class="icon-btn" href="${esc(href(g.url))}" target="_blank" rel="noopener" aria-label="別のタブで開く">${icon("out")}</a></div>
      ${isExternal(g) ? `<p class="p-note">外のサイトのゲームです。真っ白なままなら <a href="${esc(g.url)}" target="_blank" rel="noopener">別のタブで開いてください</a></p>` : ""}
      <iframe src="${esc(href(g.url))}" title="${esc(g.title)}" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>`;
    document.body.append(player);
    document.body.classList.add("locked");
    [...document.body.children].forEach((el) => { if (el !== player && el !== toastEl && el !== dlg) el.inert = true; });
    const f = $("iframe", player);
    f.addEventListener("load", () => f.focus());
    history.pushState({ gwPlay: id }, "", `#play=${encodeURIComponent(id)}`);
    recent.add(id);
    Stats.hit(id);
  }
  function quit() {
    if (!player) return;
    const id = player.dataset.id;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    player.remove(); player = null;
    document.body.classList.remove("locked");
    [...document.body.children].forEach((el) => { el.inert = false; });
    if (backTo?.isConnected) backTo.focus();
    document.dispatchEvent(new CustomEvent("gw:played"));
    history.replaceState(null, "", location.pathname + location.search);
    openDetail(id, { after: true });
  }

  /* ---------- 押したとき ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-vote],[data-fav],[data-play],[data-use],[data-share],[data-sharecreator],[data-close],[data-quit],[data-full],[data-fbsend],[data-theme-btn]");
    if (!t) return;
    const d = t.dataset;
    if ("vote" in d) {
      if (Stats.did(d.vote, d.id)) return toast("この端末からはもう送信済みです。ありがとうございます！");
      const p = Stats.tap(d.vote, d.id);
      t.classList.add("pop"); setTimeout(() => t.classList.remove("pop"), 500);
      toast((await p) ? (d.vote === "w" ? "投票しました。票の多いものから検討します。" : "作者に届きました。ありがとう！") : "送れませんでした。少し待ってから、もう一度押してください。");
    } else if ("fav" in d) toggleFav(d.fav);
    else if ("play" in d) play(d.play);
    else if ("use" in d) { recent.add(d.use); Stats.hit(d.use); }
    else if ("share" in d) { const g = byId(d.share); shareLink(g.title, `${pageFor(g.kind)}#${g.kind}=${encodeURIComponent(g.id)}`); }
    else if ("sharecreator" in d) shareLink(creatorOf(d.sharecreator).name, `${pageFor("game")}#creator=${encodeURIComponent(d.sharecreator)}`);
    else if ("close" in d) dlg.close();
    else if ("quit" in d) quit();
    else if ("full" in d) { if (document.fullscreenElement) document.exitFullscreen(); else (player.requestFullscreen?.() || Promise.reject()).catch(() => toast("このブラウザは全画面に対応していません")); }
    else if ("fbsend" in d) {
      const text = $("[data-fbtext]", t.closest(".fb")).value.trim(), g = byId(d.fbsend);
      if (!text) { toast("ひとこと書いてから押してください"); return $("[data-fbtext]", t.closest(".fb")).focus(); }
      window.open(issueURL(`[感想] ${g.title}`, `### ${g.title}（${g.id}）への感想\n\n${text}\n`), "_blank", "noopener");
    } else {
      const r = document.documentElement, dark = r.dataset.theme ? r.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
      r.dataset.theme = dark ? "light" : "dark"; store.set("gw:theme", r.dataset.theme);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && player && !document.fullscreenElement) quit();
    const q = $("[data-search]");
    if (e.key === "/" && q && !dlg.open && !player && !e.target.closest("input,textarea,select") && !e.ctrlKey && !e.metaKey) { e.preventDefault(); q.focus(); }
  });

  /* ---------- リンクで開く。種類が違うページのリンクは、正しいページへ送る ---------- */
  function route() {
    const m = location.hash.match(/^#(game|knowledge|tool|play|creator)=(.+)$/), here = document.documentElement.dataset.hub;
    if (!m) return dlg.open && dlg.close();
    let id; try { id = decodeURIComponent(m[2]); } catch { return; }
    if (m[1] === "creator") return here === "knowledge" ? location.replace(`${ROOT}games/${location.hash}`) : openCreator(id);
    const g = byId(id);
    if (!g) { setHash(""); return toast("この作品は見つかりませんでした。公開が終わったのかもしれません。"); }
    if (g.kind !== here) return location.replace(`${ROOT}${g.kind === "knowledge" ? "" : "games/"}#${g.kind}=${encodeURIComponent(id)}`);
    openDetail(id);
  }
  window.addEventListener("popstate", () => { if (player) quit(); else route(); });

  return { ROOT, SITE, REPO, GENRES, CREATORS, ALL, LIST, of, byId, creatorOf, $, esc, store, href, icon, norm, search, keysOf, toast, Stats, History, feedbackHTML, loadVotes, paintVotes, mountWishes, requestURL, coverHTML, clip, motion, recent, favs, favBtn, startBtn, specs, mini, isNew, fmtDate, fmtNum, devices, openDetail, route };
})();
