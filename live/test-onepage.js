// Static checks on one-page/index.html: what the page may talk to and how it prints text. Run: node test-onepage.js
const fs = require("fs"), assert = require("assert");
const html = fs.readFileSync(__dirname + "/one-page/index.html", "utf8");
let pass = 0, fail = 0;
function t(n, f) { try { f(); pass++; console.log("  ok   " + n); } catch (e) { fail++; console.log("  FAIL " + n + "\n       " + e.message); } }
t("only the two record endpoints are fetched", () => {
  const urls = [...html.matchAll(/fetch\(\s*'([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(urls, ["/api/ask-record", "/api/record"]);
});
t("no eval, storage, cookies, beacons or sockets", () => { for (const w of ["eval(", "new Function", "localStorage", "sessionStorage", "document.cookie", "sendBeacon", "WebSocket", "XMLHttpRequest"]) assert.ok(!html.includes(w), w); });
t("record text is placed with textContent, never innerHTML", () => {
  assert.ok(/span\.className='quote'; span\.textContent=/.test(html));
  assert.ok(/var t=document\.createElement\('span'\); t\.textContent=body/.test(html));
});
t("every innerHTML write that includes record data goes through esc()", () => {
  // Lines that build markup from record-derived fields (verb, question, silence lines, why, title).
  const lines = html.split("\n").filter((l) => /innerHTML\s*=\s*(?!'')/.test(l) && /(x\.verb|x\.q\b|a\.verb|a\.silence|sg\.why|rec\.title)/.test(l));
  assert.ok(lines.length >= 3, "the check found too few lines to be meaningful");
  for (const l of lines) assert.ok(/esc\(/.test(l) || /textContent/.test(l), "unescaped: " + l.trim().slice(0, 90));
});
t("failure shows an unavailable state, not remembered content", () => { assert.ok(html.includes("Nothing has been answered from memory.")); assert.ok(html.includes("The record is not available right now.")); });
t("reduced motion is respected", () => { assert.ok(html.includes("prefers-reduced-motion")); });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
