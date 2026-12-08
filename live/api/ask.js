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
const { getEngineAsync, currentSource } = require("../lib/engine-source.js");
const { createLimiter, clientKey } = require("../lib/ratelimit.js");

const limiter = createLimiter({ limit: 20, windowMs: 60000 });

const MAX_QUESTION_CHARS = 500;

module.exports = async (req, res) => {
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

  // Rate limit only the private pack: that is the content worth protecting from scraping.
  if (currentSource() === "store") {
    const rl = limiter.check(clientKey(req));
    if (!rl.ok) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      res.status(429).json({ error: "too many requests" });
      return;
    }
  }

  let loaded;
  try {
    loaded = await getEngineAsync();
  } catch (e) {
    // The message names pack fields/ids only, never content, so it is safe to log.
    console.error("content pack failed to load:", e.message);
    res.status(503).json({ error: "unavailable" });
    return;
  }
  if (!loaded.enabled) {
    // The off switch. Distinct from an error so the page can say "paused", not "broken".
    res.status(503).json({ error: "paused" });
    return;
  }

  res.status(200).json(loaded.engine.respondTo(question));
};
