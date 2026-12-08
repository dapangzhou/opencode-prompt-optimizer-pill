import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Plugin } from "@opencode/plugin";
import { isAllowedOrigin, isClientAuthorized, isTrustedAppOrigin } from "./lib/security.mjs";
import {
  MAX_HISTORY,
  deleteHistoryAt,
  mergeHistory,
  normalizeHistoryItem,
} from "./lib/history.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_VERSION = 3;
const PORT = 32123;
const DIR = process.env.PROMPT_OPTIMIZER_PILL_HOME || HERE;
const OPTIMIZE =
  process.env.PROMPT_OPTIMIZER_OPTIMIZE || path.join(HERE, "lib", "optimize.mjs");
const STATE = path.join(DIR, "state.json");
const MAX_UNDO_PER_SESSION = 10;
const MAX_UNDO_TOTAL = 50;
const MAX_BODY = 2_000_000;
const OPTIMIZE_TIMEOUT_MS = Math.max(
  30_000,
  Number(process.env.PROMPT_OPTIMIZER_TIMEOUT_MS || 200_000)
);

const QUALITY = {
  concise:
    "Optimization goal: make the prompt shorter and denser while preserving every constraint, variable, and requirement.",
  balanced:
    "Optimization goal: improve structure, clarity, and completeness while preserving every constraint, variable, and requirement.",
  detailed:
    "Optimization goal: add role, context, step-by-step workflow, output format, and acceptance criteria while preserving every constraint, variable, and requirement.",
};

function nodeCandidates() {
  const candidates = [];
  const explicit = process.env.PROMPT_OPTIMIZER_NODE;
  if (explicit) candidates.push(explicit);

  const executable = path.basename(process.execPath || "").toLowerCase();
  if (process.versions?.node && !process.versions?.bun && executable.includes("node")) {
    candidates.push(process.execPath);
  }

  if (process.platform === "win32") {
    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, "nodejs", "node.exe"));
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "nodejs", "node.exe"));
    }
  } else {
    candidates.push("/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node");
  }

  return [...new Set(candidates.filter(Boolean))];
}

function resolveNode() {
  for (const candidate of nodeCandidates()) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // ignore inaccessible candidates
    }
  }
  return "node";
}

const NODE = resolveNode();

function normalizeUndoEntry(item) {
  if (!item || typeof item.original !== "string" || typeof item.optimized !== "string") return null;
  if (!item.optimized) return null;
  return {
    original: item.original,
    optimized: item.optimized,
    sessionID: typeof item.sessionID === "string" ? item.sessionID : "",
    at: Number.isFinite(item.at) ? item.at : Date.now(),
  };
}

function cleanUndo(list) {
  const entries = (Array.isArray(list) ? list : [])
    .map(normalizeUndoEntry)
    .filter(Boolean)
    .sort((a, b) => a.at - b.at);

  const grouped = new Map();
  for (const entry of entries) {
    const key = entry.sessionID;
    const rows = grouped.get(key) || [];
    rows.push(entry);
    grouped.set(key, rows);
  }

  const kept = [];
  for (const rows of grouped.values()) kept.push(...rows.slice(-MAX_UNDO_PER_SESSION));
  kept.sort((a, b) => a.at - b.at);
  return kept.slice(-MAX_UNDO_TOTAL);
}

function readState() {
  try {
    const raw = fs.readFileSync(STATE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      extra: typeof parsed.extra === "string" ? parsed.extra : "",
      quality: ["concise", "balanced", "detailed"].includes(parsed.quality)
        ? parsed.quality
        : "balanced",
      preview: typeof parsed.preview === "boolean" ? parsed.preview : true,
      sendPreview: typeof parsed.sendPreview === "boolean" ? parsed.sendPreview : true,
      lang: ["zh", "en"].includes(parsed.lang) ? parsed.lang : "zh",
      history: Array.isArray(parsed.history)
        ? parsed.history
            .map(normalizeHistoryItem)
            .filter(Boolean)
            .sort((a, b) => b.at - a.at)
            .slice(0, MAX_HISTORY)
        : [],
      undo: cleanUndo(parsed.undo),
    };
  } catch {
    return {
      extra: "",
      quality: "balanced",
      preview: true,
      sendPreview: true,
      lang: "zh",
      history: [],
      undo: [],
    };
  }
}

function writeState(state) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const temp = `${STATE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(temp, STATE);
    if (process.platform !== "win32") {
      try { fs.chmodSync(STATE, 0o600); } catch {}
    }
  } catch (err) {
    console.error("[prompt-optimizer-pill] cannot write state:", err && err.message);
  }
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let data = "";
    let size = 0;
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk, "utf8");
      if (size > limit) {
        const err = new Error("request body too large");
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error("invalid JSON");
    err.status = 400;
    throw err;
  }
}

function sendJson(res, status, value) {
  if (res.destroyed || res.writableEnded) return;
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type,x-po-pill-client",
    "access-control-allow-methods": "GET,POST,OPTIONS",
  });
  res.end(body);
}

function buildPrefix(quality, extra) {
  const lines = ["[Prompt optimization instructions]", QUALITY[quality] || QUALITY.balanced];
  if (extra) lines.push(`Additional user requirements: ${extra}`);
  lines.push(
    "Do not repeat or mention these instructions in the final prompt.",
    "Output only the optimized prompt.",
    "[/Prompt optimization instructions]",
    ""
  );
  return lines.join("\n");
}

function rotateLog(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.size > 1_000_000) fs.renameSync(file, `${file}.1`);
  } catch {
    // no log yet
  }
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
      });
      return;
    } catch {
      // fall through
    }
  }
  try {
    process.kill(-child.pid, "SIGKILL");
    return;
  } catch {
    // process group may already be gone
  }
  try {
    child.kill("SIGKILL");
  } catch {}
}

function runOptimize(text, quality, extra, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error("优化已取消");
      err.name = "AbortError";
      reject(err);
      return;
    }

    if (!fs.existsSync(OPTIMIZE)) {
      reject(new Error(`optimize.mjs not found: ${OPTIMIZE}`));
      return;
    }

    const id = crypto.randomBytes(8).toString("hex");
    const inFile = path.join(os.tmpdir(), `po-pill-${id}.txt`);
    const outFile = path.join(os.tmpdir(), `po-pill-${id}.out.txt`);
    const logFile = path.join(DIR, "optimize.log");
    try {
      fs.mkdirSync(DIR, { recursive: true });
      rotateLog(logFile);
      fs.writeFileSync(inFile, buildPrefix(quality, extra) + text, "utf8");
    } catch (err) {
      reject(err);
      return;
    }

    let child = null;
    let settled = false;
    let timer = null;

    const cleanup = () => {
      try { fs.unlinkSync(inFile); } catch {}
      try { fs.unlinkSync(outFile); } catch {}
    };

    const onAbort = () => {
      killTree(child);
      const err = new Error("优化已取消");
      err.name = "AbortError";
      finish(err);
    };

    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      cleanup();
      if (err) reject(err);
      else resolve(result);
    };

    try {
      child = spawn(
        NODE,
        [
          OPTIMIZE,
          "--in",
          inFile,
          "--out",
          outFile,
          "--log",
          logFile,
          "--timeout",
          String(Math.max(10_000, OPTIMIZE_TIMEOUT_MS - 10_000)),
        ],
        {
          windowsHide: true,
          detached: process.platform !== "win32",
        }
      );
    } catch (err) {
      finish(err);
      return;
    }

    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }

    let stderr = "";
    timer = setTimeout(() => {
      killTree(child);
      finish(new Error("优化超时（200 秒），请重试"));
    }, OPTIMIZE_TIMEOUT_MS);

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (err) => finish(err));
    child.on("close", (code) => {
      if (settled) return;
      try {
        if (code !== 0) throw new Error(stderr.trim() || `optimize exited ${code}`);
        const result = fs.readFileSync(outFile, "utf8").trim();
        if (!result) throw new Error("optimizer returned an empty result");
        finish(null, result);
      } catch (err) {
        finish(err);
      }
    });
  });
}

async function startBridge() {
  const existing = globalThis.__poPillBridge;
  if (existing) {
    try { existing.__poPillAbort?.(); } catch {}
    try { existing.closeAllConnections?.(); } catch {}
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      try { existing.close(finish); } catch { finish(); }
      const fallback = setTimeout(finish, 1500);
      fallback.unref?.();
    });
    if (globalThis.__poPillBridge === existing) globalThis.__poPillBridge = undefined;
  }

  let optimizing = false;
  let activeController = null;

  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "content-type,x-po-pill-client",
        "access-control-allow-methods": "GET,POST,OPTIONS",
        "access-control-max-age": "86400",
      });
      res.end();
      return;
    }

    let url;
    try {
      url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
    } catch {
      sendJson(res, 400, { error: "bad url" });
      return;
    }

    if (url.pathname !== "/health") {
      if (!isAllowedOrigin(req.headers.origin)) {
        sendJson(res, 403, { error: "origin not allowed" });
        return;
      }
      if (!isClientAuthorized(req.headers) && !isTrustedAppOrigin(req.headers.origin)) {
        sendJson(res, 401, { error: "missing or invalid client header" });
        return;
      }
    }

    try {
      if (url.pathname === "/health" && req.method === "GET") {
        sendJson(res, 200, { ok: true, version: BRIDGE_VERSION });
        return;
      }

      if (url.pathname === "/state" && req.method === "GET") {
        sendJson(res, 200, { ...readState(), version: BRIDGE_VERSION });
        return;
      }

      if (url.pathname === "/optimize/cancel" && req.method === "POST") {
        if (!activeController || !optimizing) {
          sendJson(res, 200, { cancelled: false });
          return;
        }
        activeController.abort();
        sendJson(res, 200, { cancelled: true });
        return;
      }

      if (url.pathname === "/optimize" && req.method === "POST") {
        if (optimizing) {
          sendJson(res, 409, { error: "已有优化任务进行中，请稍候" });
          return;
        }
        const body = await readJson(req);
        if (optimizing) {
          sendJson(res, 409, { error: "已有优化任务进行中，请稍候" });
          return;
        }
        const text = String(body.text || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
        if (!text) {
          sendJson(res, 400, { error: "input is empty" });
          return;
        }
        const quality = ["concise", "balanced", "detailed"].includes(body.quality)
          ? body.quality
          : "balanced";
        const extra = String(body.extra || "").trim();
        const sessionID = typeof body.sessionID === "string" ? body.sessionID : "";

        optimizing = true;
        const controller = new AbortController();
        activeController = controller;
        const onResClose = () => {
          if (!res.writableEnded) controller.abort();
        };
        res.on("close", onResClose);
        try {
          const optimized = await runOptimize(text, quality, extra, controller.signal);
          const at = Date.now();
          const state = readState();
          state.history.unshift({ at, quality, extra, original: text, optimized, sessionID });
          state.history = state.history.slice(0, MAX_HISTORY);
          writeState(state);
          sendJson(res, 200, { optimized, original: text, quality, extra, at });
        } catch (err) {
          if (err && err.name === "AbortError") {
            sendJson(res, 499, { error: "优化已取消" });
          } else {
            throw err;
          }
        } finally {
          res.off("close", onResClose);
          if (activeController === controller) activeController = null;
          optimizing = false;
        }
        return;
      }

      if (url.pathname === "/settings" && req.method === "POST") {
        const body = await readJson(req);
        const state = readState();
        if (typeof body.extra === "string") state.extra = body.extra.trim();
        if (["concise", "balanced", "detailed"].includes(body.quality)) state.quality = body.quality;
        if (typeof body.preview === "boolean") state.preview = body.preview;
        if (typeof body.sendPreview === "boolean") state.sendPreview = body.sendPreview;
        if (["zh", "en"].includes(body.lang)) state.lang = body.lang;
        writeState(state);
        sendJson(res, 200, state);
        return;
      }

      if (url.pathname === "/undo/push" && req.method === "POST") {
        const body = await readJson(req);
        if (
          typeof body.original !== "string" ||
          typeof body.optimized !== "string" ||
          !body.optimized
        ) {
          sendJson(res, 400, { error: "optimized is required" });
          return;
        }
        const state = readState();
        state.undo = cleanUndo([
          ...state.undo,
          {
            original: body.original,
            optimized: body.optimized,
            sessionID: typeof body.sessionID === "string" ? body.sessionID : "",
            at: Date.now(),
          },
        ]);
        writeState(state);
        sendJson(res, 200, { undo: state.undo });
        return;
      }

      if (url.pathname === "/undo/pop" && req.method === "POST") {
        const body = await readJson(req);
        const sessionID = typeof body.sessionID === "string" ? body.sessionID : "";
        const state = readState();
        let index = -1;
        for (let i = state.undo.length - 1; i >= 0; i -= 1) {
          if ((state.undo[i].sessionID || "") === sessionID) {
            index = i;
            break;
          }
        }
        const entry = index >= 0 ? state.undo[index] : null;
        if (index >= 0) state.undo.splice(index, 1);
        writeState(state);
        sendJson(res, 200, { entry, undo: state.undo });
        return;
      }

      if (url.pathname === "/undo/clear" && req.method === "POST") {
        const body = await readJson(req);
        const sessionID = typeof body.sessionID === "string" ? body.sessionID : "";
        const state = readState();
        state.undo = sessionID
          ? state.undo.filter((entry) => (entry.sessionID || "") !== sessionID)
          : [];
        writeState(state);
        sendJson(res, 200, { undo: state.undo });
        return;
      }

      if (url.pathname === "/history/delete" && req.method === "POST") {
        const body = await readJson(req);
        if (typeof body.at !== "number" || !Number.isFinite(body.at)) {
          sendJson(res, 400, { error: "at is required" });
          return;
        }
        const state = readState();
        state.history = deleteHistoryAt(state.history, body.at);
        writeState(state);
        sendJson(res, 200, { history: state.history });
        return;
      }

      if (url.pathname === "/history/import" && req.method === "POST") {
        const body = await readJson(req);
        if (!Array.isArray(body.items)) {
          sendJson(res, 400, { error: "items must be an array" });
          return;
        }
        const state = readState();
        state.history = mergeHistory(state.history, body.items);
        writeState(state);
        sendJson(res, 200, { history: state.history });
        return;
      }

      if (url.pathname === "/history/clear" && req.method === "POST") {
        const state = readState();
        state.history = [];
        writeState(state);
        sendJson(res, 200, state);
        return;
      }

      sendJson(res, 404, { error: "not found" });
    } catch (err) {
      const message = String((err && err.message) || err);
      const status =
        Number(err && err.status) || (/超时|timeout/i.test(message) ? 504 : 500);
      sendJson(res, status, { error: message });
    }
  });

  server.__poPillVersion = BRIDGE_VERSION;
  server.__poPillAbort = () => {
    try { activeController?.abort(); } catch {}
  };

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off("listening", onListening);
      reject(err);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(PORT, "127.0.0.1");
  });

  server.on("error", (err) => {
    console.error("[prompt-optimizer-pill] bridge error:", err && err.message);
  });
  console.error(
    `[prompt-optimizer-pill] bridge v${BRIDGE_VERSION} listening on http://127.0.0.1:${PORT}`
  );

  globalThis.__poPillBridge = server;
  return server;
}

export default Plugin.define({
  id: "prompt-optimizer-pill.server",
  async setup() {
    await startBridge();
  },
});
