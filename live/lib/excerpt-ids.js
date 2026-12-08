/**
 * lib/excerpt-ids.js — the excerpt ids the approved testimony actually has.
 * The page says "15 approved excerpts", so the default is T01..T15. Override with
 * AVATAR_EXCERPT_IDS="T01,T02,..." if the preset uses other ids. Shared by the avatar
 * route (quotes and cites must point at a real excerpt) and the stage 3 route (labels).
 */
function validExcerptIds(env = process.env) {
  const raw = env.AVATAR_EXCERPT_IDS;
  if (raw && raw.trim()) return new Set(raw.split(",").map((x) => x.trim()).filter(Boolean));
  return new Set(Array.from({ length: 15 }, (_, i) => "T" + String(i + 1).padStart(2, "0")));
}
module.exports = { validExcerptIds };
