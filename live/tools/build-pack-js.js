#!/usr/bin/env node
/**
 * build-pack-js.js — regenerates packs/synthetic.pack.js from
 * packs/synthetic.json.
 *
 * The JSON file is the one source of truth for the synthetic pack. The
 * static page has no build step and loads scripts synchronously, so it can't
 * `require()` JSON; this writes a one-line `const SYNTHETIC_PACK = ...`
 * wrapper it can load with a plain <script> tag instead. test-pack.js fails
 * if the wrapper is out of date, so the two can't silently drift.
 *
 * Only the synthetic pack is ever turned into a browser file. A real pack
 * is served from a server and never ships to a browser.
 *
 * Usage: node tools/build-pack-js.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const JSON_PATH = path.join(ROOT, "packs", "synthetic.json");
const JS_PATH = path.join(ROOT, "packs", "synthetic.pack.js");

function renderWrapper(pack) {
  return (
    "// GENERATED FILE — do not edit. Source: packs/synthetic.json\n" +
    "// Regenerate with: node tools/build-pack-js.js\n" +
    "// Exists only so the static page can load the pack with a plain <script>\n" +
    "// tag. Servers read the JSON directly. Only the synthetic pack is ever\n" +
    "// shipped to a browser; real content is served from the server.\n" +
    `const SYNTHETIC_PACK = ${JSON.stringify(pack, null, 2)};\n`
  );
}

if (require.main === module) {
  const pack = JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
  fs.writeFileSync(JS_PATH, renderWrapper(pack));
  console.log(`wrote ${path.relative(process.cwd(), JS_PATH)}`);
}

module.exports = { renderWrapper, JSON_PATH, JS_PATH };
