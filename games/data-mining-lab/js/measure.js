// measure.js — 「何で比べるか」と「いつから変わったか」（画面に依存しない）
//  ・不良数と生産数のような組があれば、個数ではなく率（合計÷合計）で比べる。生産量の多いラインを「悪い」と読み違えないため
//  ・日付があれば、値が段で変わった時期を探す
import { esc, fmt, pct, isNum, FOCUS_WORDS } from "./util.js";
import { betaI, chi2Rates } from "./ml/signif.js";

const ALPHA = 0.01;
const UNIT = "(?:数|件数|個数|台数|数量|枚数|本数)?";
const PART = new RegExp(`^総?(不良品?|不適合品?|不合格品?|ng品?|エラー|ミス|クレーム|苦情|欠品|返品|手直し品?|廃棄|破損|故障|遅延|キャンセル|解約)${UNIT}$`, "i");
/** 分母になる列（上ほど優先） */
const WHOLE = ["検査", "投入", "生産", "製造", "加工", "完成", "受入", "出荷", "販売", "受注", "処理", "総"].map((w) => new RegExp(`^総?${w}${UNIT}$`));
const GOOD = new RegExp(`^(良品|合格品?|ok品?)${UNIT}$`, "i");
/** 「4月_不良数（個）」→ { pre:"4月_", base:"不良数" } */
const split = (n) => { const m = /^(.*_)?([^_]*)$/.exec(n.normalize("NFKC").replace(/\s|[(［[].*$/g, "")); return { pre: m[1] || "", base: m[2] }; };

/**
 * 率として比べられる組を探す。名前だけでなく、値も「0 以上の整数で、分子が分母を超えない」ことを確かめる
 * @returns { name:"不良率", num:"不良数", dens:["生産数"], how:"不良数÷生産数", k(row), n(row) } | null
 */
export function ratioOf(d) {
  const cols = d.columns.filter((c) => c.type === "num").map((c) => ({ name: c.name, ...split(c.name) }));
  const whole = (n) => isNum(n) && n >= 0 && Number.isInteger(n);
  const nums = cols.filter((c) => PART.test(c.base));
  const picked = nums.filter((c) => c.name === d.target);
  if (d.target && !picked.length) return null;
  for (const a of d.target ? picked : nums) {
    const same = cols.filter((c) => c !== a && c.pre === a.pre);
    const opts = WHOLE.flatMap((re) => same.filter((c) => re.test(c.base)).map((c) => [c.name]));
    const good = same.find((c) => GOOD.test(c.base));
    if (good) opts.push([good.name, a.name]);
    for (const dens of opts) {
      const n = (r) => { let s = 0; for (const c of dens) { if (!whole(r[c])) return null; s += r[c]; } return s; };
      let used = 0;
      const ok = d.rows.every((r) => { const k = r[a.name], m = n(r); if (k == null || m == null) return (k == null || whole(k)) && dens.every((c) => r[c] == null || whole(r[c])); used++; return whole(k) && k <= m; });
      if (!ok || used < 2) continue;
      return { name: PART.exec(a.base)[1].replace(/品$/, "") .replace(/^(欠|返)$/, "$1品") + "率", num: a.name, dens, how: `${a.name}÷${dens.length > 1 ? `（${dens.join("＋")}）` : dens[0]}`, n: (r) => (r[a.name] == null ? null : n(r)), k: (r) => r[a.name] };
    }
  }
  return null;
}

/** 注目する値：NG・異常などの言葉 → なければ 2 値のときだけ少ない方 */
export function focusClass(rows, target) {
  const cnt = new Map();
  for (const r of rows) if (r[target] != null) cnt.set(r[target], (cnt.get(r[target]) || 0) + 1);
  const w = FOCUS_WORDS.find((x) => cnt.has(x));
  if (w != null) return w;
  return cnt.size === 2 ? [...cnt].sort((a, b) => a[1] - b[1])[0][0] : null;
}

/** 割合で比べる物差し：当てたい列が判定なら「判定＝NG の割合」、不良数なら「不良率」。k÷n（合計どうし）で求める */
export function shareOf(d) {
  const t = d.columns.find((c) => c.name === d.target);
  if (t?.type === "cat") {
    const f = focusClass(d.rows, d.target);
    return f == null ? null : { name: `「${d.target}＝${f}」の割合`, how: "", n: (r) => (r[d.target] == null ? null : 1), k: (r) => (r[d.target] === f ? 1 : 0) };
  }
  return ratioOf(d);
}

const groupCols = (d) => d.columns.filter((c) => c.type === "cat" && c.name !== d.target && !c.ignore && !c.date);

/** 率をグループごとに比べる。日ごとのばらつきが大きいデータで差を言いすぎないよう、行どうしのばらつきで割り引く */
export function byRatio(d, q) {
  const cols = groupCols(d), out = [];
  for (const c of cols) {
    const g = new Map();
    for (const r of d.rows) {
      const n = q.n(r);
      if (r[c.name] == null || !(n > 0)) continue;
      let x = g.get(r[c.name]);
      if (!x) g.set(r[c.name], (x = { v: r[c.name], n: 0, k: 0, rows: [] }));
      const k = q.k(r); x.n += n; x.k += k; x.rows.push([n, k]);
    }
    const gs = [...g.values()].filter((x) => x.rows.length >= 3), t = chi2Rates(gs);
    if (!t) continue;
    let within = 0, df = 0;
    for (const x of gs) { const p = x.k / x.n; df += x.rows.length - 1; if (p > 0 && p < 1) for (const [n, k] of x.rows) within += (k - n * p) ** 2 / (n * p * (1 - p)); }
    const F = t.x2 / t.df / Math.max(1, within / df), p = betaI(df / 2, t.df / 2, df / (df + t.df * F));
    if (p >= ALPHA / cols.length) continue;
    const rate = (x) => x.k / x.n;
    const hi = gs.reduce((a, b) => (rate(b) > rate(a) ? b : a)), lo = gs.reduce((a, b) => (rate(b) < rate(a) ? b : a));
    if (rate(hi) < rate(lo) * 1.25) continue; // 件数が多いだけで意味の小さい差は出さない
    const all = gs.reduce((a, x) => a + x.k, 0) / gs.reduce((a, x) => a + x.n, 0);
    out.push({ kind: "rate", col: c.name, groups: gs.map(({ v, n, k }) => ({ v, n, k })), heads: [q.dens.join("＋"), q.num, q.name], p, icon: "🎯", score: 5 + Math.min(0.9, rate(hi) - rate(lo)),
      short: `${c.name}：${hi.v} の${q.name}が ${pct(rate(hi))} と最も高い（全体 ${pct(all)}）`,
      text: `<b>${esc(c.name)}</b> によって${esc(q.name)}（${esc(q.how)}）が違います。最も高いのは <b>${esc(hi.v)}：${pct(rate(hi))}</b>、最も低いのは ${esc(lo.v)}：${pct(rate(lo))}。偶然では説明しにくい差です。`,
      act: { label: "グラフで見る", type: "barchart", params: { x: c.name, fn: "share", group: "", kind: "bar", sort: "desc", stack: false, showValues: true } } });
  }
  return out;
}

/* ---------- いつから変わったか ---------- */
const MIN_PERIODS = 8, MIN_SIDE = 3;
const dayKey = (s) => (/^\d{4}-\d\d-\d\d./.test(s) ? s.slice(0, 10) : s); // 時刻つきは日ごとに
export const dateJa = (s) => { const m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(s); return m ? `${m[1]}年${+m[2]}月${m[3] ? `${+m[3]}日` : ""}` : s; };

/** 期間ごとの {t, n, s}（s÷n がその期間の値）から、段で変わったといちばん言える境目を 1 つ探す */
export function changePoint(ps, isRate) {
  const T = ps.length;
  if (T < MIN_PERIODS) return null;
  let N = 0, S = 0, Q = 0;
  for (const x of ps) { N += x.n; S += x.s; Q += x.s ** 2 / x.n; }
  const tot = Q - S ** 2 / N, p0 = S / N;
  if (isRate && (S < 10 || !(p0 < 1))) return null;
  let n = 0, s = 0, best = null;
  for (let i = 1; i <= T - MIN_SIDE; i++) {
    n += ps[i - 1].n; s += ps[i - 1].s;
    if (i < MIN_SIDE || (isRate && Math.min(n, N - n) * Math.min(p0, 1 - p0) < 5)) continue;
    const a = s / n, b = (S - s) / (N - n), sb = (n * (N - n) / N) * (a - b) ** 2;
    if (!best || sb > best.sb) best = { i, sb, a, b, na: n, nb: N - n };
  }
  if (!best || !(best.sb > 0)) return null;
  // 境目を選んだぶんは、境目の候補の数だけ基準を厳しくする。率は、件数から決まる偶然のばらつきを下回らせない
  const df = T - 2, s2 = Math.max((tot - best.sb) / df, isRate ? p0 * (1 - p0) : tot * 1e-9), F = best.sb / s2;
  best.p = Math.min(1, betaI(df / 2, 0.5, df / (df + F)) * (T - 2 * MIN_SIDE + 1));
  best.es = Math.abs(best.a - best.b) / Math.sqrt((s2 * T) / N); // 期間ごとのばらつきの何倍動いたか
  best.at = ps[best.i].t;
  best.long = Date.parse(ps.at(-1).t) - Date.parse(ps[0].t) > 180 * 864e5; // 半年を超えるデータは、季節の影響も疑う
  // 段ではなく、なだらかに動き続けているか：直線の方がよく当てはまれば「傾向」とし、前半と後半の値を示す
  let mt = 0, xx = 0, xy = 0;
  ps.forEach((x, i) => { mt += (i * x.n) / N; });
  ps.forEach((x, i) => { xx += x.n * (i - mt) ** 2; xy += (i - mt) * x.s; });
  best.trend = xy ** 2 / xx > best.sb;
  if (best.trend) {
    const h = Math.ceil(T / 2), sum = (a, k) => a.reduce((v, x) => v + x[k], 0), A = ps.slice(0, h), B = ps.slice(h);
    best.at = B[0].t; best.a = sum(A, "s") / sum(A, "n"); best.b = sum(B, "s") / sum(B, "n");
  }
  return best;
}

/** 物差し q（k÷n）が変わった時期。1 つのグループだけで起きていれば、そのグループを名指しする */
function findChange(d, date, q, isRate, tests) {
  const cols = groupCols(d).map((c) => ({ c, g: new Map() })), all = new Map();
  const add = (m, t, n, k) => { const x = m.get(t); if (x) { x.n += n; x.s += k; } else m.set(t, { t, n, s: k }); };
  for (const r of d.rows) {
    const n = r[date] == null ? null : q.n(r);
    if (!(n > 0)) continue;
    const t = dayKey(String(r[date])), k = q.k(r);
    add(all, t, n, k);
    for (const x of cols) { const v = r[x.c.name]; if (v == null || x.g === null) continue; let m = x.g.get(v); if (!m) { if (x.g.size >= 20) { x.g = null; continue; } x.g.set(v, (m = new Map())); } add(m, t, n, k); }
  }
  const sorted = (m) => [...m.values()].sort((a, b) => (a.t < b.t ? -1 : 1));
  const series = [{ m: all }, ...cols.flatMap((x) => (x.g?.size > 1 ? [...x.g].map(([v, m]) => ({ col: x.c.name, v, m })) : []))];
  const big = (x) => x && (isRate ? Math.max(x.a, x.b) >= 1.5 * Math.min(x.a, x.b) || Math.abs(x.a - x.b) >= 0.05 : x.es >= 1);
  for (const x of series) { x.cp = changePoint(sorted(x.m), isRate); x.ok = big(x.cp) && x.cp.p < ALPHA / series.length / tests; }
  const only = series.filter((x) => x.col && x.ok).sort((a, b) => a.cp.p - b.cp.p || b.cp.es - a.cp.es).find((x) => {
    let na = 0, sa = 0, nb = 0, sb = 0; // 残りのグループが同じ時期に同じくらい動いていれば、そのグループの話ではない
    for (const y of all.values()) { const z = x.m.get(y.t), n = y.n - (z?.n || 0), s = y.s - (z?.s || 0); if (y.t < x.cp.at) { na += n; sa += s; } else { nb += n; sb += s; } }
    return na > 0 && nb > 0 && Math.abs(sb / nb - sa / na) < 0.5 * Math.abs(x.cp.b - x.cp.a);
  });
  return only || (series[0].ok ? series[0] : null);
}

/** 気づき「いつから変わったか」。0 件か 1 件 */
export function byTime(d) {
  const date = d.columns.find((c) => c.date && c.name !== d.target)?.name;
  if (!date) return [];
  const share = shareOf(d), t = d.columns.find((c) => c.name === d.target);
  if (!share && t && t.type !== "num") return [];
  const mean = (c) => ({ name: c, col: c, n: (r) => (isNum(r[c]) ? 1 : null), k: (r) => r[c] });
  const qs = share ? [share] : t ? [mean(t.name)] : d.columns.filter((c) => c.type === "num" && !c.ignore && !/^(no\.?|id|year|month|day|年度?|月|日|週|曜日)$/i.test(c.name)).slice(0, 6).map((c) => mean(c.name));
  const hit = qs.map((q) => ({ q, x: findChange(d, date, q, !!share, qs.length) })).filter((h) => h.x).sort((a, b) => a.x.cp.p - b.x.cp.p || b.x.cp.es - a.x.cp.es)[0];
  if (!hit) return [];
  const { q, x } = hit, { a, b, at, p } = x.cp, val = share ? pct : fmt, up = b > a;
  const who = x.col ? (String(x.v).includes(x.col) ? String(x.v) : `${x.col} ${x.v}`) : "全体", what = share ? q.name : `「${q.name}」の平均`, when = `${dateJa(at)}ごろから`;
  const trend = x.cp.trend;
  return [{ kind: "change", col: x.col || date, date, group: x.col || "", y: q.col || "", fn: share ? "share" : "mean", measure: q.name, p, icon: "📅", score: 7,
    short: `${who} の${what}${trend ? `は${up ? "上がる" : "下がる"}傾向（前半 ${val(a)} → 後半 ${val(b)}）` : `が ${when}${up ? "上がった" : "下がった"}（${val(a)} → ${val(b)}）`}`,
    text: trend ? `<b>${esc(who)}</b> の${esc(what)}は、期間を通して<b>${up ? "上がる" : "下がる"}傾向</b>です（前半 ${val(a)} → 後半 ${val(b)}）。` : `<b>${esc(who)}</b> の${esc(what)}が、<b>${esc(when)}${up ? "上がって" : "下がって"}</b>います（それまで ${val(a)} → その後 ${val(b)}）。その時期に変えたこと・起きたこと${x.cp.long ? "や、季節の影響" : ""}を確かめてみてください。`,
    act: { label: "推移を見る", type: "barchart", params: { x: date, fn: share ? "share" : "mean", y: q.col || "", group: x.col || "", kind: "line", sort: "label", stack: false, showValues: false } } }];
}
