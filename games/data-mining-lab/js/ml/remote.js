// ml/remote.js — Web Worker の呼び出し口。同じキーの古い依頼は新しい依頼で置き換える（計算の積み残しを防ぐ）
import { TASKS } from "./tasks.js";
import { MLError } from "./common.js";

let worker = null, broken = false, seq = 0, busy = null;
const queue = new Map(); // key → job（未着手のものだけ）

function getWorker() {
  if (worker || broken) return worker;
  try {
    worker = new Worker(new URL("../worker.js", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const job = busy;
      busy = null;
      if (job && job.id === e.data.id) {
        if (e.data.ok) job.resolve(e.data.result);
        else job.reject(e.data.user ? new MLError(e.data.error) : new Error(e.data.error));
      }
      pump();
    };
    worker.onerror = (e) => {
      // ファイルを直接開いたときなど Worker が使えない環境では、画面側で計算する
      e.preventDefault?.();
      broken = true; worker = null;
      const job = busy; busy = null;
      if (job) runLocal(job);
      pump();
    };
  } catch { broken = true; worker = null; }
  return worker;
}

export function stripData(d) {
  if (!d) return d;
  return { name: d.name, columns: d.columns.map((c) => ({ name: c.name, type: c.type, values: c.values, ignore: c.ignore })), rows: d.rows, target: d.target };
}
function runLocal(job) {
  try { job.resolve(TASKS[job.task](job.args)); } catch (e) { job.reject(e); }
}
function pump() {
  if (busy || !queue.size) return;
  const [key, job] = queue.entries().next().value;
  queue.delete(key);
  const w = getWorker();
  if (!w) { setTimeout(() => { runLocal(job); pump(); }); return; }
  busy = job;
  w.postMessage({ id: job.id, task: job.task, args: job.args });
}

/** 重い計算を Worker に依頼する */
export function runTask(key, task, args) {
  return new Promise((resolve, reject) => {
    const old = queue.get(key);
    if (old) old.reject(Object.assign(new Error("superseded"), { superseded: true }));
    queue.set(key, { id: ++seq, task, args, resolve, reject });
    pump();
  });
}
/** 交差検証 */
export function runCV(key, { kind, params, data, folds = 5, seed = 1 }) {
  return runTask(key, "cv", { kind, params, data: stripData(data), folds, seed });
}
