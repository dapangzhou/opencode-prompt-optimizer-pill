import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function getArg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const MCP_BIN = path.join(
  "node_modules",
  "@prompt-optimizer",
  "mcp-server",
  "bin",
  "prompt-optimizer-product-mcp.cjs"
);

function resolveServerBin() {
  const candidates = [process.env.PROMPT_OPTIMIZER_MCP_SERVER];

  try {
    const pkg = require.resolve("@prompt-optimizer/mcp-server/package.json");
    candidates.push(path.join(path.dirname(pkg), "bin", "prompt-optimizer-product-mcp.cjs"));
  } catch {
    // package is not resolvable from this file; fall back to known locations
  }

  candidates.push(
    path.join(__dirname, "..", MCP_BIN),
    path.join(os.homedir(), ".config", "opencode", "mcp", "prompt-optimizer", MCP_BIN),
    path.join(os.homedir(), ".local", "share", "opencode", "mcp", "prompt-optimizer", MCP_BIN)
  );

  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, "npm", MCP_BIN));
  }
  candidates.push(
    "/opt/homebrew/lib/node_modules/@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs",
    "/usr/local/lib/node_modules/@prompt-optimizer/mcp-server/bin/prompt-optimizer-product-mcp.cjs"
  );

  return candidates.filter(Boolean).find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
}

const inputPath = getArg("--in");
const outputPath = getArg("--out");
const logPath = getArg("--log", path.join(__dirname, "last-error.log"));
const serverBin = getArg(
  "--server",
  resolveServerBin() || path.join(os.homedir(), ".config", "opencode", "mcp", "prompt-optimizer", MCP_BIN)
);
const modelPref = getArg("--model", process.env.PROMPT_OPTIMIZER_MODEL || "");
const mode = getArg("--mode", process.env.PROMPT_OPTIMIZER_MODE === "system" ? "system" : "user");
const overallTimeoutMs = Math.max(10_000, Number(getArg("--timeout", "190000")) || 190_000);

function log(...parts) {
  try {
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${parts.join(" ")}\n`, "utf8");
  } catch {
    // ignore logging failures
  }
}

function fail(message) {
  log("ERROR", message);
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (!inputPath || !outputPath) fail("usage: node optimize.mjs --in <input.txt> --out <output.txt>");
if (!fs.existsSync(serverBin)) fail(`MCP server not found: ${serverBin}`);

let targetPrompt = "";
try {
  targetPrompt = fs.readFileSync(inputPath, "utf8").trim();
} catch (err) {
  fail(`cannot read input: ${err.message}`);
}
if (!targetPrompt) fail("input is empty");

const child = spawn(process.execPath, [serverBin], {
  stdio: ["pipe", "pipe", "pipe"],
  windowsHide: true,
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    try { child.kill("SIGKILL"); } catch {}
    process.exit(1);
  });
}

let stdoutBuffer = "";
let stderrBuffer = "";
let nextId = 1;
const pending = new Map();

function rejectAll(err) {
  for (const [, p] of pending) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pending.clear();
}

function send(method, params, timeoutMs = 30000) {
  const id = nextId++;
  const message = { jsonrpc: "2.0", id, method, params };
  child.stdin.write(`${JSON.stringify(message)}\n`);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`MCP timeout: ${method}`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
  });
}

function notify(method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
}

child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  stdoutBuffer += chunk;
  let newline;
  while ((newline = stdoutBuffer.indexOf("\n")) >= 0) {
    const line = stdoutBuffer.slice(0, newline).trim();
    stdoutBuffer = stdoutBuffer.slice(newline + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      log("non-JSON stdout", line.slice(0, 500));
      continue;
    }
    if (message.id && pending.has(message.id)) {
      const p = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(p.timer);
      if (message.error) p.reject(new Error(JSON.stringify(message.error)));
      else p.resolve(message.result);
    }
  }
});

child.stderr.setEncoding("utf8");
child.stderr.on("data", (chunk) => {
  stderrBuffer += chunk;
  if (stderrBuffer.length > 4000) stderrBuffer = stderrBuffer.slice(-4000);
});

child.on("exit", (code, signal) => {
  if (pending.size > 0) {
    rejectAll(
      new Error(
        `MCP server exited (code=${code}, signal=${signal || "none"}): ${stderrBuffer.trim()}`
      )
    );
  }
});

async function call(name, args, timeoutMs = 30000) {
  const result = await send("tools/call", { name, arguments: args }, timeoutMs);
  if (result?.isError) {
    const text = (result.content || []).map((item) => item.text || "").join("\n").trim();
    throw new Error(`${name}: ${text || "tool returned an error"}`);
  }
  if (result?.structuredContent !== undefined) return result.structuredContent;
  const text = (result?.content || []).find((item) => item.type === "text")?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return result;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let connectionId;
const deadline = Date.now() + overallTimeoutMs;

try {
  const init = await send(
    "initialize",
    {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "opencode-prompt-optimizer-pill", version: "1.0.0" },
    },
    20000
  );
  log("connected", init?.serverInfo?.name, init?.serverInfo?.version);
  notify("notifications/initialized", {});

  const opened = await call("po_sources_open", { access: "write" }, 20000);
  connectionId = opened.connectionId;
  if (!connectionId) throw new Error("po_sources_open did not return a connectionId");

  let modelsResponse = await call(
    "po_query",
    { connectionId, domain: "models", operation: "getEnabledModels", arguments: [] },
    20000
  );
  let models = modelsResponse.result || [];
  if (!models.length) {
    throw new Error(
      "No enabled model in Prompt Optimizer. Add and enable one in Settings -> Models."
    );
  }

  let model = models.find((item) => item.id === modelPref || item.name === modelPref) || models[0];
  const modelKey = model.id;
  log("using model", model.name, model.providerId, model.modelId, modelKey);

  let started;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const requestKey = `pill-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
    try {
      started = await call(
        "po_runs_start",
        {
          connectionId,
          requestKey,
          expectedRevision: modelsResponse.revision,
          input: {
            kind: "optimize",
            request: {
              targetPrompt,
              optimizationMode: mode,
              modelKey,
            },
          },
        },
        30000
      );
      break;
    } catch (err) {
      if (attempt === 0 && String(err.message).includes("REVISION_CONFLICT")) {
        log("revision conflict, refreshing models and retrying");
        modelsResponse = await call(
          "po_query",
          { connectionId, domain: "models", operation: "getEnabledModels", arguments: [] },
          20000
        );
        models = modelsResponse.result || [];
        if (!models.length) throw new Error("No enabled model after revision refresh.");
        model =
          models.find((item) => item.id === modelPref || item.name === modelPref) || models[0];
        continue;
      }
      throw err;
    }
  }
  if (!started) throw new Error("po_runs_start did not return a run");

  const runId = started.runId || started.id;
  if (!runId) throw new Error("po_runs_start did not return a runId");
  log("run started", runId, started.status);

  let finalRun = started;
  while (Date.now() < deadline) {
    const status = finalRun.status;
    if (["succeeded", "failed", "cancelled", "interrupted"].includes(status)) break;
    await sleep(800);
    finalRun = await call("po_runs_get", { connectionId, runId }, 20000);
  }

  if (finalRun.status !== "succeeded") {
    const detail =
      finalRun.error?.message ||
      finalRun.error ||
      finalRun.failure ||
      finalRun.message ||
      "no details";
    throw new Error(
      `run ${finalRun.status || "timeout"}: ${
        typeof detail === "string" ? detail : JSON.stringify(detail)
      }`
    );
  }

  const optimized = String(finalRun.output || finalRun.partial || "").trim();
  if (!optimized) throw new Error("optimizer returned an empty result");
  if (optimized === targetPrompt) throw new Error("optimizer returned the original prompt unchanged");

  fs.writeFileSync(outputPath, optimized, "utf8");
  log("success", `chars=${optimized.length}`, `run=${runId}`);
  await call("po_sources_close", { connectionId }, 10000).catch(() => {});
  connectionId = undefined;
  child.stdin.end();
  child.kill();
  process.exit(0);
} catch (err) {
  const message = err?.stack || String(err);
  log("FAILED", message);
  if (stderrBuffer.trim()) log("server stderr", stderrBuffer.trim().slice(-1500));
  if (connectionId) {
    await call("po_sources_close", { connectionId }, 5000).catch(() => {});
  }
  child.kill();
  process.stderr.write(`${err?.message || String(err)}\n`);
  process.exit(1);
}
