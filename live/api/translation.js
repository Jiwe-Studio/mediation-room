/**
 * api/translation.js — the redacted translation accounts shown at stage 3.
 *
 * The text is real testimony, so it is never stored in this public
 * repository. It lives in the Vercel environment variable STAGE3_ACCOUNTS:
 * a JSON array of { "excerpt": "T06", "paragraphs": ["...", "..."] }, with
 * every identifying detail already replaced by [withheld to protect identity]
 * and approved by Donkosira.
 *
 * Fails closed: if the variable is missing or malformed, the page keeps
 * stage 3 as "held by Donkosira" and shows no text.
 */
const MAX_ACCOUNTS = 6;
const MAX_PARAGRAPHS = 30;
const MAX_CHARS = 2000;

function parseAccounts(raw) {
  let data;
  try {
    data = JSON.parse(raw || "");
  } catch (e) {
    return null;
  }
  if (!Array.isArray(data) || !data.length) return null;
  const out = [];
  for (const a of data.slice(0, MAX_ACCOUNTS)) {
    if (!a || !Array.isArray(a.paragraphs)) return null;
    const paragraphs = a.paragraphs
      .filter((p) => typeof p === "string" && p.trim())
      .slice(0, MAX_PARAGRAPHS)
      .map((p) => p.slice(0, MAX_CHARS));
    if (!paragraphs.length) return null;
    const excerpt = typeof a.excerpt === "string" && /^T\d{1,3}$/.test(a.excerpt) ? a.excerpt : null;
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
  const accounts = parseAccounts(process.env.STAGE3_ACCOUNTS);
  if (!accounts) {
    res.status(404).json({ error: "unavailable" });
    return;
  }
  res.status(200).json({ accounts });
};

module.exports.parseAccounts = parseAccounts;
