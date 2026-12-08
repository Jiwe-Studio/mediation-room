/**
 * api/avatar.js — the only answer path for the Mediation Room avatar
 * (index.html / room.js).
 *
 * Calls the OpenRouter preset that holds the approved, anonymised testimony
 * (AVATAR_PRESET_NAME, default @preset/mediation-room-voice-3). The key stays
 * here on the server.
 *
 * Fails closed. If OpenRouter cannot be reached, times out, refuses, or
 * returns anything that is not a well-formed answer, the browser gets
 * { error: "unavailable" } and the avatar says it cannot answer. There is no
 * fallback to other content, and model output that fails the checks is never
 * passed on or echoed in an error, because it may contain testimony.
 *
 * Deliberately never logs the question: visitors may type personal things.
 */

const { createLimiter, clientKey } = require("../lib/ratelimit.js");

const MAX_QUESTION_CHARS = 500;
// Every request spends OpenRouter budget, so cap how fast one address can ask (per serverless
// instance; set a Vercel firewall rate-limit rule as the global backstop).
const limiter = createLimiter({ limit: 10, windowMs: 60000 });

// The excerpt ids the approved testimony actually has. The page says "15 approved excerpts", so the
// default is T01..T15. Override with AVATAR_EXCERPT_IDS="T01,T02,..." if the preset uses other ids.
function validExcerptIds(env = process.env) {
  const raw = env.AVATAR_EXCERPT_IDS;
  if (raw && raw.trim()) return new Set(raw.split(",").map((x) => x.trim()).filter(Boolean));
  return new Set(Array.from({ length: 15 }, (_, i) => "T" + String(i + 1).padStart(2, "0")));
}
const TIMEOUT_MS = 25000;
const TYPES = new Set(["refusal", "match", "unknown"]);
const LABEL_IDS = new Set([
  "testimony", "pattern", "context", "withheld", "unknown", "interpretation", "process", "reflection",
]);

// Some models leak chat-template tokens before the JSON body; the contract
// is a single JSON object, so take the outermost {...} span.
function extractJsonObject(raw) {
  const trimmed = (raw || "").trim();
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first === -1 || last === -1 || last < first) return null;
  try {
    return JSON.parse(trimmed.slice(first, last + 1));
  } catch (e) {
    return null;
  }
}

const isText = (v) => typeof v === "string" && v.trim().length > 0;

// Returns a cleaned answer with only the fields the page uses, or null.
function checkAnswer(json, ids = validExcerptIds()) {
  if (!json || !TYPES.has(json.type)) return null;
  if (json.type === "refusal") {
    if (!isText(json.answer)) return null;
    return {
      type: "refusal",
      id: String(json.id || ""),
      rule: isText(json.rule) ? json.rule : "",
      answer: json.answer,
      rationale: isText(json.rationale) ? json.rationale : "",
    };
  }
  if (json.type === "match") {
    if (!isText(json.answer)) return null;
    const label = LABEL_IDS.has(json.label) ? json.label : null;
    if (!label) return null;
    // A quote must point at a real excerpt: the model's word that something is "from the testimony"
    // is not enough. Cites to ids that do not exist are dropped; a quote whose own id does not exist is refused.
    const claimsExcerpt = label === "testimony" || json.source === "excerpt";
    if (claimsExcerpt && !ids.has(String(json.id || ""))) return null;
    const cites = Array.isArray(json.cites)
      ? json.cites.filter((c) => typeof c === "string" && ids.has(c)).slice(0, 8)
      : [];
    return {
      type: "match",
      id: String(json.id || ""),
      source: String(json.source || ""),
      label,
      answer: json.answer,
      cites,
    };
  }
  const suggestions = Array.isArray(json.suggestions)
    ? json.suggestions.filter((s) => s && isText(s.text)).slice(0, 3).map((s) => ({ text: s.text }))
    : [];
  return { type: "unknown", suggestions };
}

function unavailable(res, status) {
  res.status(status).json({ error: "unavailable" });
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const { question } = req.body || {};
  if (!isText(question)) {
    res.status(400).json({ error: "missing question" });
    return;
  }
  if (question.length > MAX_QUESTION_CHARS) {
    res.status(400).json({ error: "question too long" });
    return;
  }

  const rl = limiter.check(clientKey(req));
  if (!rl.ok) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "too many requests" });
    return;
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    console.error("avatar: OPENROUTER_API_KEY not set");
    unavailable(res, 503);
    return;
  }
  const preset = process.env.AVATAR_PRESET_NAME || "@preset/mediation-room-voice-3";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: preset, messages: [{ role: "user", content: question }] }),
      signal: controller.signal,
    });
    if (!upstream.ok) {
      // Status only: the body can describe the request.
      console.error("avatar: OpenRouter responded", upstream.status);
      unavailable(res, 503);
      return;
    }
    const data = await upstream.json();
    const answer = checkAnswer(extractJsonObject(data.choices?.[0]?.message?.content));
    if (!answer) {
      console.error("avatar: model output failed the answer checks");
      unavailable(res, 503);
      return;
    }
    res.status(200).json(answer);
  } catch (e) {
    console.error("avatar: OpenRouter unreachable:", e.name);
    unavailable(res, 503);
  } finally {
    clearTimeout(timer);
  }
};

module.exports.checkAnswer = checkAnswer;
module.exports.validExcerptIds = validExcerptIds;
module.exports._limiter = limiter;
module.exports.extractJsonObject = extractJsonObject;
