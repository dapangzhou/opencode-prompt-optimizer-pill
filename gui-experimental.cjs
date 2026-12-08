const { ComposerPill, Plugin } = require("@opencode/plugin/gui");
const { createSignal } = require("solid-js");

const API = "http://127.0.0.1:32123";
const OPTIMIZE_TIMEOUT_MS = 200000;
const MAX_UNDO = 10;

const PO_CLIENT_HEADER = "1";
const nativeFetch = globalThis.fetch.bind(globalThis);
async function poFetch(input, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set("x-po-pill-client", PO_CLIENT_HEADER);
  return nativeFetch(input, { ...init, headers });
}

const MODE_LABEL = {
  concise: "\u7b80\u6d01",
  balanced: "\u5e73\u8861",
  detailed: "\u8be6\u7ec6",
};

function clean(text) {
  return String(text || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

function firstLine(text) {
  const line = String(text || "").split(/\r?\n/).find((item) => item.trim());
  return (line || "").trim();
}

function formatTime(at) {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  return `${month}-${day} ${hour}:${minute}`;
}

function friendlyError(err) {
  const raw = String((err && err.message) || err || "").trim();
  if (/abort|timeout|\u8d85\u65f6/i.test(raw)) return "\u4f18\u5316\u8d85\u65f6\uff0c\u8bf7\u91cd\u8bd5\u6216\u7f29\u77ed\u63d0\u793a\u8bcd";
  if (/No enabled model/i.test(raw)) return "Prompt Optimizer \u5c1a\u672a\u542f\u7528\u6a21\u578b\uff0c\u8bf7\u5148\u5728\u684c\u9762\u7aef\u300c\u8bbe\u7f6e \u2192 \u6a21\u578b\u7ba1\u7406\u300d\u4e2d\u542f\u7528";
  if (/empty result/i.test(raw)) return "\u4f18\u5316\u7ed3\u679c\u4e3a\u7a7a\uff0c\u8bf7\u68c0\u67e5\u6a21\u578b\u914d\u7f6e\u540e\u91cd\u8bd5";
  if (/unchanged/i.test(raw)) return "\u4f18\u5316\u7ed3\u679c\u4e0e\u539f\u7a3f\u76f8\u540c\uff0c\u8bf7\u8c03\u6574\u6a21\u5f0f\u6216\u81ea\u5b9a\u4e49\u8981\u6c42\u540e\u91cd\u8bd5";
  if (/409|\u5df2\u6709\u4f18\u5316\u4efb\u52a1|\u8fdb\u884c\u4e2d/i.test(raw)) return "\u5df2\u6709\u4f18\u5316\u4efb\u52a1\u8fdb\u884c\u4e2d\uff0c\u8bf7\u7a0d\u5019\u6216\u70b9\u51fb\u53d6\u6d88\u4f18\u5316";
  if (/fetch|network|Failed to fetch|ECONNREFUSED/i.test(raw)) {
    return "\u65e0\u6cd5\u8fde\u63a5\u672c\u5730\u4f18\u5316\u670d\u52a1\uff0c\u8bf7\u91cd\u542f OpenCode \u684c\u9762\u7aef\u540e\u91cd\u8bd5";
  }
  return raw || "\u672a\u77e5\u9519\u8bef";
}

function buildDiff(before, after) {
  const a = String(before || "").split(/\r?\n/);
  const b = String(after || "").split(/\r?\n/);
  const header = `\u539f\u7a3f ${String(before || "").length} \u5b57 \u2192 \u4f18\u5316\u540e ${String(after || "").length} \u5b57`;

  if (a.length * b.length > 90000) {
    return {
      description: `${header}\n\u5185\u5bb9\u8f83\u957f\uff0c\u5df2\u7701\u7565\u9010\u884c\u5dee\u5f02\u3002`,
      added: 0,
      removed: 0,
      changed: 0,
    };
  }

  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const lines = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      lines.push("  " + a[i]);
      i++;
      j++;
    } else if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) {
      lines.push("+ " + b[j]);
      added++;
      j++;
    } else {
      lines.push("- " + a[i]);
      removed++;
      i++;
    }
  }

  const shown = [];
  let chars = 0;
  let omitted = 0;
  for (const line of lines) {
    if (shown.length >= 30 || chars + line.length + 1 > 2200) {
      omitted++;
      continue;
    }
    shown.push(line);
    chars += line.length + 1;
  }
  if (omitted) shown.push(`\u2026 \u53e6\u6709 ${omitted} \u884c\u672a\u663e\u793a`);

  return {
    description: `${header}\n\u65b0\u589e ${added} \u884c\uff0c\u5220\u9664 ${removed} \u884c\n${shown.join("\n")}`,
    added,
    removed,
    changed: added + removed,
  };
}

function trimUndo(list) {
  const grouped = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    if (!entry || typeof entry.original !== "string" || typeof entry.optimized !== "string") continue;
    const key = entry.sessionID || "";
    const rows = grouped.get(key) || [];
    rows.push(entry);
    grouped.set(key, rows);
  }
  const kept = [];
  for (const rows of grouped.values()) kept.push(...rows.slice(-MAX_UNDO));
  kept.sort((a, b) => (a.at || 0) - (b.at || 0));
  return kept.slice(-50);
}

function scopedUndo(list, sessionID) {
  return (Array.isArray(list) ? list : []).filter(
    (entry) => (entry.sessionID || "") === sessionID
  );
}

function compactUI() {
  return typeof window !== "undefined" && window.innerWidth < 1100;
}

module.exports = Plugin.define({
  setup(ctx) {
    const [busy, setBusy] = createSignal(false);
    const [history, setHistory] = createSignal([]);
    const [extra, setExtra] = createSignal("");
    const [quality, setQuality] = createSignal("balanced");
    const [undoStack, setUndoStack] = createSignal([]);
    const [preview, setPreview] = createSignal(true);
    const [sendPreview, setSendPreview] = createSignal(true);
    const [lastAttempt, setLastAttempt] = createSignal(null);
    const [lastSuccess, setLastSuccess] = createSignal(null);
    const [elapsed, setElapsed] = createSignal(0);

    let activeController = null;
    let cancelRequested = false;
    let elapsedTimer = null;

    function toast(variant, title, persistent) {
      try {
        return ctx.toast.show({ variant, title, ...(persistent ? { persistent: true } : {}) });
      } catch {
        return { dismiss() {} };
      }
    }

    function composer() {
      return ctx.screen.current()?.composer;
    }

    function sessionID() {
      try {
        return String(ctx.sessions.current()?.id || "");
      } catch {
        return "";
      }
    }

    function applyState(state) {
      if (!state || typeof state !== "object") return;
      if (Array.isArray(state.history)) setHistory(state.history);
      if (typeof state.extra === "string") setExtra(state.extra);
      if (typeof state.quality === "string") setQuality(state.quality);
      if (Array.isArray(state.undo)) setUndoStack(state.undo);
      if (typeof state.preview === "boolean") setPreview(state.preview);
      if (typeof state.sendPreview === "boolean") setSendPreview(state.sendPreview);
    }

    async function getState(retries = 4) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await poFetch(`${API}/state`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        applyState(await res.json());
        return true;
      } catch {
        if (retries > 0) {
          setTimeout(() => { void getState(retries - 1); }, 1200);
        }
        return false;
      } finally {
        clearTimeout(timer);
      }
    }
    void getState();
    if (globalThis.__poPillPoll) clearInterval(globalThis.__poPillPoll);
    globalThis.__poPillPoll = setInterval(() => {
      if (document.hidden) return;
      if (!busy()) void getState(0);
    }, 15000);
    if (globalThis.__poPillVisible) document.removeEventListener("visibilitychange", globalThis.__poPillVisible);
    globalThis.__poPillVisible = () => {
      if (!document.hidden) void getState(0);
    };
    document.addEventListener("visibilitychange", globalThis.__poPillVisible);

    async function saveSettings(nextExtra, nextQuality, nextPreview) {
      try {
        const res = await poFetch(`${API}/settings`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ extra: nextExtra, quality: nextQuality, preview: nextPreview, sendPreview: sendPreview() }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        applyState(await res.json());
        return true;
      } catch {
        return false;
      }
    }

    async function pushUndo(entry, sid) {
      const full = {
        original: entry.original,
        optimized: entry.optimized,
        at: entry.at || Date.now(),
        sessionID: sid,
      };
      setUndoStack((prev) => trimUndo([...prev, full]));
      try {
        const res = await poFetch(`${API}/undo/push`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(full),
        });
        if (!res.ok) return false;
        const data = await res.json();
        if (Array.isArray(data.undo)) setUndoStack(data.undo);
        return true;
      } catch {
        return false;
      }
    }

    async function popUndo(sid) {
      try {
        const res = await poFetch(`${API}/undo/pop`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionID: sid }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data.undo)) setUndoStack(data.undo);
        return data.entry || null;
      } catch {
        const stack = scopedUndo(undoStack(), sid);
        if (!stack.length) return null;
        const entry = stack[stack.length - 1];
        setUndoStack((prev) => prev.filter((item) => item !== entry));
        return entry;
      }
    }

    function rememberHistory(original, optimized, mode, at) {
      setHistory((prev) => [
        { at: at || Date.now(), quality: mode, extra: extra(), original, optimized },
        ...prev,
      ].slice(0, 30));
    }

    function startBusyClock() {
      const started = Date.now();
      setElapsed(0);
      if (elapsedTimer) clearInterval(elapsedTimer);
      elapsedTimer = setInterval(() => {
        setElapsed(Math.floor((Date.now() - started) / 1000));
      }, 1000);
    }

    function stopBusyClock() {
      if (elapsedTimer) {
        clearInterval(elapsedTimer);
        elapsedTimer = null;
      }
      setElapsed(0);
    }

    async function cancelOptimize() {
      if (!busy()) return;
      cancelRequested = true;
      try { activeController?.abort(); } catch {}
      try {
        await poFetch(`${API}/optimize/cancel`, { method: "POST" });
      } catch {
        // The request abort already cancels the local view.
      }
    }

    async function runOptimize(mode, send, overrideText) {
      if (busy()) return;

      const target = composer();
      const text = clean(overrideText || target?.text());
      if (!text) {
        toast("error", "\u8f93\u5165\u6846\u4e3a\u7a7a\uff0c\u8bf7\u5148\u8f93\u5165\u8981\u4f18\u5316\u7684\u63d0\u793a\u8bcd");
        return;
      }

      const sid = sessionID();
      const session = ctx.sessions.current();
      if (send && !session) {
        toast("error", "\u627e\u4e0d\u5230\u5f53\u524d\u4f1a\u8bdd");
        return;
      }

      setBusy(true);
      cancelRequested = false;
      startBusyClock();
      const pending = toast("loading", send
        ? "\u6b63\u5728\u4f18\u5316\u5e76\u53d1\u9001\u2026"
        : "\u6b63\u5728\u4f18\u5316\u63d0\u793a\u8bcd\u2026", true);
      const controller = new AbortController();
      activeController = controller;
      const timer = setTimeout(() => controller.abort(), OPTIMIZE_TIMEOUT_MS);
      try {
        const res = await poFetch(`${API}/optimize`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text, quality: mode, extra: extra(), sessionID: sid }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        const optimized = clean(data.optimized);
        if (!optimized) throw new Error("\u4f18\u5316\u7ed3\u679c\u4e3a\u7a7a");

        if (optimized === text) {
          toast("default", "\u4f18\u5316\u7ed3\u679c\u4e0e\u539f\u7a3f\u76f8\u540c\uff0c\u672a\u4fee\u6539\u8349\u7a3f");
          return;
        }

        if (send) {
          if (sessionID() !== sid) throw new Error("\u4f1a\u8bdd\u5df2\u5207\u6362\uff0c\u672a\u53d1\u9001\u4f18\u5316\u7ed3\u679c");
          const liveSession = ctx.sessions.current();
          if (!liveSession || liveSession.id !== sid) {
            throw new Error("\u4f1a\u8bdd\u5df2\u5207\u6362\uff0c\u672a\u53d1\u9001\u4f18\u5316\u7ed3\u679c");
          }
          if (sendPreview()) {
            const diff = buildDiff(text, optimized);
            let confirmed = false;
            try {
              confirmed = await ctx.dialogs.confirm({
                title: "\u53d1\u9001\u524d\u9884\u89c8\uff1a" + text.length + " \u5b57 \u2192 " + optimized.length + " \u5b57\uff0c\u786e\u8ba4\u53d1\u9001\uff1f",
                description: diff.description,
                confirm: "\u53d1\u9001",
                cancel: "\u53d6\u6d88\u53d1\u9001",
              });
            } catch {
              confirmed = false;
            }
            if (!confirmed) {
              toast("default", "\u5df2\u53d6\u6d88\u53d1\u9001");
              return;
            }
          }
          await liveSession.server.client.session.prompt({ sessionID: liveSession.id, text: optimized });
          await pushUndo({ original: text, optimized, at: Date.now() }, sid);
          rememberHistory(text, optimized, mode, data.at);
          setLastSuccess({ text, mode, at: Date.now() });
          setLastAttempt(null);
          const live = composer();
          if (live && clean(live.text()) === text) {
            live.setText("");
            live.focus();
          }
          toast("success", "\u5df2\u4f18\u5316\u5e76\u53d1\u9001\uff0c\u53ef\u64a4\u9500\u6062\u590d\u53d1\u9001\u524d\u8349\u7a3f");
        } else {
          if (sessionID() !== sid) throw new Error("\u4f1a\u8bdd\u5df2\u5207\u6362\uff0c\u4f18\u5316\u7ed3\u679c\u672a\u5199\u5165");
          const live = composer();
          if (!live) throw new Error("\u627e\u4e0d\u5230\u8f93\u5165\u6846");

          const current = clean(live.text());
          let undoOriginal = text;
          if (current !== text) {
            let overwrite = false;
            try {
              overwrite = await ctx.dialogs.confirm({
                title: "\u4f18\u5316\u671f\u95f4\u8349\u7a3f\u5df2\u88ab\u4fee\u6539\uff0c\u662f\u5426\u7528\u4f18\u5316\u7ed3\u679c\u8986\u76d6\uff1f",
                confirm: "\u8986\u76d6\u8349\u7a3f",
                cancel: "\u4fdd\u7559\u5f53\u524d\u8349\u7a3f",
              });
            } catch {
              overwrite = false;
            }
            if (!overwrite) {
              toast("default", "\u5df2\u4fdd\u7559\u5f53\u524d\u8349\u7a3f");
              return;
            }
            undoOriginal = current;
          }

          const diff = buildDiff(text, optimized);
          if (preview()) {
            let confirmed = false;
            try {
              confirmed = await ctx.dialogs.confirm({
                title: `\u4f18\u5316\u5b8c\u6210\uff1a${text.length} \u5b57 \u2192 ${optimized.length} \u5b57\uff0c\u662f\u5426\u66ff\u6362\u8349\u7a3f\uff1f`,
                description: diff.description,
                confirm: "\u66ff\u6362\u8349\u7a3f",
                cancel: "\u4fdd\u7559\u539f\u7a3f",
              });
            } catch {
              confirmed = false;
            }
            if (!confirmed) {
              toast("default", "\u5df2\u4fdd\u7559\u539f\u7a3f");
              return;
            }
          }

          await pushUndo({ original: undoOriginal, optimized, at: Date.now() }, sid);
          rememberHistory(text, optimized, mode, data.at);
          setLastSuccess({ text, mode, at: Date.now() });
          setLastAttempt(null);
          live.setText(optimized);
          live.focus();
          const changeText = diff.changed ? `\uff0c\u53d8\u66f4 ${diff.changed} \u884c` : "";
          toast(
            "success",
            `\u4f18\u5316\u5b8c\u6210\uff1a${text.length} \u5b57 \u2192 ${optimized.length} \u5b57${changeText}\uff0c\u53ef\u4f7f\u7528\u64a4\u9500\u56de\u9000`
          );
        }
      } catch (err) {
        if (!cancelRequested && !(err && err.name === "AbortError")) {
          setLastAttempt({ text, mode, send, at: Date.now() });
        }
        if (cancelRequested) {
          toast("default", "\u5df2\u53d6\u6d88\u4f18\u5316");
        } else if (err && err.name === "AbortError") {
          toast("error", "\u4f18\u5316\u8d85\u65f6\uff0c\u8bf7\u91cd\u8bd5");
        } else {
          const message = friendlyError(err);
          toast("error", "\u4f18\u5316\u5931\u8d25\uff1a" + message);
        }
      } finally {
        clearTimeout(timer);
        if (activeController === controller) activeController = null;
        stopBusyClock();
        try { pending.dismiss(); } catch {}
        setBusy(false);
      }
    }

    async function editExtra() {
      const previous = extra();
      let value;
      try {
        value = await ctx.dialogs.prompt({
          title: "\u81ea\u5b9a\u4e49\u4f18\u5316\u8981\u6c42",
          value: previous,
          placeholder: "\u4f8b\u5982\uff1a\u4fdd\u7559\u6280\u672f\u672f\u8bed\uff0c\u8f93\u51fa\u4e2d\u6587",
        });
      } catch {
        return;
      }
      if (value === undefined) return;
      const next = String(value).trim();
      if (!next) {
        await clearExtra();
        return;
      }
      setExtra(next);
      const saved = await saveSettings(next, quality(), preview());
      if (!saved) {
        setExtra(previous);
        toast("error", "\u4fdd\u5b58\u81ea\u5b9a\u4e49\u8981\u6c42\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5");
        return;
      }
      toast("success", "\u5df2\u4fdd\u5b58\u81ea\u5b9a\u4e49\u8981\u6c42");
    }

    async function clearExtra() {
      const previous = extra();
      if (!previous) {
        toast("default", "\u5f53\u524d\u6ca1\u6709\u81ea\u5b9a\u4e49\u8981\u6c42");
        return;
      }
      setExtra("");
      const saved = await saveSettings("", quality(), preview());
      if (!saved) {
        setExtra(previous);
        toast("error", "\u6e05\u9664\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5");
        return;
      }
      toast("success", "\u5df2\u6e05\u9664\u81ea\u5b9a\u4e49\u8981\u6c42");
    }

    async function showHistory(query) {
      await getState(0);
      const allItems = history();
      if (!allItems.length) {
        toast("default", "\u6682\u65e0\u5386\u53f2\u8bb0\u5f55");
        return;
      }

      const keyword = String(query || "").trim();
      const q = keyword.toLowerCase();
      const items = q
        ? allItems.filter((item) => {
            const haystack = [
              item.original,
              item.optimized,
              item.quality,
              new Date(item.at).toLocaleString(),
            ].join("\n").toLowerCase();
            return haystack.includes(q);
          })
        : allItems;
      if (!items.length) {
        toast("default", `\u6ca1\u6709\u5339\u914d\u201c${keyword}\u201d\u7684\u5386\u53f2\u8bb0\u5f55`);
        return;
      }

      const options = items.map((item, index) => {
        const before = String(item.original || "").length;
        const after = String(item.optimized || "").length;
        const mode = MODE_LABEL[item.quality] || item.quality || MODE_LABEL.balanced;
        return {
          title: `${formatTime(item.at)} \u00b7 ${mode} \u00b7 ${before}\u2192${after}\u5b57`,
          description: firstLine(item.original) || "\u65e0\u539f\u7a3f\u9884\u89c8",
          value: index,
        };
      });
      options.unshift({
        title: "\u641c\u7d22\u5386\u53f2\u2026",
        description: keyword ? `\u5f53\u524d\u7b5b\u9009\uff1a${keyword}` : "\u6309\u5173\u952e\u5b57\u7b5b\u9009",
        value: "__search__",
      });
      options.push({
        title: "\u6e05\u7a7a\u5386\u53f2\u2026",
        description: "\u5220\u9664\u5168\u90e8\u5386\u53f2\u8bb0\u5f55",
        value: "__clear__",
      });

      let chosen;
      try {
        chosen = await ctx.dialogs.select({ title: "\u5386\u53f2\u8bb0\u5f55", options });
      } catch {
        return;
      }
      if (chosen === undefined) return;
      if (chosen === "__search__") {
        let next;
        try {
          next = await ctx.dialogs.prompt({
            title: "\u641c\u7d22\u5386\u53f2\u8bb0\u5f55",
            placeholder: "\u8f93\u5165\u5173\u952e\u5b57\uff0c\u7559\u7a7a\u663e\u793a\u5168\u90e8",
            value: keyword,
          });
        } catch {
          return;
        }
        if (next === undefined) return;
        await showHistory(next);
        return;
      }
      if (chosen === "__clear__") {
        await clearHistory();
        return;
      }

      const index = Number(chosen);
      if (!Number.isInteger(index) || index < 0 || index >= items.length) return;
      const item = items[index];
      const target = composer();
      if (!item || !target) return;

      const sid = sessionID();
      const current = clean(target.text());
      const optimized = clean(item.optimized);
      if (current === optimized) {
        toast("default", "\u8be5\u5386\u53f2\u7ed3\u679c\u5df2\u5728\u8f93\u5165\u6846\u4e2d");
        target.focus();
        return;
      }
      await pushUndo({ original: current, optimized, at: Date.now() }, sid);
      target.setText(item.optimized || "");
      target.focus();
      toast("success", "\u5df2\u6062\u590d\u5386\u53f2\u7ed3\u679c");
    }

    async function clearHistory() {
      let confirmed;
      try {
        confirmed = await ctx.dialogs.confirm({
          title: "\u6e05\u7a7a\u5386\u53f2\u8bb0\u5f55\uff1f",
          confirm: "\u6e05\u7a7a",
          danger: true,
        });
      } catch {
        return;
      }
      if (!confirmed) return;
      try {
        const res = await poFetch(`${API}/history/clear`, { method: "POST" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const state = await res.json();
        setHistory(Array.isArray(state.history) ? state.history : []);
        toast("success", "\u5386\u53f2\u5df2\u6e05\u7a7a");
      } catch (err) {
        toast("error", "\u6e05\u7a7a\u5931\u8d25\uff1a" + friendlyError(err));
      }
    }

    async function undo() {
      const sid = sessionID();
      await getState(0);
      const stack = scopedUndo(undoStack(), sid);
      if (!stack.length) {
        toast("default", "\u6ca1\u6709\u53ef\u64a4\u9500\u7684\u4f18\u5316");
        return;
      }
      const entry = stack[stack.length - 1];
      const target = composer();
      if (!target) {
        toast("error", "\u627e\u4e0d\u5230\u8f93\u5165\u6846");
        return;
      }

      const current = clean(target.text());
      const optimized = clean(entry.optimized);
      if (current && optimized && current !== optimized) {
        let confirmed;
        try {
          confirmed = await ctx.dialogs.confirm({
            title: "\u5f53\u524d\u8349\u7a3f\u5df2\u88ab\u4fee\u6539\uff0c\u4ecd\u8981\u64a4\u9500\u5417\uff1f",
            confirm: "\u64a4\u9500",
          });
        } catch {
          return;
        }
        if (!confirmed) {
          toast("default", "\u5df2\u53d6\u6d88\u64a4\u9500");
          return;
        }
      }

      const popped = await popUndo(sid);
      if (!popped) {
        toast("default", "\u6ca1\u6709\u53ef\u64a4\u9500\u7684\u4f18\u5316");
        return;
      }
      target.setText(popped.original || "");
      target.focus();
      const remaining = scopedUndo(undoStack(), sid).length;
      toast(
        "success",
        remaining
          ? `\u5df2\u64a4\u9500\u4e00\u6b65\uff0c\u8fd8\u53ef\u64a4\u9500 ${remaining} \u6b65`
          : "\u5df2\u64a4\u9500\u5230\u4f18\u5316\u524d"
      );
    }

    async function setMode(mode) {
      const previous = quality();
      setQuality(mode);
      const saved = await saveSettings(extra(), mode, preview());
      if (!saved) {
        setQuality(previous);
        toast("error", "\u5207\u6362\u6a21\u5f0f\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5");
        return;
      }
      toast("default", "\u5df2\u5207\u6362\u5230" + (MODE_LABEL[mode] || MODE_LABEL.balanced) + "\u6a21\u5f0f");
    }

    async function togglePreview() {
      const previous = preview();
      const next = !previous;
      setPreview(next);
      const saved = await saveSettings(extra(), quality(), next);
      if (!saved) {
        setPreview(previous);
        toast("error", "\u5207\u6362\u9884\u89c8\u8bbe\u7f6e\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5");
        return;
      }
      toast("default", next
        ? "\u5df2\u5f00\u542f\u66ff\u6362\u524d\u9884\u89c8"
        : "\u5df2\u5173\u95ed\u66ff\u6362\u524d\u9884\u89c8");
    }

    async function toggleSendPreview() {
      const previous = sendPreview();
      const next = !previous;
      setSendPreview(next);
      const saved = await saveSettings(extra(), quality(), preview());
      if (!saved) {
        setSendPreview(previous);
        toast("error", "\u5207\u6362\u53d1\u9001\u9884\u89c8\u5931\u8d25\uff0c\u8bf7\u91cd\u8bd5");
        return;
      }
      toast("default", next ? "\u5df2\u5f00\u542f\u53d1\u9001\u524d\u9884\u89c8" : "\u5df2\u5173\u95ed\u53d1\u9001\u524d\u9884\u89c8");
    }

    async function refreshState() {
      const ok = await getState(0);
      toast(ok ? "success" : "error", ok ? "\u72b6\u6001\u5df2\u5237\u65b0" : "\u65e0\u6cd5\u8fde\u63a5\u4f18\u5316\u670d\u52a1");
    }

    async function openAdvanced() {
      const options = [
        {
          title: "\u81ea\u5b9a\u4e49\u8981\u6c42\u2026",
          description: extra() ? firstLine(extra()).slice(0, 60) : "\u672a\u8bbe\u7f6e",
          value: "extra",
        },
        {
          title: "\u66ff\u6362\u524d\u9884\u89c8",
          description: preview() ? "\u5f00\u542f" : "\u5173\u95ed",
          value: "preview",
        },
        {
          title: "\u53d1\u9001\u524d\u9884\u89c8",
          description: sendPreview() ? "\u5f00\u542f" : "\u5173\u95ed",
          value: "send-preview",
        },
        ...(lastAttempt() ? [{
          title: "\u91cd\u8bd5\u4e0a\u6b21\u4f18\u5316",
          description: lastAttempt().mode + " \u00b7 " + lastAttempt().text.length + " \u5b57",
          value: "retry",
        }] : []),
        ...(lastSuccess() ? [{
          title: "\u91cd\u65b0\u751f\u6210\u4e0a\u6b21\u7ed3\u679c",
          description: lastSuccess().mode + " \u00b7 \u539f\u7a3f " + lastSuccess().text.length + " \u5b57",
          value: "regenerate",
        }] : []),
        {
          title: "\u5237\u65b0\u72b6\u6001",
          description: "\u4ece\u672c\u5730 Bridge \u91cd\u65b0\u8bfb\u53d6\u8bbe\u7f6e\u3001\u5386\u53f2\u4e0e\u64a4\u9500\u6808",
          value: "refresh",
        },
      ];
      if (extra()) {
        options.push({
          title: "\u6e05\u9664\u81ea\u5b9a\u4e49\u8981\u6c42",
          description: "\u6062\u590d\u9ed8\u8ba4\u4f18\u5316\u884c\u4e3a",
          value: "clear-extra",
        });
      }

      let chosen;
      try {
        chosen = await ctx.dialogs.select({ title: "\u66f4\u591a\u8bbe\u7f6e", options });
      } catch {
        return;
      }
      if (chosen === undefined) return;
      if (chosen === "extra") { await editExtra(); return; }
      if (chosen === "preview") { await togglePreview(); return; }
      if (chosen === "send-preview") { await toggleSendPreview(); return; }
      if (chosen === "retry") {
        const item = lastAttempt();
        if (item) await runOptimize(item.mode, item.send, item.text);
        return;
      }
      if (chosen === "regenerate") {
        const item = lastSuccess();
        if (item) await runOptimize(item.mode, false, item.text);
        return;
      }
      if (chosen === "refresh") { await refreshState(); return; }
      if (chosen === "clear-extra") { await clearExtra(); }
    }

    ctx.add(ComposerPill, {
      id: "prompt-optimize",
      order: 100,
      show() {
        if (busy()) {
          return {
            label: compactUI() ? `\u53d6\u6d88\u00b7${elapsed()}s` : `\u53d6\u6d88\u4f18\u5316 \u00b7 ${elapsed()}s`,
            icon: "status",
            tone: "warning",
            title: "\u6b63\u5728\u4f18\u5316\u63d0\u793a\u8bcd\uff0c\u70b9\u51fb\u53d6\u6d88",
            run: () => { void cancelOptimize(); },
          };
        }
        return {
          label: compactUI() ? "\u4f18\u5316" : "\u63d0\u793a\u8bcd\u4f18\u5316",
          icon: "status",
          title: "\u63d0\u793a\u8bcd\u4f18\u5316\uff1a\u6309\u5f53\u524d\u6a21\u5f0f\u4f18\u5316\u8f93\u5165\u6846\u4e2d\u7684\u63d0\u793a\u8bcd",
          run: () => { void runOptimize(quality(), false); },
        };
      },
    });

    ctx.add(ComposerPill, {
      id: "prompt-features",
      order: 102,
      show() {
        if (busy()) return undefined;

        const q = quality();
        const rows = [
          {
            id: "concise",
            label: "\u7b80\u6d01\u6a21\u5f0f",
            detail: q === "concise" ? "\u5f53\u524d" : "\u538b\u7f29\u5197\u4f59",
            run: () => { void setMode("concise"); },
          },
          {
            id: "balanced",
            label: "\u5e73\u8861\u6a21\u5f0f",
            detail: q === "balanced" ? "\u5f53\u524d" : "\u63a8\u8350",
            run: () => { void setMode("balanced"); },
          },
          {
            id: "detailed",
            label: "\u8be6\u7ec6\u6a21\u5f0f",
            detail: q === "detailed" ? "\u5f53\u524d" : "\u5b8c\u6574\u7ed3\u6784",
            run: () => { void setMode("detailed"); },
          },
          {
            id: "send",
            label: "\u4f18\u5316\u5e76\u53d1\u9001",
            detail: "\u4f7f\u7528\u5f53\u524d\u6a21\u5f0f",
            run: () => { void runOptimize(quality(), true); },
          },
          {
            id: "extra",
            label: "\u81ea\u5b9a\u4e49\u8981\u6c42\u2026",
            detail: extra() ? "\u5df2\u8bbe\u7f6e" : "\u672a\u8bbe\u7f6e",
            run: () => { void editExtra(); },
          },
        ];

        rows.push(
          {
            id: "preview",
            label: "\u66ff\u6362\u524d\u9884\u89c8",
            detail: preview() ? "\u5f00" : "\u5173",
            run: () => { void togglePreview(); },
          },
          {
            id: "history",
            label: "\u5386\u53f2\u8bb0\u5f55\u2026",
            detail: String(history().length),
            run: () => { void showHistory(); },
          },
          {
            id: "advanced",
            label: "\u66f4\u591a\u8bbe\u7f6e\u2026",
            run: () => { void openAdvanced(); },
          }
        );

        return {
          label: (compactUI() ? "\u529f\u80fd\u00b7" : "\u529f\u80fd\u9009\u62e9\u00b7") + (MODE_LABEL[q] || MODE_LABEL.balanced),
          title: "\u529f\u80fd\u9009\u62e9",
          rows,
        };
      },
    });

    ctx.add(ComposerPill, {
      id: "prompt-undo",
      order: 101,
      show() {
        if (busy()) return undefined;
        const count = scopedUndo(undoStack(), sessionID()).length;
        return {
          label: count ? `\u64a4\u9500\u00b7${count}` : "\u64a4\u9500",
          title: count
            ? `\u64a4\u9500\u4e0a\u6b21\u4f18\u5316\uff08\u8fd8\u53ef\u64a4\u9500 ${count} \u6b65\uff09`
            : "\u6ca1\u6709\u53ef\u64a4\u9500\u7684\u4f18\u5316",
          run: () => { void undo(); },
        };
      },
    });
  },
});
