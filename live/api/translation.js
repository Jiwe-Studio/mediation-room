/**
 * api/translation.js — the redacted translation accounts shown at stage 3.
 *
 * The text is real testimony, so it is never stored in this public
 * repository. It lives in the Vercel environment variable STAGE3_ACCOUNTS:
 * a JSON array of { "excerpt": "T06", "paragraphs": ["...", "..."] }, with
 * every identifying detail already replaced by [withheld to protect identity]
 * and approved by Donkosira.
 *
 * Fails closed: if the variable is missing, malformed or over any limit, the page
 * keeps stage 3 as "held by Donkosira" and shows no text. Nothing is ever cut short:
 * a too-long paragraph, too many accounts or an oversized variable rejects the whole
 * set (and logs which limit, never the text), so a visitor cannot be shown half a sentence.
 */
const { createLimiter, clientKey } = require("../lib/ratelimit.js");
const { validExcerptIds } = require("../lib/excerpt-ids.js");

const MAX_RAW_CHARS = 60000; // Vercel allows about 64 KB of environment variables in total
const MAX_ACCOUNTS = 6;
const MAX_PARAGRAPHS = 30;
const MAX_CHARS = 2000;

const limiter = createLimiter({ limit: 30, windowMs: 60000 });

function reject(why) {
  console.error("translation: STAGE3_ACCOUNTS rejected:", why);
  return null;
}

function parseAccounts(raw, ids = validExcerptIds()) {
  if (!raw) return null;
  if (raw.length > MAX_RAW_CHARS) return reject(`variable is ${raw.length} characters, limit ${MAX_RAW_CHARS}`);
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return reject("not valid JSON");
  }
  if (!Array.isArray(data) || !data.length) return reject("not a non-empty list");
  if (data.length > MAX_ACCOUNTS) return reject(`${data.length} accounts, limit ${MAX_ACCOUNTS}`);
  const out = [];
  for (let i = 0; i < data.length; i++) {
    const a = data[i];
    if (!a || !Array.isArray(a.paragraphs)) return reject(`account ${i + 1} has no paragraphs list`);
    const paragraphs = a.paragraphs.filter((p) => typeof p === "string" && p.trim());
    if (!paragraphs.length) return reject(`account ${i + 1} has no text`);
    if (paragraphs.length > MAX_PARAGRAPHS) return reject(`account ${i + 1} has ${paragraphs.length} paragraphs, limit ${MAX_PARAGRAPHS}`);
    const long = paragraphs.findIndex((p) => p.length > MAX_CHARS);
    if (long !== -1) return reject(`account ${i + 1} paragraph ${long + 1} is ${paragraphs[long].length} characters, limit ${MAX_CHARS}`);
    // The label says the avatar can quote this account, so it must name a real excerpt.
    const excerpt = typeof a.excerpt === "string" && ids.has(a.excerpt) ? a.excerpt : null;
    if (a.excerpt && !excerpt) console.error(`translation: account ${i + 1} names an unknown excerpt id; label dropped`);
    out.push({ excerpt, paragraphs });
  }
  return out;
}

module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }
  const rl = limiter.check(clientKey(req));
  if (!rl.ok) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    res.status(429).json({ error: "too many requests" });
    return;
  }
  const accounts = parseAccounts(process.env.STAGE3_ACCOUNTS);
  if (!accounts) {
    res.status(404).json({ error: "unavailable" });
    return;
  }
  res.status(200).json({ accounts });
};

module.exports.parseAccounts = parseAccounts;
module.exports._limiter = limiter;
