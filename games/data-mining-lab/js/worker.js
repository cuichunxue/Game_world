// worker.js — Web Worker：交差検証などの重い計算を別スレッドで実行し、画面を固まらせない
import { TASKS } from "./ml/tasks.js";

self.onmessage = (e) => {
  const { id, task, args } = e.data;
  try {
    if (!TASKS[task]) throw new Error("unknown task " + task);
    self.postMessage({ id, ok: true, result: TASKS[task](args) });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message, user: err.name === "MLError" });
  }
};
