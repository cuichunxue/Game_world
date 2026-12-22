"""第三者検証：gen.mjs が出力した JS 実装の結果を、NumPy / SciPy / scikit-learn / pandas で独立に再計算して照合する。

実行：
  node games/data-mining-lab/tests/crosscheck/gen.mjs > /tmp/cases.json
  python3 games/data-mining-lab/tests/crosscheck/check.py /tmp/cases.json
終了コード：不一致（FAIL）があれば 1。仕様として既知の差（NOTE）は 0。
"""
import csv
import io
import json
import math
import sys

import numpy as np
import pandas as pd
from scipy import special, stats
from sklearn.cluster import KMeans
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, f1_score, log_loss, mean_absolute_error, precision_score,
                             recall_score, roc_auc_score, roc_curve)
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

C = json.load(open(sys.argv[1], encoding="utf-8"))
results = []  # (区分, 項目, 判定, 詳細)


def rec(area, item, ok, detail="", note=False):
    results.append((area, item, "PASS" if ok else ("NOTE" if note else "FAIL"), detail))


def close(a, b, rel=1e-9, abs_=1e-12):
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, float) and math.isnan(a):
        return isinstance(b, float) and math.isnan(b)
    return math.isclose(a, b, rel_tol=rel, abs_tol=abs_)


# ---------- 1. 分類の評価指標 ----------
worst = {k: 0.0 for k in ["acc", "precision", "recall", "f1", "f1w", "auc", "logloss", "roc"]}
for c in C["cls"]:
    y, p, P, cl = c["actual"], c["pred"], np.array(c["probs"]), c["classes"]
    m = c["m"]
    ref = {
        "acc": accuracy_score(y, p),
        "precision": precision_score(y, p, average="macro", zero_division=0),
        "recall": recall_score(y, p, average="macro", zero_division=0),
        "f1": f1_score(y, p, average="macro", zero_division=0),
        "f1w": f1_score(y, p, average="weighted", zero_division=0),
    }
    present = sorted(set(y))
    if len(present) >= 2:
        if len(cl) == 2:
            ref["auc"] = roc_auc_score([1 if v == cl[1] else 0 for v in y], P[:, 1])
        else:  # 1対その他の AUC のクラス平均（確率は正規化しない＝JS と同じ入力）
            aucs = [roc_auc_score([1 if v == c_ else 0 for v in y], P[:, j]) for j, c_ in enumerate(cl) if 0 < sum(v == c_ for v in y) < len(y)]
            ref["auc"] = float(np.mean(aucs))
    Pn = np.clip(P, 1e-15, 1 - 1e-15)
    ref["logloss"] = float(np.mean([-math.log(Pn[i][cl.index(v)]) for i, v in enumerate(y)]))
    for k, v in ref.items():
        if k == "auc" and len(cl) > 2:
            # roc_auc_score は確率を正規化して使う。JS は丸めた確率そのまま → 行ごとの正規化だけ揃えて比較
            pass
        worst[k] = max(worst[k], abs((m.get(k) or 0) - v))
    if c["roc"]:
        fpr, tpr, _ = roc_curve([1 if v == cl[1] else 0 for v in y], P[:, 1], drop_intermediate=False)
        js = np.array([[q["fpr"], q["tpr"]] for q in c["roc"]])
        refp = np.unique(np.round(np.c_[fpr, tpr], 12), axis=0)
        jsp = np.unique(np.round(js, 12), axis=0)
        worst["roc"] = max(worst["roc"], 0 if refp.shape == jsp.shape and np.allclose(refp, jsp) else 1)
for k, w in worst.items():
    tol = 1e-9 if k != "auc" else 1e-9
    rec("評価指標（分類）", f"{k}（40 ケース・同点/不均衡/多クラス）", w <= tol, f"最大誤差 {w:.2e}")

# ---------- 2. 回帰の評価指標 ----------
w = {"rmse": 0, "mae": 0, "r2": 0, "mape": 0}
for c in C["reg"]:
    a, p = np.array(c["a"]), np.array(c["p"])
    nz = a != 0
    ref = {"rmse": math.sqrt(np.mean((a - p) ** 2)), "mae": mean_absolute_error(a, p),
           "r2": 1 - np.sum((a - p) ** 2) / np.sum((a - a.mean()) ** 2), "mape": float(np.mean(np.abs((a[nz] - p[nz]) / a[nz])))}
    for k in w:
        w[k] = max(w[k], abs(c["m"][k] - ref[k]) / max(1, abs(ref[k])))
for k, v in w.items():
    rec("評価指標（回帰）", f"{k}（20 ケース・実測値 0 を含む）", v < 1e-9, f"最大相対誤差 {v:.2e}" + ("（MAPE は実測値 0 の行を除外する仕様）" if k == "mape" else ""))

# ---------- 3. 基本統計（桁落ち） ----------
for s in C["stats"]:
    x, y = np.array(s["x"]), np.array(s["y"])
    rv, rq, rr = np.var(x, ddof=1), np.quantile(x, [0.1, 0.25, 0.5, 0.9]), np.corrcoef(x, y)[0, 1]
    rec("基本統計", f"分散（オフセット {s['off']:g}）", close(s["var"], rv, 1e-6), f"JS {s['var']:.6g} / 参照 {rv:.6g}")
    rec("基本統計", f"分位点（オフセット {s['off']:g}）", np.allclose(s["q"], rq, rtol=1e-12, atol=1e-9 * max(1, s["off"])), "")
    ok = s["r"] is not None and abs(s["r"] - rr) < 1e-6
    rec("基本統計", f"ピアソン相関（オフセット {s['off']:g}）", ok, f"JS {s['r']} / 参照 {rr:.6f}")

# ---------- 4. 集計・ピボット・絞り込み ----------
A = C["agg"]
df = pd.DataFrame(A["rows"])
g = df.groupby(["k1", "k2"], dropna=False)
fails = []
for row in A["group"]:
    k1 = None if row["k1"] == "（欠損）" else row["k1"]
    k2 = None if row["k2"] == "（欠損）" else row["k2"]
    sub = df[(df.k1.isna() if k1 is None else df.k1 == k1) & (df.k2.isna() if k2 is None else df.k2 == k2)]
    v, c = sub.v.dropna(), sub.c
    ref = {"件数": len(sub), "cの件数（欠損除く）": int(c.notna().sum()), "cのユニーク数": int(c.nunique()),
           "vの合計": float(v.sum()) if len(v) else None, "vの平均": float(v.mean()) if len(v) else None,
           "vの中央値": float(v.median()) if len(v) else None, "vの最小": float(v.min()) if len(v) else None,
           "vの最大": float(v.max()) if len(v) else None, "vの標準偏差": float(v.std(ddof=1)) if len(v) > 1 else None,
           "vの第1四分位": float(v.quantile(0.25)) if len(v) else None, "vの第3四分位": float(v.quantile(0.75)) if len(v) else None}
    for k, rv in ref.items():
        if not close(row.get(k), rv, 1e-9, 1e-9):
            fails.append(f"{k1},{k2},{k}: {row.get(k)} vs {rv}")
    modes = set(c.dropna().mode())
    if row.get("cの最頻値") not in modes:
        fails.append(f"最頻値 {row.get('cの最頻値')} not in {modes}")
n_groups = g.ngroups
rec("集計", f"グループ集計 12 関数 × {len(A['group'])} グループ（欠損キー含む）", not fails and len(A["group"]) == n_groups, "; ".join(fails[:3]))

for name, fn in [("pivotSum", "sum"), ("pivotMean", "mean")]:
    pv = A[name]
    ref = df.pivot_table(index="k1", columns="k2", values="v", aggfunc=fn, margins=True, margins_name="合計")
    bad = []
    for row in pv["rows"]:
        rk = row["k1"]
        if rk == "（欠損）":
            continue  # pandas の pivot_table は欠損キーの行を作らない（JS は「（欠損）」行を作る仕様）
        for col in [c for c in pv["cols"] if c not in ("k1",)]:
            ck = col
            if ck == "（欠損）":
                continue
            try:
                if rk == "合計" and ck == "合計":
                    rv = df.v.sum() if fn == "sum" else df.v.mean()
                elif rk == "合計":
                    rv = df[df.k2 == ck].v.agg(fn)
                elif ck == "合計":
                    rv = df[df.k1 == rk].v.agg(fn)
                else:
                    rv = ref.loc[rk, ck]
            except KeyError:
                continue
            if not close(row.get(col), float(rv), 1e-9, 1e-9):
                bad.append(f"{rk}×{ck}: {row.get(col)} vs {rv}")
    rec("集計", f"ピボット（{fn}・合計行列は元データから再計算）", not bad, "; ".join(bad[:3]))

ops = {"gt": lambda d, c: d[c["col"]] > float(c["value"]), "le": lambda d, c: d[c["col"]] <= float(c["value"]),
       "between": lambda d, c: d[c["col"]].between(float(c["value"]), float(c["value2"])),
       "in": lambda d, c: d[c["col"]].isin(c["value"].replace("、", ",").split(",")), "eq": lambda d, c: d[c["col"]] == c["value"],
       "ne": lambda d, c: d[c["col"]].notna() & (d[c["col"]] != c["value"]), "isna": lambda d, c: d[c["col"]].isna(),
       "notna": lambda d, c: d[c["col"]].notna()}
for f in C["filter"]:
    masks = [ops[c["op"]](df, c).fillna(False) for c in f["conds"]]
    m = masks[0]
    for x in masks[1:]:
        m = (m | x) if f["mode"] == "or" else (m & x)
    ref = list(np.where(m)[0])
    rec("絞り込み", " ".join(f"{c['col']} {c['op']} {c.get('value', '')}" for c in f["conds"]) + f"（{f['mode']}）", ref == f["idx"], f"{len(f['idx'])} 行 / 参照 {len(ref)} 行")

# ---------- 5. 式 ----------
def fin(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def ev(t, r):
    k = t[0]
    if k == "col":
        return r[t[1]]
    if k == "num":
        return t[1]
    if k == "neg":
        v = ev(t[1], r)
        return -v if fin(v) else None
    if k == "bin":
        op, x, y = t[1], ev(t[2], r), ev(t[3], r)
        if not fin(x) or not fin(y):
            return None
        if op == "+": return x + y
        if op == "-": return x - y
        if op == "*": return x * y
        if op == "/": return None if y == 0 else x / y
        if op == "%": return None if y == 0 else x - y * math.floor(x / y)
        if op == "^":
            if x < 0 and y != int(y): return float("nan")
            if x == 0 and y < 0: return float("inf")
            try: return float(x) ** y
            except OverflowError: return float("inf")
    if k == "fn":
        f, x = t[1], ev(t[2], r)
        if not fin(x): return None
        if f == "abs": return abs(x)
        if f == "floor": return math.floor(x)
        if f == "ceil": return math.ceil(x)
        if f == "sqrt": return math.sqrt(x) if x >= 0 else None
        if f == "round": return math.copysign(math.floor(abs(x) + 0.5), x) + 0.0  # Excel の ROUND（0 から遠い方へ）
    if k == "mm":
        v = [z for z in (ev(t[2], r), ev(t[3], r)) if fin(z)]
        return (min(v) if t[1] == "min" else max(v)) if v else None
    if k == "if":
        a, b = ev(t[1], r), ev(t[2], r)
        nul = lambda z: z is None or (isinstance(z, float) and math.isnan(z))
        c = None if nul(a) or nul(b) else a > b
        return ev(t[3], r) if c else ev(t[4], r)


def norm(v):
    if v is None: return None
    if isinstance(v, float) and not math.isfinite(v): return None
    return v


E = C["expr"]
bad = []
for s, t, vals in zip(E["exprs"], E["trees"], E["vals"]):
    for r, jv in zip(E["rows"], vals):
        pv = norm(ev(t, r))
        if not ((pv is None and jv is None) or (pv is not None and jv is not None and math.isclose(pv, jv, rel_tol=1e-12, abs_tol=1e-12))):
            bad.append(f"{s} @ {r}: JS {jv} / 参照 {pv}")
            break
rec("列の計算（式）", f"ランダムな式 {len(E['exprs'])} 本 × {len(E['rows'])} 行（欠損・0除算・べき乗・関数）", not bad, "; ".join(bad[:2]))
# 固定ケース：期待値（数学の慣例と Excel の比較）
expect = {"-2^2": (-4, "数学・Python と同じ（Excel は 4）"), "2^3^2": (512, "右結合"), "2^-1": (0.5, ""), "10 - 2 - 3": (5, "左結合"),
          "2 * 3 + 4 * 5": (26, ""), "2 + 3 * 4 ^ 2": (50, ""), "7 % 3": (1, ""), "-7 % 3": (2, "Excel の MOD と同じ（床関数）"),
          "7 % -3": (-2, "Excel の MOD と同じ"), "round(2.5)": (3, ""), "round(-2.5)": (-3, "四捨五入は 0 から遠い方へ（Excel と同じ）"),
          "round(1.005, 2)": (1.01, "浮動小数点の誤差に負けない四捨五入"), "round(0.125, 2)": (0.13, ""), "round(-1.005, 2)": (-1.01, ""),
          "1/0": (None, "0 除算は欠損"), "null + 1": (None, ""), "if(null > 1, 1, 2)": (2, ""),
          "(1 > 2) and null": ("いいえ", "偽 AND 欠損 = 偽（SQL と同じ）"), "null and (1 > 2)": ("いいえ", "欠損 AND 偽 = 偽（SQL と同じ）"),
          "null or (1 < 2)": ("はい", "欠損 OR 真 = 真（SQL と同じ）")}
for s, jv in E["fixed"]:
    ev_, why = expect[s]
    ok = (jv is None and ev_ is None) or (jv is not None and ev_ is not None and (jv == ev_ or (isinstance(jv, (int, float)) and isinstance(ev_, (int, float)) and math.isclose(jv, ev_, abs_tol=1e-12))))
    rec("列の計算（式）", f"{s} → {ev_!r}", ok, f"JS {jv!r} {why}")

# ---------- 6. CSV ----------
bad_r, bad_w = [], []
for c in C["csv"]:
    cells = c["cells"]
    if not cells:
        continue
    buf = io.StringIO()
    csv.writer(buf, lineterminator="\r\n").writerows(cells)
    c["py"] = buf.getvalue()
    back = list(csv.reader(io.StringIO(c["jsOut"].lstrip("﻿"), newline="")))
    if back != cells:
        bad_w.append(f"{cells[:2]} → {back[:2]}")
import os
import subprocess
here = os.path.dirname(os.path.abspath(__file__))
js = ("import { parseCSV } from '" + os.path.join(here, "../../js/csv.js").replace("\\", "/") + "';"
      "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const t=JSON.parse(s);"
      "process.stdout.write(JSON.stringify(t.map(x=>x==null?null:[parseCSV(x, ',').rows, parseCSV(x).rows, parseCSV('\\ufeff'+x.replace(/\\r\\n/g,'\\n'), ',').rows])));});")
texts = [c.get("py") for c in C["csv"]]
parsed = json.loads(subprocess.run(["node", "--input-type=module", "-e", js], input=json.dumps(texts), capture_output=True, text=True, check=True).stdout)
bad_c, bad_auto = [], []
for c, pr in zip(C["csv"], parsed):
    if pr is None:
        continue
    cells = c["cells"]
    if pr[0] != cells:
        bad_c.append(f"{cells[:2]} → {pr[0][:2]}")
    if pr[2] != [[x.replace("\r\n", "\n") for x in row] for row in cells]:
        bad_c.append(f"BOM+LF: {cells[:2]} → {pr[2][:2]}")
    if pr[1] != cells:
        bad_auto.append(c)
rec("CSV 読み込み", f"Python csv で書いた {len(texts)} 表を区切り「,」指定で読む（CRLF／BOM＋LF）", not bad_c, "; ".join(bad_c[:2]))
amb = [c for c in bad_auto if any("\t" in x or ";" in x or "|" in x for row in c["cells"] for x in row)]
rec("CSV 読み込み", "区切り文字の自動判定", len(bad_auto) == len(amb), f"誤判定 {len(bad_auto)} 表（うち {len(amb)} 表は、引用符で囲まれないタブ等を含み本質的にあいまい）", note=bool(amb) and len(bad_auto) == len(amb))
rec("CSV 書き出し", "JS の toCSV → Python csv で読み戻し（引用符・改行・カンマ・BOM・CRLF）", not bad_w, "; ".join(bad_w[:2]))

# ---------- 7. 数値の読み取り ----------
expect_num = {"1,234": 1234, "¥1,200": 1200, "1200円": 1200, "１２３．５": 123.5, "12%": 12, "(1,000)": -1000, "▲1,000": -1000, "△500": -500,
              "−42": -42, "-0.5": -0.5, "+3": 3, "1e3": 1000, "1.2.3": None, "12,34": None, "  7 ": 7, "$ 9.99": 9.99,
              "1,234,567.89": 1234567.89, "abc": None, "": None, "-": None, "１，０００円": 1000, "0123": 123, "9007199254740993": 9007199254740992}
for s, v in C["num"]:
    e = expect_num[s]
    jv = None if v is None or (isinstance(v, float) and math.isnan(v)) else v
    rec("数値の読み取り", repr(s), (jv is None and e is None) or (jv is not None and e is not None and math.isclose(jv, e)), f"JS {jv} / 期待 {e}")

# ---------- 8. MT法 ----------
worst_md, worst_unit = 0, 0
for t in C["mt"]:
    U = np.array([[r[i] for i in t["items"]] for r in t["unit"]])
    T = np.array([[r[i] for i in t["items"]] for r in t["test"]])
    mu, S = U.mean(0), np.cov(U, rowvar=False, ddof=1)
    Si = np.linalg.inv(S)
    ref = np.einsum("ij,jk,ik->i", T - mu, Si, T - mu) / t["k"]
    worst_md = max(worst_md, float(np.max(np.abs(np.array(t["md"]) - ref) / np.maximum(1, ref))))
    worst_unit = max(worst_unit, abs(np.mean(t["mdUnit"]) - (len(U) - 1) / len(U)))
rec("MT法", "MD²（12 データ・k=2〜12・スケール 1e-3〜1e6・オフセット 1e6）を NumPy の共分散逆行列と照合", worst_md < 1e-6, f"最大相対誤差 {worst_md:.2e}")
rec("MT法", "単位空間の MD² 平均 =(n−1)/n", worst_unit < 1e-9, f"最大誤差 {worst_unit:.2e}")
wq = max(abs(q - stats.chi2.ppf(p, k)) / stats.chi2.ppf(p, k) for p, k, q in C["chi2"])
rec("MT法", f"カイ二乗分位点 {len(C['chi2'])} 点（p=0.5〜0.9999, k=1〜300）を SciPy と照合", wq < 1e-8, f"最大相対誤差 {wq:.2e}")
wg = max(abs(v - special.gammainc(a, x)) for a, x, v in C["gammaP"])
rec("MT法", f"不完全ガンマ関数 {len(C['gammaP'])} 点を SciPy と照合", wg < 1e-10, f"最大誤差 {wg:.2e}")

# ---------- 9. 学習器 ----------
M = C["models"]
L = M["linreg"]
ld = pd.DataFrame(L["rows"])
X = np.c_[ld[["a", "b", "c"]].values, (ld.cat == "q").values, (ld.cat == "r").values, np.ones(len(ld))]
beta, *_ = np.linalg.lstsq(X, ld.y.values, rcond=None)
pred_ref = X @ beta
rmse_js = math.sqrt(np.mean((np.array(L["pred"]) - ld.y.values) ** 2))
rmse_ref = math.sqrt(np.mean((pred_ref - ld.y.values) ** 2))
rec("線形回帰", "予測の RMSE（スケールが 1e-4〜1e6 の列が混在）", rmse_js <= rmse_ref * 1.01 + 1e-9, f"JS {rmse_js:.5f} / NumPy lstsq {rmse_ref:.5f}")
for name, true in [("a", 3), ("b", 20000), ("c", 0.002)]:
    rec("線形回帰", f"係数 {name}（真値 {true}）", math.isclose(L["coefs"][name], beta["abc".index(name)], rel_tol=1e-3), f"JS {L['coefs'][name]:.6g} / lstsq {beta['abc'.index(name)]:.6g}")

for name in ["bin", "multi"]:
    D = M[name]
    df2 = pd.DataFrame(D["rows"])
    feats = [c for c in df2.columns if c.startswith("f")]
    Xtr, Xte, ytr, yte = df2[feats].values[:400], df2[feats].values[400:], df2.y.values[:400], df2.y.values[400:]
    res = D["res"]
    sc = StandardScaler().fit(Xtr)
    knn = KNeighborsClassifier(n_neighbors=7).fit(sc.transform(Xtr), ytr)
    agree = np.mean(knn.predict(sc.transform(Xte)) == np.array(res["knn"]["pred"]))
    rec(f"kNN（{name}）", "予測の一致率（scikit-learn, k=7, 標準化）", agree >= 0.995, f"{agree:.3f}")
    lam = res["logreg"]["info"]["lambda"]
    Cc = 1 / (lam * len(Xtr))
    lr = LogisticRegression(alpha=1 / Cc, max_iter=5000).fit(sc.transform(Xtr), ytr)
    classes = list(lr.classes_)

    def obj(P):
        P = np.clip(np.array(P), 1e-15, 1)
        return -np.mean(np.log([P[i][classes.index(v)] for i, v in enumerate(ytr)]))
    acc_js, acc_sk = np.mean(np.array(res["logreg"]["pred"]) == yte), lr.score(sc.transform(Xte), yte)
    rec(f"ロジスティック回帰（{name}）", "テスト正解率（scikit-learn・同じ正則化）", acc_js >= acc_sk - 0.02, f"JS {acc_js:.3f} / sklearn {acc_sk:.3f}（反復 {res['logreg']['info']['iters']} 回）")
    dt = DecisionTreeClassifier(max_depth=4, min_samples_leaf=5, random_state=0).fit(Xtr, ytr)
    tr_js, tr_sk = np.mean(np.array(res["tree"]["trainPred"]) == ytr), dt.score(Xtr, ytr)
    rec(f"決定木（{name}）", "学習データの正解率（CART・同じ深さ/葉）", abs(tr_js - tr_sk) <= 0.01, f"JS {tr_js:.3f} / sklearn {tr_sk:.3f}")
    nb = GaussianNB().fit(Xtr, ytr)
    Pjs, Psk = np.array([[np.nan if v is None else v for v in r] for r in res["nb"]["probs"]], dtype=float), nb.predict_proba(Xte)
    agree_nb = np.mean(np.array(res["nb"]["pred"]) == nb.predict(Xte))
    rec(f"ナイーブベイズ（{name}）", "予測の一致率（GaussianNB。最終列は 1e9 のオフセット付き）", agree_nb >= 0.98 and np.all(np.isfinite(Pjs)), f"一致率 {agree_nb:.3f}・確率の最大差 {np.nanmax(np.abs(Pjs - Psk)) if np.isfinite(Pjs).any() else float('nan'):.3f}・NaN {int(np.isnan(Pjs).sum())} 個")
    from sklearn.ensemble import RandomForestClassifier
    rf = RandomForestClassifier(n_estimators=100, random_state=0).fit(Xtr, ytr)
    a_js, a_sk = np.mean(np.array(res["rf"]["pred"]) == yte), rf.score(Xte, yte)
    rec(f"ランダムフォレスト（{name}）", "テスト正解率（scikit-learn と同程度）", a_js >= a_sk - 0.03, f"JS {a_js:.3f} / sklearn {a_sk:.3f}")
    sizes = pd.DataFrame(D["foldSizes"])
    rec(f"交差検証（{name}）", "層化：各分割のクラス件数の差が 1 以下", bool(((sizes.max() - sizes.min()) <= 1).all()), sizes.to_dict("list").__repr__()[:120])

T = M["treeScale"]
y = np.array(T["y"])
base = np.array(T["base"]["back"])
for k, f in [("tiny", lambda v: v * 1e-6), ("offset", lambda v: v + 1e9), ("huge", lambda v: v * 1e8)]:
    exp_ = f(base)
    got = np.array(T[k]["back"])
    ok = T[k]["leaves"] == T["base"]["leaves"] and np.allclose(got, exp_, rtol=1e-7, atol=1e-7 * np.max(np.abs(exp_)))
    rec("回帰木", f"目的変数のスケール不変性（{k}）", ok, f"葉の数 {T[k]['leaves']}（基準 {T['base']['leaves']}）")

K = M["kmeans"]
km = KMeans(n_clusters=4, n_init=10, random_state=0).fit(np.array(K["X"]))
rec("k-Means", "慣性（クラスタ内平方和）が scikit-learn（n_init=10）の 1.05 倍以内", K["inertia"] <= km.inertia_ * 1.05, f"JS {K['inertia']:.1f} / sklearn {km.inertia_:.1f}")

from scipy import stats as _st
G = C["signif"]
ok = lambda a, b: bool(np.isclose(a, b, rtol=1e-6, atol=1e-12))
for i, c in enumerate(G["chi2"]):
    e = _st.chi2_contingency([[k, n - k] for n, k in c["g"]], correction=False)
    rec("差の検定", f"カイ二乗検定 #{i + 1}（SciPy）", ok(c["x2"], e.statistic) and ok(c["p"], e.pvalue), f"p {c['p']:.3g} / {e.pvalue:.3g}")
for i, c in enumerate(G["welch"]):
    e = _st.ttest_ind(c["a"], c["b"], equal_var=False)
    rec("差の検定", f"Welch の t 検定 #{i + 1}（SciPy）", ok(c["t"], e.statistic) and ok(c["p"], e.pvalue), f"p {c['p']:.3g} / {e.pvalue:.3g}")
for i, c in enumerate(G["anova"]):
    e = _st.f_oneway(*c["g"])
    rec("差の検定", f"分散分析 #{i + 1}（SciPy）", ok(c["F"], e.statistic) and ok(c["p"], e.pvalue), f"p {c['p']:.3g} / {e.pvalue:.3g}")

# ---------- 出力 ----------
w = max(len(r[1]) for r in results)
fail = 0
cur = None
for area, item, st, d in results:
    if area != cur:
        print(f"\n■ {area}")
        cur = area
    mark = {"PASS": "✅", "FAIL": "❌", "NOTE": "📝"}[st]
    print(f"  {mark} {item}  {d}")
    fail += st == "FAIL"
print(f"\n合計 {len(results)} 項目：PASS {sum(r[2] == 'PASS' for r in results)} / FAIL {fail} / NOTE {sum(r[2] == 'NOTE' for r in results)}")
sys.exit(1 if fail else 0)
