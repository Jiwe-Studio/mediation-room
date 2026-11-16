#!/usr/bin/env node
/**
 * serve.js — serves the scrub assistant on this computer only.
 *
 *   node serve.js          then open http://localhost:8200
 *
 * Listens on 127.0.0.1, so nothing else on the network can reach it, and
 * serves a fixed list of files, so a private standard file sitting in this
 * folder is never exposed. It stores nothing and logs no request bodies.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 8200;
const FILES = {
  "/": ["scrub.html", "text/html; charset=utf-8"],
  "/scrub.html": ["scrub.html", "text/html; charset=utf-8"],
  "/scrub-ui.js": ["scrub-ui.js", "text/javascript; charset=utf-8"],
  "/lib/scrub.js": ["lib/scrub.js", "text/javascript; charset=utf-8"],
  "/lib/sample.js": ["lib/sample.js", "text/javascript; charset=utf-8"],
};

http
  .createServer((req, res) => {
    const entry = req.method === "GET" ? FILES[new URL(req.url, "http://localhost").pathname] : null;
    if (!entry) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("Content-Type", entry[1]);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.end(fs.readFileSync(path.join(__dirname, entry[0])));
  })
  .listen(PORT, "127.0.0.1", () => console.log(`scrub assistant: http://localhost:${PORT}  (this computer only)`));
