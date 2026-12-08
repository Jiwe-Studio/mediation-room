/**
 * lib/record-source.js — which record the server serves. Chosen by a deploy setting only.
 * "synthetic" (default) serves packs/record.synthetic.json. Anything else fails closed
 * until a private-store branch is added here deliberately.
 */
const { validateRecord } = require("./record-engine.js");
let cached = null;
function getRecord() {
  const source = process.env.RECORD_SOURCE || "synthetic";
  if (source !== "synthetic") throw new Error(`unknown RECORD_SOURCE "${source}"`);
  if (!cached) {
    const rec = require("../packs/record.synthetic.json");
    const errors = validateRecord(rec);
    if (errors.length) throw new Error("invalid record: " + errors.join("; "));
    cached = rec;
  }
  return cached;
}
function resetForTests() { cached = null; }
module.exports = { getRecord, resetForTests };
