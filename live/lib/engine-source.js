/**
 * lib/engine-source.js — decides which content pack the server answers from.
 *
 * The pack is chosen by a deploy-level environment variable. Nothing a
 * visitor sends (query string, body field, header) can influence it, so
 * there is no URL a visitor could use to reach a different pack.
 *
 * "synthetic" (default) serves the public pack in this repo. "store" serves the
 * published pack from the private datastore. Any other value fails closed: the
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

// ---- the private pack, served from the datastore ---------------------------
// CONTENT_PACK=store makes the server answer from the published pack in MongoDB.
// Everything fails closed: no published pack, an invalid pack, an unreachable
// datastore or the off switch all produce "unavailable", never a fallback to
// the synthetic pack (which would put the wrong content under a real label).
const PACK_TTL_MS = 60 * 1000;
const SETTINGS_TTL_MS = 15 * 1000;
let storeOverride = null;
let storeCache = { engine: null, version: null, at: 0, settings: null, settingsAt: 0 };

function currentSource() {
  return process.env.CONTENT_PACK || "synthetic";
}
function getStore() {
  if (storeOverride) return storeOverride;
  return require("./store.js").createStoreFromEnv();
}
let liveStore = null;
function store() {
  if (storeOverride) return storeOverride;
  if (!liveStore) liveStore = getStore();
  return liveStore;
}

async function getEngineAsync(now = Date.now()) {
  if (currentSource() !== "store") return { engine: getEngine(), enabled: true, source: currentSource() };
  const st = store();
  if (!storeCache.settings || now - storeCache.settingsAt > SETTINGS_TTL_MS) {
    storeCache.settings = await st.getSettings();
    storeCache.settingsAt = now;
  }
  if (!storeCache.settings.enabled) return { engine: null, enabled: false, source: "store" };
  if (!storeCache.engine || now - storeCache.at > PACK_TTL_MS) {
    const published = await st.getPublished();
    if (!published || !published.pack) throw new Error("no published pack");
    if (storeCache.engine && storeCache.version === published.version) {
      storeCache.at = now;
    } else {
      storeCache.engine = createEngine(published.pack); // validates; throws on a bad pack
      storeCache.version = published.version;
      storeCache.at = now;
    }
  }
  return { engine: storeCache.engine, enabled: true, source: "store", version: storeCache.version };
}

function resetEngineForTests() {
  cached = null;
  storeOverride = null;
  liveStore = null;
  storeCache = { engine: null, version: null, at: 0, settings: null, settingsAt: 0 };
}
function setStoreForTests(s) {
  storeOverride = s;
}

module.exports = { getEngine, getEngineAsync, currentSource, resetEngineForTests, setStoreForTests };
