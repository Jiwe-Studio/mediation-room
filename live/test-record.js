// Record engine + record APIs. Offline. Run: node test-record.js
const assert = require("assert");
const E = require("./lib/record-engine.js");
const rec = JSON.parse(JSON.stringify(require("./packs/record.synthetic.json")));
const src = require("./lib/record-source.js");
const getRec = require("./api/record.js"), ask = require("./api/ask-record.js");

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log("  ok   " + name); } catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); } }
function call(h, req) { let out; const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(b) { out = { status: this.statusCode, body: b }; } }; h(req, res); return out; }

console.log("validation");
t("synthetic record is valid", () => assert.deepStrictEqual(E.validateRecord(rec), []));
t("duplicate id rejected", () => { const r = JSON.parse(JSON.stringify(rec)); r.segments[1].id = "s1"; assert.ok(E.validateRecord(r).some((e) => /duplicate/.test(e))); });
t("dropped segment without a why rejected", () => { const r = JSON.parse(JSON.stringify(rec)); delete r.segments.find((s) => s.id === "s6").why; assert.ok(E.validateRecord(r).some((e) => /needs a why/.test(e))); });
t("note state without a note rejected", () => { const r = JSON.parse(JSON.stringify(rec)); delete r.segments.find((s) => s.id === "s3").note; assert.ok(E.validateRecord(r).some((e) => /needs a note/.test(e))); });
t("unknown tag and bad end segment rejected", () => { const r = JSON.parse(JSON.stringify(rec)); r.segments[0].tags = ["nope"]; r.end.segment = "zz"; const e = E.validateRecord(r); assert.ok(e.some((x) => /unknown tag/.test(x)) && e.some((x) => /end.segment/.test(x))); });
t("real-origin text mentioning synthetic rejected", () => { const r = JSON.parse(JSON.stringify(rec)); r.origin = "real-anonymised"; r.segments[0].text = "this is synthetic"; assert.ok(E.validateRecord(r).some((e) => /synthetic/.test(e))); });
t("topics without keywords, end without triggers, missing chips are rejected", () => {
  const r = JSON.parse(JSON.stringify(rec)); delete r.topics[0].keywords; delete r.end.triggers; delete r.chips;
  const e = E.validateRecord(r).join(" | ");
  assert.ok(/keywords/.test(e) && /end\.triggers/.test(e) && /chips/.test(e), e);
});
t("error messages never echo segment text", () => { const r = JSON.parse(JSON.stringify(rec)); r.origin = "real-anonymised"; r.segments[0].text = "SECRETWORD synthetic"; assert.ok(!E.validateRecord(r).join(" ").includes("SECRETWORD")); });

console.log("answers");
const partsText = (a) => a.parts.map((p) => p.f ?? p.q ?? p.note).join("|");
t("locate: quotes only the papers-tagged segment", () => { const a = E.answer(rec, "What does the record say about the papers?"); assert.strictEqual(a.verb, "Locate"); assert.deepStrictEqual(a.parts.filter((p) => p.q).map((p) => p.q), ["s4"]); });
t("locate flags a line left out of the archive", () => { const a = E.answer(rec, "tell me about the neighbours"); assert.ok(a.parts.some((p) => p.f === E.FRAMING.leftOut)); });
t("compare lists dropped sentences and the untranslatable phrase", () => { const a = E.answer(rec, "What did the public archive leave out?"); assert.deepStrictEqual(a.parts.filter((p) => p.q).map((p) => p.q), ["s6", "s7"]); assert.deepStrictEqual(a.parts.filter((p) => p.note).map((p) => p.note), ["s3"]); });
t("compare about a topic with nothing dropped says so", () => { const a = E.answer(rec, "what did they cut about the clerk"); assert.strictEqual(a.parts[0].f, E.FRAMING.keptAll); });
t("free text 'did they cut ... neighbours' is a compare, not silence", () => { const a = E.answer(rec, "what did they cut about the neighbours"); assert.strictEqual(a.verb, "Compare"); });
t("notice finds the pattern topic in order", () => { const a = E.answer(rec, "What keeps coming up?"); assert.deepStrictEqual(a.parts.filter((p) => p.q).map((p) => p.q), ["s4", "s5", "s7"]); assert.ok(a.parts[0].f.includes("waiting three times")); });
t("question the record ends on gets the boundary silence", () => { const a = E.answer(rec, "Did the papers ever come?"); assert.ok(a.silence && a.silence.boundary === "q1"); assert.ok(a.silence.lines[1].includes("will not supply")); });
t("unknown question gets generic silence", () => { const a = E.answer(rec, "where did she go next"); assert.ok(a.silence && !a.silence.boundary); });
t("empty and odd input does not throw", () => { for (const q of ["", "   ", "???", "a".repeat(1000), "<script>", null, undefined]) E.answer(rec, q); });

console.log("provenance by construction");
const FIXED = new Set(Object.values(E.FRAMING).filter((v) => typeof v === "string"));
const probes = ["papers", "clerk", "younger names", "neighbours", "word", "what did you leave out", "what keeps coming up", "did the papers ever come", "random", "leave out about the neighbours", "leave out about the word"];
t("every part is a fixed template or an existing segment id", () => {
  for (const q of probes) { const a = E.answer(rec, q); for (const p of (a.parts || [])) {
    if (p.f !== undefined) assert.ok(FIXED.has(p.f) || /^(The public archive dropped|The record comes back to)/.test(p.f), `unexpected framing for "${q}": ${p.f}`);
    else assert.ok(rec.segments.some((s) => s.id === (p.q || p.note)), "unknown segment"); } }
});
t("no answer echoes the visitor's words", () => { const a = E.answer(rec, "ZZQQ unique marker about the papers"); assert.ok(!JSON.stringify(a).includes("ZZQQ")); });
t("a noted segment is never quoted as its original text", () => { const a = E.answer(rec, "tell me about the word"); assert.ok(a.parts.some((p) => p.note === "s3") && !a.parts.some((p) => p.q === "s3")); });

console.log("APIs");
t("GET /api/record serves the record; other methods refused", () => { assert.strictEqual(call(getRec, { method: "GET" }).status, 200); assert.strictEqual(call(getRec, { method: "POST" }).status, 405); });
t("POST /api/ask-record validates input", () => {
  assert.strictEqual(call(ask, { method: "GET" }).status, 405);
  assert.strictEqual(call(ask, { method: "POST" }).status, 400);
  assert.strictEqual(call(ask, { method: "POST", body: { question: 5 } }).status, 400);
  assert.strictEqual(call(ask, { method: "POST", body: { question: "x".repeat(301) } }).status, 400);
  assert.strictEqual(call(ask, { method: "POST", body: { question: "papers" } }).status, 200);
});
t("an unknown RECORD_SOURCE fails closed with 503, then recovers", () => {
  process.env.RECORD_SOURCE = "elsewhere"; src.resetForTests();
  const o = console.error; console.error = () => {};
  try { assert.strictEqual(call(getRec, { method: "GET" }).status, 503); assert.strictEqual(call(ask, { method: "POST", body: { question: "papers" } }).status, 503); } finally { console.error = o; }
  delete process.env.RECORD_SOURCE; src.resetForTests(); assert.strictEqual(call(getRec, { method: "GET" }).status, 200);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
