// trial.js — 目的から始めるときの見本（架空の製造日報）。ツール一覧の貼り付け欄でも同じ見本を使う
// 6 月中旬からラインB だけ不良が増える。温度も同じころから高い。
export function dailyReportSample() {
  let s = 20260401;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const z = () => (rnd() + rnd() + rnd() + rnd() - 2) * 1.7;
  const out = ["日付\tライン\t担当\t温度\t生産数\t不良数"];
  for (let i = 0; i < 120; i++) {
    const d = new Date(Date.UTC(2026, 3, 1 + i));
    if (d.getUTCDay() === 0) continue;
    for (const line of ["A", "B", "C"]) {
      const bad = line === "B" && i >= 75;
      const n = Math.round(480 + z() * 25), rate = (bad ? 0.052 : 0.018) + z() * 0.004;
      out.push([d.toISOString().slice(0, 10).replace(/-/g, "/"), line, ["佐藤", "鈴木", "高橋", "田中"][Math.floor(rnd() * 4)], (182 + (bad ? 6 : 0) + z() * 1.6).toFixed(1), n, Math.max(0, Math.round(n * rate))].join("\t"));
    }
  }
  return out.join("\n");
}
