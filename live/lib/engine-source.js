/**
 * lib/engine-source.js — decides which content pack the server answers from.
 *
 * The pack is chosen by a deploy-level environment variable. Nothing a
 * visitor sends (query string, body field, header) can influence it, so
 * there is no URL a visitor could use to reach a different pack.
 *
 * Only the public synthetic pack is wired in today. A real pack gets its own
 * branch here, deliberately and in one place, once there is a private
 * location for it to live. Until then any other value fails closed: the
 * server refuses to answer instead of quietly falling back to something.
 */
const { createEngine } = require("../matcher.js");

let cached = null;

function loadPack() {
  const source = process.env.CONTENT_PACK || "synthetic";
  if (source === "synthetic") return require("../packs/synthetic.json");
  throw new Error(`unknown CONTENT_PACK "${source}"`);
}

// Built once per server instance and reused. createEngine() validates the
// pack and throws if it is invalid, so a bad pack never serves a request.
function getEngine() {
  if (!cached) cached = createEngine(loadPack());
  return cached;
}

function resetEngineForTests() {
  cached = null;
}

module.exports = { getEngine, resetEngineForTests };
