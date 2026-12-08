/**
 * test-store.js — the datastore. Runs on the in-memory twin always, and against the
 * real cluster (database "mediation_test", wiped afterwards) when MONGODB_URI_TEST or
 * ../admin/.env.local is present. Prints SKIP, not PASS, when the cluster is unavailable.
 */
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const S = require("./lib/store.js");

let pass = 0, fail = 0;
const failures = [];
async function t(name, fn) {
  try { await fn(); pass++; console.log("  ok   " + name); }
  catch (e) { fail++; failures.push(name); console.log("  FAIL " + name + "\n       " + e.message); }
}

const pack = (n) => ({ schema: 1, origin: "synthetic", n });

async function contract(label, make) {
  console.log(label);
  const s = await make();
  await t("publish starts at v1 and is readable", async () => {
    assert.strictEqual(await s.getPublished(), null);
    assert.strictEqual(await s.publish(pack(1), "max", "first"), 1);
    const p = await s.getPublished();
    assert.strictEqual(p.version, 1); assert.strictEqual(p.pack.n, 1); assert.strictEqual(p.publishedBy, "max");
  });
  await t("second publish bumps version; history keeps both", async () => {
    assert.strictEqual(await s.publish(pack(2), "max"), 2);
    const v = await s.listVersions();
    assert.deepStrictEqual(v.map((x) => x.version), [1, 2]);
    assert.ok(!("pack" in v[0]), "version list must not carry pack content");
  });
  await t("rollback republishes an old pack as a new version", async () => {
    assert.strictEqual(await s.rollbackTo(1, "max"), 3);
    assert.strictEqual((await s.getPublished()).pack.n, 1);
    await assert.rejects(() => s.rollbackTo(99, "max"), /no such version/);
  });
  await t("off switch defaults on and can be set", async () => {
    assert.strictEqual((await s.getSettings()).enabled, true);
    await s.setSettings({ enabled: false }, "max");
    assert.strictEqual((await s.getSettings()).enabled, false);
    await s.setSettings({ enabled: true }, "max");
  });
  await t("draft saves and reads back", async () => {
    await s.saveDraft(pack(7), "max");
    assert.strictEqual((await s.getDraft()).pack.n, 7);
  });
  await t("session events store masked text, expiry set, token only hashed", async () => {
    const { token, tokenHash } = S.newSessionToken();
    await s.insertSessionEvent({ sessionId: "s1", tokenHash, seq: 1, kind: "turn", question: "mail me at a.b@example.com or +254 712 345 678, see https://x.org @handle", label: "grounded", entryId: "q1", refused: false, engine: "local" });
    const all = await s.listSessions();
    const e = all.find((x) => x.sessionId === "s1");
    assert.ok(e.expiresAt > e.createdAt);
    assert.ok(!/example\.com|712|x\.org|@handle/.test(e.question), e.question);
    assert.ok(/\[email removed\]/.test(e.question) && /\[number removed\]/.test(e.question) && /\[link removed\]/.test(e.question) && /\[handle removed\]/.test(e.question));
    assert.ok(!JSON.stringify(e).includes(token));
    assert.strictEqual(await s.deleteSession("s1", "wrong-token"), 0);
    assert.strictEqual(await s.deleteSession("s1", token), 1);
  });
  await t("feedback answers are masked and capped", async () => {
    await s.insertSessionEvent({ sessionId: "s2", kind: "feedback", answers: { after: "call 0712345678 please " + "x".repeat(3000) } });
    const e = (await s.listSessions()).find((x) => x.sessionId === "s2");
    assert.ok(e.answers.after.length <= 1600 && !/0712345678/.test(e.answers.after));
  });
  await t("invalid events are rejected", async () => {
    await assert.rejects(() => s.insertSessionEvent({ kind: "turn" }), /sessionId/);
    await assert.rejects(() => s.insertSessionEvent({ sessionId: "x", kind: "nope" }), /kind/);
  });
  return s;
}

(async () => {
  await contract("memory store", async () => S.createMemoryStore());

  console.log("pure helpers");
  await t("ttl default is 120 days", () => {
    const d = S.buildSessionEvent({ sessionId: "a", kind: "meta" }, { now: new Date("2026-01-01T00:00:00Z") });
    assert.strictEqual(+d.expiresAt - +d.createdAt, 120 * 86400000);
    assert.strictEqual(S.SESSION_TTL_DAYS_DEFAULT, 120);
  });
  await t("masking leaves ordinary sentences alone", () => {
    const s = "Why was it hard to speak openly in 2019, and who decided?";
    assert.strictEqual(S.maskContacts(s), s);
  });

  console.log("connection retry");
  await t("a failed connect is not cached: the next call retries", async () => {
    const { MongoClient } = require("mongodb");
    const orig = MongoClient.prototype.connect; let calls = 0;
    MongoClient.prototype.connect = function () { calls++; return calls === 1 ? Promise.reject(new Error("boom")) : Promise.resolve(this); };
    try {
      const ms = S.createMongoStore("mongodb://127.0.0.1:1/x", "d");
      await assert.rejects(() => ms.getSettings(), /boom/);
      const calledBefore = calls;
      await ms.getSettings().catch(() => {}); // second call must attempt connect again (it may fail later on the query, not on a cached rejection)
      assert.ok(calls > calledBefore, "connect was not retried");
      await ms.close();
    } finally { MongoClient.prototype.connect = orig; }
  });

  // real cluster
  let uri = process.env.MONGODB_URI_TEST;
  if (!uri) {
    try {
      const env = fs.readFileSync(path.join(__dirname, "..", "admin", ".env.local"), "utf8");
      const m = env.match(/^MONGODB_URI=(.*)$/m); if (m) uri = m[1].trim();
    } catch (e) { /* no file */ }
  }
  if (!uri) {
    console.log("mongo store\n  SKIP no MONGODB_URI_TEST and no admin/.env.local (not a failure)");
  } else {
    const DB = "mediation_test";
    let s;
    try {
      s = S.createMongoStore(uri, DB);
      await s.ensureIndexes();
    } catch (e) {
      fail++; failures.push("mongo connect"); console.log("mongo store\n  FAIL connect: " + String(e.message).replace(/\/\/[^@]*@/, "//***@"));
    }
    if (s) {
      const { MongoClient } = require("mongodb");
      const c = new MongoClient(uri); await c.connect(); await c.db(DB).dropDatabase(); await c.close();
      await s.close();
      s = S.createMongoStore(uri, DB); await s.ensureIndexes();
      await contract("mongo store (Atlas, database mediation_test)", async () => s);
      await t("TTL index exists on sessions.expiresAt", async () => {
        const c2 = new MongoClient(uri); await c2.connect();
        const idx = await c2.db(DB).collection("sessions").indexes();
        await c2.db(DB).dropDatabase(); await c2.close();
        assert.ok(idx.some((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0), JSON.stringify(idx.map((i) => i.name)));
      });
      await s.close();
    }
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log("failed: " + failures.join("; ")); process.exit(1); }
})();
