/**
 * lib/ratelimit.js — small sliding-window limiter, per serverless instance.
 *
 * Honest limits: serverless instances don't share memory, so this slows a single
 * visitor hammering one instance; it is not a hard global cap. Vercel's own
 * firewall/rate-limit rules are the backstop (set in the dashboard). The visitor's
 * address is hashed and held in memory only; it is never written anywhere.
 */
const crypto = require("crypto");

function createLimiter({ limit = 20, windowMs = 60000, now = () => Date.now(), maxKeys = 5000 } = {}) {
  const hits = new Map();
  return {
    check(rawKey) {
      const key = crypto.createHash("sha256").update(String(rawKey || "unknown")).digest("hex").slice(0, 16);
      const t = now();
      const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (arr.length >= limit) {
        hits.set(key, arr);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (t - arr[0])) / 1000)) };
      }
      arr.push(t);
      hits.set(key, arr);
      if (hits.size > maxKeys) for (const k of hits.keys()) { hits.delete(k); if (hits.size <= maxKeys / 2) break; }
      return { ok: true };
    },
  };
}

function clientKey(req) {
  const xff = req && req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"]);
  return String(xff || "unknown").split(",")[0].trim();
}

module.exports = { createLimiter, clientKey };
