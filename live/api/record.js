/** api/record.js — the record the one-page viewer shows. Read-only, no visitor input. */
const { getRecord } = require("../lib/record-source.js");
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.status(405).json({ error: "method not allowed" }); return; }
  try { res.status(200).json(getRecord()); }
  catch (e) { console.error("record failed to load:", e.message); res.status(503).json({ error: "unavailable" }); }
};
