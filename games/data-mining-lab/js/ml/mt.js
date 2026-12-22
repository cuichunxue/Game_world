// ml/mt.js — MT法（マハラノビス・タグチ法）による異常検知。純粋関数のみ（テスト可能）
//  ・単位空間（正常データ）の平均・標準偏差・相関行列から、各行のマハラノビス距離 MD² を求める
//    MD² = zᵀ R⁻¹ z / k （k = 項目数。単位空間の平均が約 1 になる）
//  ・しきい値：MD²·k が自由度 k のカイ二乗分布に従うとみなした上側確率点（不完全ガンマ関数で厳密に計算）、または手入力
//  ・項目選択：2水準直交表（L4, L8, L16, L32, L64）で「項目を使う／使わない」を割り付け、
//    異常データの望大特性 SN 比 η = −10·log10( (1/m)·Σ 1/MD²ⱼ ) の要因効果（利得）を求める

/** 標準正規分布の分位点（Acklam の近似） */
export function normQuantile(p) {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** ln Γ(x)（Lanczos 近似） */
export function lnGamma(x) {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x, t = x + 5.5, s = 1.000000000190015;
  t -= (x + 0.5) * Math.log(t);
  for (const c of g) s += c / ++y;
  return -t + Math.log((2.5066282746310005 * s) / x);
}
/** 正則化された下側不完全ガンマ関数 P(a, x) */
export function gammaP(a, x) {
  if (x <= 0) return 0;
  const lg = lnGamma(a);
  if (x < a + 1) { // 級数展開
    let ap = a, sum = 1 / a, del = sum;
    for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-15) break; }
    return sum * Math.exp(-x + a * Math.log(x) - lg);
  }
  // 連分数（Lentz 法）
  let b = x + 1 - a, c = 1e300, d = 1 / b, hh = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    hh *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lg) * hh;
}

/** カイ二乗分布の分位点（不完全ガンマ関数を二分法で解く。Wilson–Hilferty 近似を初期値に使う） */
export function chi2Quantile(p, k) {
  if (p <= 0) return 0;
  const z = normQuantile(p), t = 2 / (9 * k);
  const guess = Math.max(1e-6, k * (1 - t + z * Math.sqrt(t)) ** 3);
  let lo = 0, hi = Math.max(guess * 2, k + 10);
  while (gammaP(k / 2, hi / 2) < p) hi *= 2;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (gammaP(k / 2, mid / 2) < p) lo = mid; else hi = mid;
    if (hi - lo < 1e-10 * Math.max(1, hi)) break;
  }
  return (lo + hi) / 2;
}

/** 正方行列の逆行列（部分ピボット付き Gauss–Jordan）。特異なら null */
export function invert(M) {
  const n = M.length, A = M.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-10) return null;
    [A[c], A[p]] = [A[p], A[c]];
    const piv = A[c][c];
    for (let j = 0; j < 2 * n; j++) A[c][j] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f) for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
    }
  }
  return A.map((r) => r.slice(n));
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * 単位空間を作る。
 * @param {object[]} unitRows 正常データの行
 * @param {string[]} items 使う数値列
 * @returns {{items, mean, sd, R, inv, k, n, dropped:string[], collinear:[string,string,number][], ridge:boolean}}
 */
export function fitMT(unitRows, items) {
  const n = unitRows.length;
  const dropped = [];
  const mean = [], sd = [], keep = [];
  for (const it of items) {
    let s = 0, c = 0;
    for (const r of unitRows) { const v = num(r[it]); if (v != null) { s += v; c++; } }
    const m = c ? s / c : 0;
    let q = 0;
    for (const r of unitRows) { const v = num(r[it]); if (v != null) q += (v - m) ** 2; }
    const sdv = c > 1 ? Math.sqrt(q / (c - 1)) : 0;
    if (!(sdv > 1e-12)) { dropped.push(it); continue; }
    keep.push(it); mean.push(m); sd.push(sdv);
  }
  const k = keep.length;
  if (!k) return { items: [], mean: [], sd: [], R: [], inv: [], k: 0, n, dropped, collinear: [], ridge: false };
  // 標準化（欠損は平均＝0 で埋める）
  const Z = unitRows.map((r) => keep.map((it, j) => { const v = num(r[it]); return v == null ? 0 : (v - mean[j]) / sd[j]; }));
  const R = Array.from({ length: k }, () => new Array(k).fill(0));
  for (const z of Z) for (let a = 0; a < k; a++) { const za = z[a]; if (!za) continue; for (let b = a; b < k; b++) R[a][b] += za * z[b]; }
  for (let a = 0; a < k; a++) for (let b = a; b < k; b++) { const v = R[a][b] / Math.max(1, n - 1); R[a][b] = v; R[b][a] = v; }
  const collinear = [];
  for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) if (Math.abs(R[a][b]) > 0.98) collinear.push([keep[a], keep[b], R[a][b]]);
  let inv = invert(R), ridge = false;
  if (!inv) { // 多重共線性：対角にわずかな値を足して逆行列を作る
    ridge = true;
    const lam = 1e-3;
    inv = invert(R.map((row, i) => row.map((v, j) => (i === j ? v + lam : v))));
  }
  return { items: keep, mean, sd, R, inv, k, n, dropped, collinear, ridge };
}

/** 標準化ベクトル z（欠損は 0） */
export function zOf(model, row) {
  return model.items.map((it, j) => { const v = num(row[it]); return v == null ? 0 : (v - model.mean[j]) / model.sd[j]; });
}

/** MD²（項目数で割った値） */
export function mdOf(model, row) {
  const { k, inv } = model;
  if (!k) return 0;
  const z = zOf(model, row);
  let s = 0;
  for (let a = 0; a < k; a++) { let t = 0; const ia = inv[a]; for (let b = 0; b < k; b++) t += ia[b] * z[b]; s += z[a] * t; }
  return Math.max(0, s / k);
}

/** 項目ごとの寄与（zᵢ·(R⁻¹z)ᵢ / k。合計が MD² になる） */
export function contributions(model, row) {
  const { k, inv } = model, z = zOf(model, row);
  return model.items.map((it, a) => {
    let t = 0;
    for (let b = 0; b < k; b++) t += inv[a][b] * z[b];
    return { item: it, z: z[a], contrib: (z[a] * t) / k };
  }).sort((x, y) => y.contrib - x.contrib);
}

/** 望大特性の SN 比（dB） */
export function snLarger(d2) {
  const v = d2.filter((x) => x > 0);
  if (!v.length) return -Infinity;
  return -10 * Math.log10(v.reduce((s, x) => s + 1 / x, 0) / v.length);
}

/** 2水準直交表 L_N（N = 2^m ≥ k+1）。runs[r][j] が true なら項目 j を「使う」（第1水準） */
export function orthogonalArray(k) {
  let m = 1;
  while (2 ** m < k + 1) m++;
  const N = 2 ** m, runs = [];
  const pop = (x) => { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; };
  for (let r = 0; r < N; r++) runs.push(Array.from({ length: k }, (_, j) => pop(r & (j + 1)) % 2 === 0));
  return { N, runs };
}

/**
 * 直交表と SN 比による項目選択。
 * @returns {{oa:{N}, gains:{item,gain,sn1,sn2}[], snAll:number, snBest:number, best:string[]}}
 */
export function itemSelection(unitRows, abnormalRows, items) {
  const base = fitMT(unitRows, items);
  const its = base.items, k = its.length;
  if (k < 2 || !abnormalRows.length) return null;
  const { N, runs } = orthogonalArray(k);
  const sn = runs.map((use) => {
    const sub = its.filter((_, j) => use[j]);
    if (!sub.length) return 0; // 項目なし＝情報なし（MD²≡1 → 0 dB）
    const m = fitMT(unitRows, sub);
    return snLarger(abnormalRows.map((r) => mdOf(m, r)));
  });
  const gains = its.map((item, j) => {
    const a = [], b = [];
    runs.forEach((use, r) => (use[j] ? a : b).push(sn[r]));
    const avg = (x) => x.reduce((s, v) => s + v, 0) / x.length;
    const sn1 = avg(a), sn2 = avg(b);
    return { item, gain: sn1 - sn2, sn1, sn2 };
  });
  const best = gains.filter((g) => g.gain > 0).map((g) => g.item);
  const snAll = snLarger(abnormalRows.map((r) => mdOf(base, r)));
  const bm = best.length ? fitMT(unitRows, best) : null;
  const snBest = bm ? snLarger(abnormalRows.map((r) => mdOf(bm, r))) : -Infinity;
  return { oa: { N }, gains, snAll, snBest, best };
}
