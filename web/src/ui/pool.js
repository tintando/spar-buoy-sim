/**
 * A small pool of simulation workers, with cancellation.
 *
 * Both of the jobs that used to freeze the page are superseded constantly -- a
 * slider drag produces a new design every few frames -- so the pool's real work
 * is throwing away what is no longer wanted. A cancelled job's worker is
 * terminated outright rather than politely asked to stop, because the job is a
 * tight integration loop with nowhere to check a flag; a fresh worker takes its
 * place.
 *
 * `available` is the real answer to "can this page have threads at all". A
 * `file://` bundle cannot construct a blob worker (opaque origin), and a sandbox
 * may refuse `worker-src`; either way the caller falls back to doing the work on
 * the main thread in frame-sized pieces.
 */

const HANDSHAKE_MS = 4000;

/** Thrown into a job's promise when its group is superseded. */
export class Cancelled extends Error {
  constructor(group) {
    super(`job cancelled (${group})`);
    this.name = "Cancelled";
    this.cancelled = true;
  }
}

export class WorkerPool {
  constructor({ maxWorkers = null } = {}) {
    const cores = (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 2;
    this.size = Math.max(1, Math.min(maxWorkers ?? 4, cores - 1));
    this.available = false;
    this.reason = "not started";
    this.workers = [];      // { w, job }
    this.queue = [];
    this.nextId = 1;
    this._ready = null;
    this._blobUrl = null;
  }

  /** Resolves to `available`. Probes once; every later call gets the same answer. */
  ready() {
    if (!this._ready) this._ready = this._probe();
    return this._ready;
  }

  async _probe() {
    let w = null;
    try {
      w = this._spawn();
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("handshake timed out")), HANDSHAKE_MS);
        w.onmessage = (e) => { if (e.data && e.data.kind === "pong") { clearTimeout(timer); resolve(); } };
        w.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message || "worker failed to load")); };
        w.postMessage({ kind: "ping", id: 0 });
      });
    } catch (err) {
      if (w) try { w.terminate(); } catch { /* already gone */ }
      this.available = false;
      this.reason = String((err && err.message) || err);
      return false;
    }
    this._adopt(w);
    this.available = true;
    this.reason = "";
    return true;
  }

  /**
   * The module build loads `src/worker.js` directly; the single-file build has no
   * such file, so the bundler leaves the worker's whole source in a global and it
   * is loaded from a blob instead.
   */
  _spawn() {
    const src = globalThis.__SPAR_WORKER_SRC__;
    if (src) {
      if (!this._blobUrl) {
        this._blobUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      }
      return new Worker(this._blobUrl);
    }
    return new Worker(new URL("../worker.js", import.meta.url), { type: "module" });
  }

  _adopt(w) {
    const slot = { w, job: null };
    w.onmessage = (e) => this._onMessage(slot, e.data);
    w.onerror = (e) => this._onError(slot, e.message || "worker error");
    this.workers.push(slot);
    return slot;
  }

  /** Replace a worker that was terminated mid-job, keeping the pool at size. */
  _respawn(slot) {
    const i = this.workers.indexOf(slot);
    if (i >= 0) this.workers.splice(i, 1);
    try {
      this._adopt(this._spawn());
    } catch (err) {
      if (!this.workers.length) {
        // Nothing left to run on: fail the backlog so the caller can fall back.
        this.available = false;
        this.reason = String((err && err.message) || err);
        for (const j of this.queue.splice(0)) j.reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
    }
    this._pump();
  }

  /**
   * Queue a job. `onProgress` sees every intermediate message the worker posts.
   * `job.group` names what the job belongs to, for `cancelGroup`.
   */
  submit(job, onProgress = null) {
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, spec: job, group: job.group || "", onProgress, resolve, reject });
      this._pump();
    });
  }

  /** Drop every queued or running job in `group`, rejecting each with `Cancelled`. */
  cancelGroup(group) {
    this.queue = this.queue.filter((j) => {
      if (j.group !== group) return true;
      j.reject(new Cancelled(group));
      return false;
    });
    for (const slot of [...this.workers]) {
      if (!slot.job || slot.job.group !== group) continue;
      const job = slot.job;
      slot.job = null;
      try { slot.w.terminate(); } catch { /* already gone */ }
      job.reject(new Cancelled(group));
      this._respawn(slot);
    }
  }

  _pump() {
    this._grow();
    while (this.queue.length) {
      const slot = this.workers.find((s) => !s.job);
      if (!slot) return;
      const job = this.queue.shift();
      slot.job = job;
      slot.w.postMessage({ ...job.spec, id: job.id });
    }
  }

  /** Fill lazily: the probe starts one worker, the rest appear on first demand. */
  _grow() {
    const want = Math.min(this.size, this.workers.length + this.queue.length);
    while (this.workers.length < want) {
      try { this._adopt(this._spawn()); } catch { return; }
    }
  }

  _onMessage(slot, msg) {
    const job = slot.job;
    if (!job || msg.id !== job.id) return;  // a stale message from before a restart
    if (msg.kind === "progress") { if (job.onProgress) job.onProgress(msg); return; }
    slot.job = null;
    if (msg.kind === "done") job.resolve(msg.result);
    else job.reject(new Error(msg.message || "worker error"));
    this._pump();
  }

  _onError(slot, message) {
    const job = slot.job;
    slot.job = null;
    if (job) job.reject(new Error(message));
    this._respawn(slot);
  }
}
