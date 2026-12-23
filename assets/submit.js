/* 作品の登録フォーム：入力 → 確認 → 入力済みの GitHub Issue を開く */
(() => {
  "use strict";
  const { $, esc, store, toast, GENRES, REPO, SITE, ALL: GAMES } = GW;
  const REVIEW_DAYS = SITE.reviewDays || 3;
  const reg = $("#regForm");
  const ID_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
  const MAX_ZIP = 20 * 1024 * 1024;
  let upload = null; // { zipBlob, zipName, converted, ok }

  const kind = () => reg.querySelector("[name=kind]:checked").value;
  /** ツールとゲームで、選べるジャンルと見本の色を切り替える */
  function applyKind() {
    const on = new FormData(reg).getAll("genres");
    document.documentElement.dataset.hub = kind();
    $("#regGenres").innerHTML = Object.entries(GENRES).filter(([, v]) => (v.kind || "game") === kind())
      .map(([k, v]) => `<label><input type="checkbox" name="genres" value="${k}"${on.includes(k) ? " checked" : ""}>${esc(v.label)}</label>`).join("");
  }
  reg.querySelectorAll("[name=kind]").forEach((x) => x.addEventListener("change", applyKind));

  const source = () => reg.querySelector("[name=source]:checked").value;
  const val = (n) => (reg.elements[n]?.value || "").trim();
  const slugify = (t) => t.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").replace(/[\s_]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

  let idTouched = false;
  reg.elements.id.addEventListener("input", () => { idTouched = true; });
  reg.elements.title.addEventListener("input", () => {
    if (!idTouched) reg.elements.id.value = slugify(val("title"));
  });

  function regEntry() {
    const fd = new FormData(reg);
    return {
      id: val("id").toLowerCase(),
      title: val("title") || "名前",
      catch: val("catch") || "キャッチコピーがここに入ります",
      desc: val("desc"),
      author: "__you__",
      url: "#",
      genres: fd.getAll("genres"),
      devices: fd.getAll("devices"),
      minutes: Number(val("minutes")) || 1,
      langs: val("langs").split(/[,、\s]+/).filter(Boolean),
      added: new Date().toISOString().slice(0, 10),
      emoji: val("emoji") || "🎮",
      colors: [val("c1"), val("c2")],
    };
  }

  function renderPreview() {
    const g = regEntry();
    const cover = GW.coverHTML(g), meta = `約${g.minutes}分・${GW.devices(g)}`;
    $("#regPreview").innerHTML = `<article class="poster">${cover}<h3>${esc(g.title)}</h3><p>${esc(g.catch)}</p><p class="small">${esc(val("creator_name") || "あなた")}・${meta}</p></article>`;
  }

  reg.querySelectorAll("[name=source]").forEach((r) => r.addEventListener("change", () => applySource()));

  /* file handling */
  let jszipPromise = null;
  function loadJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    jszipPromise ||= new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = GW.ROOT + "assets/vendor/jszip.min.js";
      s.onload = () => res(window.JSZip);
      s.onerror = () => { jszipPromise = null; rej(new Error("JSZip load failed")); };
      document.head.appendChild(s);
    });
    return jszipPromise;
  }
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  function fileStatus(cls, html) {
    const el = $("#fileStatus");
    el.hidden = false;
    el.className = "file-status " + cls;
    el.innerHTML = html;
  }

  async function handleFile(file) {
    upload = null;
    if (!file) return;
    const name = file.name.toLowerCase();
    if (file.size > MAX_ZIP) return fileStatus("ng", `${esc(file.name)} は 20MB を超えています`);
    fileStatus("", "チェック中…");
    try {
      const JSZip = await loadJSZip();
      const base = (val("id") || slugify(file.name.replace(/\.[^.]+$/, "")) || "my-game");
      if (name.endsWith(".html") || name.endsWith(".htm")) {
        const zip = new JSZip();
        zip.file("index.html", file);
        const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
        upload = { zipBlob: blob, zipName: `${base}.zip`, converted: true, ok: true };
        fileStatus("ok", `${esc(file.name)}（${kb(file.size)}）<small>送信時に <b>${esc(upload.zipName)}</b> として zip に変換して保存します</small>`);
      } else if (name.endsWith(".zip")) {
        const zip = await JSZip.loadAsync(file);
        const files = Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith("__MACOSX/"));
        const names = files.map((f) => f.name);
        const tops = new Set(names.map((n) => n.split("/")[0]));
        const hasIndex = names.includes("index.html") || (tops.size === 1 && names.includes(`${[...tops][0]}/index.html`));
        if (!hasIndex) {
          return fileStatus("ng", `zip の中に <code>index.html</code> が見つかりません<small>一番上か、フォルダ1つの直下に置いてください</small>`);
        }
        upload = { zipBlob: file, zipName: file.name, converted: false, ok: true };
        fileStatus("ok", `${esc(file.name)}（${kb(file.size)}・${files.length} ファイル）<small>index.html を確認しました</small>`);
      } else {
        fileStatus("ng", "HTML か zip ファイルを選んでください");
      }
    } catch (e) {
      fileStatus("ng", "ファイルを読み込めませんでした（zip が壊れているか、通信エラーです）");
    }
  }
  const fileInput = $("#fileInput"), drop = $("#drop");
  fileInput.addEventListener("change", () => handleFile(fileInput.files[0]));
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  });

  /* draft (best effort, per browser) */
  const DRAFT_KEY = "gw:draft";
  const DRAFT_FIELDS = ["source", "url", "title", "id", "catch", "desc", "minutes", "langs", "emoji", "c1", "c2", "creator_name", "creator_avatar", "creator_bio"];
  let draftTimer = 0;
  function saveDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const fd = new FormData(reg);
      const d = { kind: kind(), genres: fd.getAll("genres"), devices: fd.getAll("devices"), idTouched };
      DRAFT_FIELDS.forEach((n) => (d[n] = fd.get(n) ?? ""));
      store.set(DRAFT_KEY, d);
      const t = new Date();
      $("#draftState").textContent = `下書きを保存しました（${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}）`;
    }, 400);
  }
  function applySource() {
    reg.querySelectorAll(".src-panel").forEach((p) => (p.hidden = p.dataset.src !== source()));
  }
  function restoreDraft() {
    const d = store.get(DRAFT_KEY, null);
    if (!d || !Object.entries(d).filter(([k]) => k !== "kind").map((x) => x[1]).some((v) => (Array.isArray(v) ? v.length : v && v !== true))) return false;
    DRAFT_FIELDS.forEach((n) => {
      if (n === "source") {
        const r = reg.querySelector(`[name=source][value="${d.source === "file" ? "file" : "url"}"]`);
        if (r) r.checked = true;
      } else if (reg.elements[n] && d[n] != null && d[n] !== "") reg.elements[n].value = d[n];
    });
    if (d.kind) reg.querySelector(`[name=kind][value="${d.kind === "tool" ? "tool" : "game"}"]`).checked = true;
    applyKind();
    reg.querySelectorAll("[name=genres]").forEach((c) => (c.checked = (d.genres || []).includes(c.value)));
    if (Array.isArray(d.devices)) reg.querySelectorAll("[name=devices]").forEach((c) => (c.checked = d.devices.includes(c.value)));
    idTouched = !!d.idTouched;
    applySource();
    if (d.source === "file") fileStatus("", "下書きにはファイルは保存されません。もう一度ファイルを選んでください");
    $("#draftState").textContent = "前回の下書きを復元しました";
    return true;
  }
  $("#clearDraft").addEventListener("click", () => {
    reg.reset();
    store.set(DRAFT_KEY, null);
    try { localStorage.removeItem(DRAFT_KEY); } catch {}
    idTouched = false;
    upload = null;
    fileInput.value = "";
    $("#fileStatus").hidden = true;
    $("#formErrors").hidden = true;
    $("#nextSteps").hidden = true;
    reg.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
    applyKind();
    applySource();
    renderPreview();
    $("#draftState").textContent = "入力をクリアしました";
  });

  /* validation */
  function validateReg() {
    const errs = [];
    const mark = (n, bad) => reg.elements[n]?.setAttribute("aria-invalid", bad ? "true" : "false");
    const id = val("id").toLowerCase();
    const idBad = !ID_RE.test(id) || GAMES.some((g) => g.id === id);
    mark("id", idBad);
    if (!ID_RE.test(id)) errs.push("ID は半角英小文字・数字・ハイフンで 3〜40 文字にしてください");
    else if (GAMES.some((g) => g.id === id)) errs.push(`ID「${id}」はすでに使われています`);
    for (const [n, label] of [["title", "名前"], ["catch", "キャッチコピー"], ["desc", "説明文"]]) {
      mark(n, !val(n));
      if (!val(n)) errs.push(`${label}を入力してください`);
    }
    if (source() === "url") {
      const bad = !/^https:\/\/[^\s"'<>]+$/.test(val("url"));
      mark("url", bad);
      if (bad) errs.push("URL は https:// から始まる URL を入力してください");
    } else if (!upload?.ok) errs.push("HTML または zip ファイルを選んでください");
    if (!new FormData(reg).getAll("genres").length) errs.push("ジャンルを1つ以上選んでください");
    if (!reg.elements.agree.checked) errs.push("投稿ルールへの同意にチェックしてください");
    return errs;
  }

  function issueURL() {
    const fd = new FormData(reg);
    const p = new URLSearchParams({
      template: "submit-game.yml",
      title: `[${kind() === "tool" ? "ツール" : "ゲーム"}登録] ${val("title")}`,
      game_id: val("id").toLowerCase(),
      game_title: val("title"),
    });
    const fields = {
      catch: val("catch"),
      desc: val("desc"),
      source: source() === "url" ? "URL" : "ファイル",
      game_url: source() === "url" ? val("url") : "",
      genres: fd.getAll("genres").join(", "),
      minutes: String(Number(val("minutes")) || 1),
      devices: fd.getAll("devices").join(", "),
      langs: val("langs"),
      emoji: val("emoji"),
      colors: `${val("c1")}, ${val("c2")}`,
      creator_name: val("creator_name"),
      creator_avatar: val("creator_avatar"),
      creator_bio: val("creator_bio"),
    };
    for (const [k, v] of Object.entries(fields)) if (v) p.set(k, v);
    return `https://github.com/${REPO}/issues/new?${p.toString()}`;
  }

  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function ghMock(isFile) {
    const mk = (n) => `<span class="mk" aria-hidden="true">${n}</span>`;
    let n = 0;
    return `
      <div class="gh-guide">
        <p class="cap">GitHub の画面ではここだけ操作します</p>
        <div class="gh-mock" role="img" aria-label="GitHub の登録画面の見本。${isFile ? "ゲームファイル欄に zip をドロップし、" : ""}投稿ルールにチェックして、緑の Create ボタンを押します">
          <div class="gh-top"><i></i>${esc(REPO)} · New issue</div>
          <div class="gh-f"><b>Add a title</b><span class="ok">[${kind() === "tool" ? "ツール" : "ゲーム"}登録] ${esc(val("title"))}</span></div>
          <div class="gh-f"><b>ゲームID</b><span class="ok">${esc(val("id"))}</span></div>
          <div class="gh-f gh-dim"><b>ゲーム名・説明文・ジャンル…</b><span class="ok">入力済み（さわらなくて OK）</span></div>
          ${isFile ? `<div class="gh-f gh-drop"><b>ゲームファイル${mk(++n)}</b><span>⬇ ${esc(upload.zipName)} をここにドロップ</span></div>` : ""}
          <div class="gh-f chk"><b>投稿ルール${mk(++n)}</b><span>☑ ブラウザだけで動き…<br>☑ 自分が権利を持つ…</span></div>
          <span class="gh-btn">Create</span>${mk(++n)}
        </div>
      </div>`;
  }

  function showNext(url) {
    const isFile = source() === "file";
    const box = $("#nextSteps");
    box.hidden = false;
    box.innerHTML = `
      <h4>あと少しで完了です</h4>
      <p class="hint" style="margin-bottom:10px">新しいタブで GitHub の登録画面が開きました。入力内容は自動で入っています。${isFile && upload.converted ? `zip は <b>ダウンロードフォルダ</b> に保存しました。` : ""}</p>
      ${ghMock(isFile)}
      <ol>
        ${isFile ? `<li><b>${esc(upload.zipName)}</b> を「ゲームファイル」欄にドラッグして入れる</li>` : ""}
        <li>「投稿ルール」の2つにチェック</li>
        <li>緑の <b>Create</b> ボタンを押す</li>
      </ol>
      <p class="hint" style="margin-bottom:12px">数十秒で自動チェックの結果がコメントされます。審査の目安は <b>${REVIEW_DAYS} 日以内</b>です。ログイン画面が出たら、ログイン後に元の画面へ戻ります。</p>
      <a class="btn main" href="${esc(url)}" target="_blank" rel="noopener">GitHub の画面をもう一度開く</a>
      ${isFile && upload.converted ? `<button class="btn" type="button" id="dlAgain">zip をもう一度保存</button>` : ""}`;
    $("#dlAgain")?.addEventListener("click", () => saveBlob(upload.zipBlob, upload.zipName));
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  reg.addEventListener("input", () => { renderPreview(); saveDraft(); });
  reg.addEventListener("change", () => { renderPreview(); saveDraft(); });
  reg.addEventListener("submit", (e) => {
    e.preventDefault();
    const errs = validateReg();
    const box = $("#formErrors");
    if (errs.length) {
      box.hidden = false;
      box.innerHTML = `入力内容を確認してください<ul>${errs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
      box.scrollIntoView({ block: "nearest" });
      reg.querySelector("[aria-invalid=true]")?.focus();
      return;
    }
    box.hidden = true;
    if (!REPO) return toast("送信先リポジトリが設定されていません");
    const url = issueURL();
    if (source() === "file" && upload.converted) saveBlob(upload.zipBlob, upload.zipName);
    window.open(url, "_blank", "noopener");
    showNext(url);
  });

  document.querySelectorAll("[data-review-days]").forEach((el) => (el.textContent = REVIEW_DAYS));
  restoreDraft();
  if (new URLSearchParams(location.search).get("kind") === "tool") reg.querySelector("[name=kind][value=tool]").checked = true;
  applyKind();
  renderPreview();
})();
