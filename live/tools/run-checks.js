#!/usr/bin/env node
/**
 * tools/run-checks.js — runs every test suite and writes a report you can troubleshoot from.
 *
 *   node tools/run-checks.js            run all suites
 *   node tools/run-checks.js store ask  run only suites whose file name contains a word
 *   node tools/run-checks.js --live     also run the suites that call OpenRouter / the deployed proxy
 *
 * Output (git-ignored, in .reports/):
 *   latest.md    readable report: environment, one row per suite, full output of anything that failed
 *   latest.json  same, machine-readable
 *   history.log  one line per run, so you can see when something started failing
 *
 * Captured output is scrubbed of connection strings and keys before it is written.
 * Exit code is non-zero if any suite failed, timed out or could not start.
 */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, ".reports");
const TIMEOUT_MS = 90000;

function scrub(s) {
  return String(s)
    .replace(/mongodb(\+srv)?:\/\/[^\s"']+/g, "mongodb://***")
    .replace(/sk-[A-Za-z0-9_-]{16,}/g, "sk-***")
    .replace(/(OPENROUTER_API_KEY|MONGODB_URI|TOKEN|SECRET|PASSWORD)=\S+/gi, "$1=***");
}
function sh(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : "unknown";
}

const args = process.argv.slice(2);
const LIVE = args.includes("--live"); // also run suites that call OpenRouter / the deployed proxy (loads .env)
const filters = args.filter((a) => !a.startsWith("--"));
let suites = fs.readdirSync(ROOT).filter((f) => /^test-.*\.js$/.test(f)).sort();
if (filters.length) suites = suites.filter((f) => filters.some((w) => f.includes(w)));

const started = new Date();
const env = {
  when: started.toISOString(),
  node: process.version,
  commit: sh("git", ["rev-parse", "--short", "HEAD"]),
  dirty: sh("git", ["status", "--porcelain", "--", "."]) ? "uncommitted changes" : "clean",
};

const results = suites.map((file) => {
  const t0 = Date.now();
  const nodeArgs = LIVE && fs.existsSync(path.join(ROOT, ".env")) ? ["--env-file=.env", file] : [file];
  const r = spawnSync("node", nodeArgs, { cwd: ROOT, encoding: "utf8", timeout: TIMEOUT_MS, env: process.env });
  const out = scrub((r.stdout || "") + (r.stderr ? "\n[stderr]\n" + r.stderr : ""));
  let status = "pass";
  let why = "";
  if (r.error && r.error.code === "ETIMEDOUT") { status = "timeout"; why = `no exit within ${TIMEOUT_MS / 1000}s (usually an open connection or an unresolved promise)`; }
  else if (r.error) { status = "error"; why = String(r.error.message); }
  else if (r.status !== 0 && /Missing (OPENROUTER_API_KEY|PROXY_URL)/.test(out)) { status = "needs-env"; why = "calls a live service; run with --live (needs .env) or set PROXY_URL"; }
  else if (r.status !== 0) { status = "fail"; why = `exit code ${r.status}`; }
  const counts = (out.match(/(\d+) passed(?:, (\d+) failed)?/) || []);
  const skipped = /\bSKIP\b/.test(out);
  return { file, status, why, ms: Date.now() - t0, passed: counts[1] ? +counts[1] : null, failed: counts[2] ? +counts[2] : 0, skipped, output: out };
});

const bad = results.filter((r) => r.status !== "pass" && r.status !== "needs-env");
const lines = [];
lines.push(`# Build check report`, ``, `- when: ${env.when}`, `- node: ${env.node}`, `- commit: ${env.commit} (${env.dirty})`, `- result: **${bad.length ? "FAILED" : "all passed"}** (${results.filter((r) => r.status === "pass").length} passed, ${results.filter((r) => r.status === "needs-env").length} need env, ${bad.length} failed)`, ``);
lines.push(`| suite | status | tests passed | time | note |`, `|---|---|---|---|---|`);
for (const r of results) lines.push(`| ${r.file} | ${r.status.toUpperCase()} | ${r.passed ?? "?"}${r.failed ? ` (+${r.failed} failed)` : ""} | ${(r.ms / 1000).toFixed(1)}s | ${[r.why, r.skipped ? "part skipped (see output)" : ""].filter(Boolean).join("; ")} |`);
if (bad.length) {
  lines.push(``, `## Failures`, ``);
  for (const r of bad) lines.push(`### ${r.file} — ${r.status} (${r.why})`, "```", r.output.split("\n").slice(-60).join("\n"), "```", ``);
  lines.push(`Re-run one suite: \`node ${bad[0].file}\``);
}
const skips = results.filter((r) => r.skipped);
if (skips.length) lines.push(``, `## Skipped parts`, ...skips.map((r) => `- ${r.file}: ${(r.output.match(/.*SKIP.*/) || [""])[0].trim()}`));

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "latest.md"), lines.join("\n") + "\n");
fs.writeFileSync(path.join(OUT, "latest.json"), JSON.stringify({ env, results: results.map(({ output, ...r }) => ({ ...r, tail: output.split("\n").slice(-15) })) }, null, 2));
fs.appendFileSync(path.join(OUT, "history.log"), `${env.when} commit=${env.commit} ${bad.length ? "FAILED: " + bad.map((r) => r.file).join(",") : "ok"} suites=${results.length}\n`);

console.log(lines.join("\n"));
console.log(`\nReport: ${path.join(OUT, "latest.md")}`);
process.exit(bad.length ? 1 : 0);
