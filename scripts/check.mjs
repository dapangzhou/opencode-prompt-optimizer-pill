import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

function read(relative) {
  return fs.readFileSync(path.join(ROOT, relative), "utf8");
}

for (const file of [
  "index.js",
  "gui-experimental.cjs",
  "lib/history.mjs",
  "lib/optimize.mjs",
  "lib/security.mjs",
]) {
  const result = spawnSync(process.execPath, ["--check", path.join(ROOT, file)], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    failures.push(`node --check ${file} failed${detail ? `: ${detail}` : ""}`);
  }
}

let pkg = null;
try {
  pkg = JSON.parse(read("package.json"));
} catch (err) {
  failures.push(`package.json is not valid JSON: ${err.message}`);
}

if (pkg) {
  check(pkg.type === "module", "package.json must use type=module");
  check(pkg.main === "./index.js", "package.json main must be ./index.js");
  check(pkg.exports?.["."] === "./index.js", "package.json exports[.] must be ./index.js");
  check(
    pkg.exports?.["./gui-experimental"] === "./gui-experimental.cjs",
    "package.json must export ./gui-experimental"
  );
  const testScript = pkg.scripts?.test;
  check(typeof testScript === "string", "package.json scripts.test is missing");
  if (typeof testScript === "string") {
    check(testScript.includes("scripts/check.mjs"), "scripts.test must run scripts/check.mjs");
    check(testScript.includes("node --test tests"), "scripts.test must run node --test tests");
  }
}

const index = read("index.js");
for (const needle of ["isAllowedOrigin", "isClientAuthorized", "x-po-pill-client"]) {
  check(index.includes(needle), `index.js must contain ${needle}`);
}

const gui = read("gui-experimental.cjs");
for (const needle of ["poFetch(", "x-po-pill-client"]) {
  check(gui.includes(needle), `gui-experimental.cjs must contain ${needle}`);
}

const HOME_MARKER = ["C:", "Users", "012505014"].join("\\");
const TEXT_EXTENSIONS = new Set([
  ".cjs",
  ".css",
  ".html",
  ".js",
  ".json",
  ".md",
  ".mjs",
  ".ps1",
  ".sh",
  ".txt",
  ".yaml",
  ".yml",
]);
const TEXT_NAMES = new Set([".gitattributes", ".gitignore", "LICENSE"]);

function walk(directory, found = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute, found);
    else if (entry.isFile()) found.push(absolute);
  }
  return found;
}

function trackedFiles() {
  const result = spawnSync("git", ["ls-files", "-z"], {
    cwd: ROOT,
    encoding: "buffer",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status === 0 && result.stdout.length > 0) {
    return result.stdout
      .toString("utf8")
      .split("\0")
      .filter(Boolean)
      .map((relative) => path.join(ROOT, relative));
  }
  return walk(ROOT);
}

function isTextFile(file) {
  const base = path.basename(file);
  return TEXT_NAMES.has(base) || TEXT_EXTENSIONS.has(path.extname(base).toLowerCase());
}

for (const file of trackedFiles()) {
  if (!isTextFile(file)) continue;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes(HOME_MARKER)) {
    failures.push(`tracked file contains a machine-specific home path: ${path.relative(ROOT, file)}`);
  }
}

if (failures.length > 0) {
  console.error("check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("check passed");
}
