/**
 * api/ask-record.js — extractive answers about the record. No model, no logging of the question.
 * The response is a list of parts (framing templates and segment ids), never free text.
 */
const { getRecord } = require("../lib/record-source.js");
const { answer } = require("../lib/record-engine.js");
const MAX = 300;
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }
  const { question } = req.body || {};
  if (typeof question !== "string" || !question.trim()) { res.status(400).json({ error: "missing question" }); return; }
  if (question.length > MAX) { res.status(400).json({ error: "question too long" }); return; }
  let rec;
  try { rec = getRecord(); }
  catch (e) { console.error("record failed to load:", e.message); res.status(503).json({ error: "unavailable" }); return; }
  try { res.status(200).json(answer(rec, question)); }
  catch (e) { console.error("answering failed:", e.message); res.status(503).json({ error: "unavailable" }); }
};
