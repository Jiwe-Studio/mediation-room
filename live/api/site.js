/**
 * api/site.js — tells the page which mode this deployment runs in.
 *
 * SITE_MODE is a deploy-level environment variable: "synthetic" (default)
 * or "real". A visitor cannot change it. In "real" mode the page shows the
 * real-testimony copy (site-copy.js) and answers only from the real preset
 * via api/mediate.js, with no fallback to synthetic content.
 */
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const mode = process.env.SITE_MODE === "real" ? "real" : "synthetic";
  res.status(200).json({ mode });
};
