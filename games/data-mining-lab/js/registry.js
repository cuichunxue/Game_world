// registry.js — ウィジェット定義のレジストリとポートの型
// ウィジェット定義: { type, name, category, icon, desc, inputs, outputs, params, run(inputs, params, node, ctx), renderPanel(el, api) }

export const CATEGORIES = [
  { id: "data", label: "データ", color: "#f59e0b" },
  { id: "prep", label: "前処理", color: "#14b8a6" },
  { id: "agg", label: "集計", color: "#0ea5e9" },
  { id: "viz", label: "可視化", color: "#ec4899" },
  { id: "model", label: "モデル", color: "#6366f1" },
  { id: "eval", label: "評価", color: "#10b981" },
  { id: "explore", label: "探索", color: "#f43f5e" },
];

// WF-04 ポートの型。形と線種でも区別する（アクセシビリティ）
export const PORT_TYPES = {
  Data: { label: "Data", ja: "データ", color: "#3b82f6", shape: "circle", dash: "" },
  Model: { label: "Model", ja: "学習済みモデル", color: "#8b5cf6", shape: "diamond", dash: "10 5" },
  Predictions: { label: "Predictions", ja: "予測結果", color: "#10b981", shape: "square", dash: "3 4" },
  Selection: { label: "Selection", ja: "選んだデータ", color: "#f97316", shape: "triangle", dash: "12 4 3 4" },
};

const HINT = {
  Data: "File・サンプルデータ・前処理などの Data 出力からつなぎます。",
  Model: "kNN・決定木などのモデルの Model 出力からつなぎます。",
  Predictions: "Test & Score か Predictions の出力からつなぎます。",
  Selection: "グラフや表の Selection 出力（選んだデータ）からつなぎます。",
};

/** WF-04 型が合わない接続は禁止し、理由を返す */
export function canConnect(fromType, toType) {
  if (fromType === toType) return { ok: true };
  if (fromType === "Selection" && toType === "Data") return { ok: true }; // 選んだデータもデータとして使える
  const a = PORT_TYPES[fromType], b = PORT_TYPES[toType];
  return {
    ok: false,
    reason: `型が合いません：「${a.label}（${a.ja}）」は「${b.label}（${b.ja}）」の入力につなげません。${HINT[toType]}`,
  };
}

const registry = new Map();
export function register(def) {
  def.inputs ||= [];
  def.outputs ||= [];
  def.params ||= {};
  registry.set(def.type, def);
}
export const getDef = (type) => registry.get(type);
export const allDefs = () => [...registry.values()];

/** 実行時のユーザー向けエラー（日本語でわかりやすく表示する） */
export class UserError extends Error { name = "UserError"; }
