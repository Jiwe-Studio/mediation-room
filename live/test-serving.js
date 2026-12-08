// Serving the private pack: off switch, rate limit, fail-closed behaviour.
// Offline: uses the in-memory store. Run: node test-serving.js
const assert = require("assert");
const ask = require("./api/ask.js");
const es = require("./lib/engine-source.js");
const { createMemoryStore } = require("./lib/store.js");
const { createLimiter } = require("./lib/ratelimit.js");

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); }
}
function call(req) {
  return new Promise((resolve) => {
    const headers = {};
    const res = { statusCode: 200, setHeader(k, v) { headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, headers }); } };
    ask(req, res);
  });
}
const post = (question, ip) => call({ method: "POST", body: { question }, headers: ip ? { "x-forwarded-for": ip } : {} });

// A real-origin test pack: the synthetic pack with its origin changed and the
// "synthetic" labels replaced, so it validates the way a real pack must.
function realPack() {
  const p = JSON.parse(JSON.stringify(require("./packs/synthetic.json")));
  p.origin = "real-anonymised"; p.id = "test-real";
  const fix = (o) => { if (o && o.label === "synthetic") o.label = "interpretation"; };
  fix(p.voice_intro); p.qa.forEach(fix); p.process.forEach(fix); (p.greetings || []).forEach(fix);
  return p;
}

(async () => {
  console.log("limiter");
  await t("allows up to the limit, then refuses with retry-after, then recovers", () => {
    let clock = 0;
    const l = createLimiter({ limit: 3, windowMs: 1000, now: () => clock });
    assert.ok(l.check("a").ok && l.check("a").ok && l.check("a").ok);
    const r = l.check("a"); assert.ok(!r.ok && r.retryAfterSec >= 1);
    assert.ok(l.check("b").ok, "other visitors unaffected");
    clock = 1500; assert.ok(l.check("a").ok);
  });

  console.log("store-backed serving");
  process.env.CONTENT_PACK = "store";
  let s;
  const fresh = async () => { es.resetEngineForTests(); s = createMemoryStore(); es.setStoreForTests(s); };

  await t("no published pack -> 503 unavailable (never falls back to synthetic)", async () => {
    await fresh();
    const r = await post("who are you", "1.1.1.1");
    assert.strictEqual(r.status, 503); assert.strictEqual(r.body.error, "unavailable");
  });
  await t("published real pack is served", async () => {
    await fresh(); await s.publish(realPack(), "max");
    const r = await post("can you tell me her name", "1.1.1.2");
    assert.strictEqual(r.status, 200); assert.ok(r.body.rationale && r.body.rationale.length > 0);
  });
  await t("an invalid published pack fails closed", async () => {
    await fresh(); const bad = realPack(); bad.qa[0].label = "synthetic"; bad.origin = "real-anonymised";
    bad.qa[0].origin = "real-anonymised"; await s.publish(bad, "max");
    const r = await post("who are you", "1.1.1.3");
    assert.strictEqual(r.status, 503);
  });
  await t("off switch -> 503 paused, back on -> serves again", async () => {
    await fresh(); await s.publish(realPack(), "max");
    await s.setSettings({ enabled: false }, "max");
    let r = await post("who are you", "1.1.1.4");
    assert.strictEqual(r.status, 503); assert.strictEqual(r.body.error, "paused");
    es.resetEngineForTests(); es.setStoreForTests(s); await s.setSettings({ enabled: true }, "max");
    r = await post("who are you", "1.1.1.4"); assert.strictEqual(r.status, 200);
  });
  await t("datastore failure fails closed", async () => {
    await fresh(); s.getPublished = async () => { throw new Error("db down"); };
    const r = await post("who are you", "1.1.1.5"); assert.strictEqual(r.status, 503);
  });
  await t("rate limit: 21st request in a minute from one address gets 429", async () => {
    await fresh(); await s.publish(realPack(), "max");
    let last; for (let i = 0; i < 21; i++) last = await post("hello", "9.9.9.9");
    assert.strictEqual(last.status, 429); assert.ok(last.headers["retry-after"]);
    assert.strictEqual((await post("hello", "8.8.8.8")).status, 200);
  });
  await t("the question is never logged", async () => {
    await fresh(); await s.publish(realPack(), "max");
    const seen = []; const orig = console.error; console.error = (...a) => seen.push(a.join(" "));
    s.getSettings = async () => { throw new Error("boom"); };
    try { await post("my secret question 12345", "2.2.2.2"); } finally { console.error = orig; }
    assert.ok(!seen.join("\n").includes("12345"));
  });

  delete process.env.CONTENT_PACK; es.resetEngineForTests();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
