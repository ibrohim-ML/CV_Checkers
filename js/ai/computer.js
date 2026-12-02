// Kompyuter raqib bilan aloqa: worker.js ga pozitsiya yuboriladi, javob — yurish yozuvi ("c3-d4", "c3:e5").
// Worker warmup() yoki birinchi so'rovda yaratiladi. createWorker — testlarda soxta worker beriladi.

export const WORKER_URL = new URL("./worker.js", import.meta.url);
export const ENGINE_TIMEOUT_MS = 10000;

export function createComputer({
  createWorker = () => new Worker(WORKER_URL, { type: "module" }),
  timeoutMs = ENGINE_TIMEOUT_MS
} = {}) {
  let worker = null;
  let seq = 0;
  const pending = new Map(); // id -> { resolve, reject, timer }

  function settleAll(fn) {
    const list = [...pending.values()];
    pending.clear();
    list.forEach((p) => {
      clearTimeout(p.timer);
      fn(p);
    });
  }

  function stopWorker() {
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      if (worker.terminate) worker.terminate();
    }
    worker = null;
  }

  function start() {
    if (worker) return worker;
    worker = createWorker();
    worker.onmessage = (e) => {
      const d = (e && e.data) || {};
      const p = pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      clearTimeout(p.timer);
      if (d.error) p.reject(new Error("Kompyuter xatosi: " + d.error));
      else p.resolve(d.id === seq ? d.move : null);
    };
    worker.onerror = (e) => {
      const err = new Error("Kompyuter yuklanmadi" + (e && e.message ? ": " + e.message : ""));
      stopWorker();
      settleAll((p) => p.reject(err));
    };
    return worker;
  }

  // Natija: yurish yozuvi; eskirgan so'rov uchun — null.
  function requestMove(pos, level) {
    // Oldingi so'rov hali o'ylayotgan bo'lsa, Worker almashtiriladi (u band bo'lib turmasin).
    if (pending.size > 0) {
      stopWorker();
      settleAll((p) => p.resolve(null));
    }
    seq += 1;
    const id = seq;
    return new Promise((resolve, reject) => {
      let w;
      try {
        w = start();
      } catch (err) {
        reject(err);
        return;
      }
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        stopWorker();
        reject(new Error("Kompyuter javob bermadi"));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      w.postMessage({ id, board: pos.board, turn: pos.turn, level });
    });
  }

  function cancel() {
    seq += 1;
    if (pending.size > 0) {
      stopWorker();
      settleAll((p) => p.resolve(null));
    }
  }

  function warmup() {
    try {
      start();
    } catch (_) {
      // Keyingi requestMove xatoni o'zi xabar qiladi.
    }
  }

  function dispose() {
    seq += 1;
    stopWorker();
    settleAll((p) => p.resolve(null));
  }

  return { requestMove, cancel, warmup, dispose };
}
