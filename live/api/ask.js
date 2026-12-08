/**
 * api/ask.js — deterministic matcher, served from the server.
 *
 * The same engine the browser runs, but here the content pack lives on the
 * server and the browser only ever receives the single answer it asked for,
 * never the whole bank. No third-party model is involved, so nothing in the
 * pack leaves this deployment.
 *
 * Deliberately never logs the question: visitors may type personal things.
 */
const { getEngine } = require("../lib/engine-source.js");

const MAX_QUESTION_CHARS = 500;

module.exports = (req, res) => {
  // Real-testimony deployments answer only through api/mediate.js. This
  // route serves synthetic content, so it is switched off there.
  if (process.env.SITE_MODE === "real") {
    res.status(404).json({ error: "not available" });
    return;
  }
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const { question } = req.body || {};
  if (typeof question !== "string" || !question.trim()) {
    res.status(400).json({ error: "missing question" });
    return;
  }
  if (question.length > MAX_QUESTION_CHARS) {
    res.status(400).json({ error: "question too long" });
    return;
  }

  let engine;
  try {
    engine = getEngine();
  } catch (e) {
    // The message names pack fields/ids only, never content, so it is safe to log.
    console.error("content pack failed to load:", e.message);
    res.status(503).json({ error: "unavailable" });
    return;
  }

  res.status(200).json(engine.respondTo(question));
};
