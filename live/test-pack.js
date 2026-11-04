// Tests for the content-pack machinery: schema validation, the generated
// browser wrapper, and createEngine(). Run: node test-pack.js
const fs = require("fs");
const m = require("./matcher.js");
const { renderWrapper, JSON_PATH, JS_PATH } = require("./tools/build-pack-js.js");

let pass = 0;
let fail = 0;
function check(desc, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    pass++;
    console.log(`OK   ${desc}`);
  } else {
    fail++;
    console.log(`FAIL ${desc}  (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

const clone = (o) => JSON.parse(JSON.stringify(o));
const synthetic = JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
const errorsOf = (pack) => m.validatePack(pack).errors;
const warningsOf = (pack) => m.validatePack(pack).warnings;

// --- the shipped synthetic pack ---
check("synthetic pack has no validation errors", errorsOf(synthetic), []);
check("synthetic pack has no validation warnings", warningsOf(synthetic), []);
check(
  "browser wrapper is up to date with synthetic.json (run: node tools/build-pack-js.js)",
  fs.readFileSync(JS_PATH, "utf8") === renderWrapper(synthetic),
  true
);

// --- validator rejects malformed packs ---
check("null is rejected", errorsOf(null).length > 0, true);
check("array is rejected", errorsOf([]).length > 0, true);
{
  const p = clone(synthetic); p.schema = 2;
  check("wrong schema version is rejected", errorsOf(p).some((e) => /schema/.test(e)), true);
}
{
  const p = clone(synthetic); p.origin = "maybe-real";
  check("unknown origin is rejected", errorsOf(p).some((e) => /origin/.test(e)), true);
}
{
  const p = clone(synthetic); p.process = p.process.filter((e) => e.id !== "p1");
  check('missing process entry "p1" is rejected', errorsOf(p).some((e) => /p1/.test(e)), true);
}
{
  const p = clone(synthetic); p.qa[0].label = "not-a-label";
  check("unknown label id is rejected", errorsOf(p).some((e) => /label/.test(e)), true);
}
{
  const p = clone(synthetic); p.qa[1].id = p.qa[0].id;
  check("duplicate id is rejected", errorsOf(p).some((e) => /duplicate/.test(e)), true);
}
{
  const p = clone(synthetic); p.qa[0].answer = "  ";
  check("blank answer is rejected", errorsOf(p).some((e) => /answer/.test(e)), true);
}
{
  const p = clone(synthetic); p.greetings = [];
  check("empty greetings is rejected", errorsOf(p).some((e) => /greetings/.test(e)), true);
}
{
  const p = clone(synthetic); delete p.voice_intro;
  check("missing voice_intro is rejected", errorsOf(p).some((e) => /voice_intro/.test(e)), true);
}

// --- origin truthfulness: real content must not present itself as synthetic ---
{
  const p = clone(synthetic); p.origin = "real-anonymised";
  check(
    'real-anonymised pack with "synthetic"-labelled entries is rejected',
    errorsOf(p).some((e) => /labelled "synthetic"/.test(e)),
    true
  );
}
{
  const p = clone(synthetic); p.origin = "real-anonymised";
  p.voice_intro.label = "context";
  p.qa.forEach((e) => { if (e.label === "synthetic") e.label = "context"; });
  p.process.forEach((e) => { if (e.label === "synthetic") e.label = "process"; });
  check("relabelled real pack has no errors", errorsOf(p), []);
  check(
    'real pack that still says "synthetic" in its text only warns',
    warningsOf(p).length > 0,
    true
  );
}
{
  // Mixed banks are allowed, but each real-origin entry is held to the rule
  // on its own, even inside a pack whose default origin is synthetic.
  const p = clone(synthetic);
  const i = p.qa.findIndex((e) => e.label === "synthetic");
  p.qa[i].origin = "real-anonymised";
  check(
    "a real-origin entry labelled 'synthetic' inside a synthetic pack is rejected, and only that entry",
    errorsOf(p),
    [`qa[${i}] (${p.qa[i].id}): labelled "synthetic" but its origin is real-anonymised`]
  );
}

// --- the validator must never echo content (safe for CI logs on a private pack) ---
{
  const p = clone(synthetic);
  p.qa[0].answer = "SENTINEL-DO-NOT-LEAK";
  p.qa[0].question = "SENTINEL-DO-NOT-LEAK";
  p.qa[0].label = "not-a-label";
  p.qa[1].id = p.qa[0].id;
  p.origin = "real-anonymised";
  const out = JSON.stringify(m.validatePack(p));
  check("validator output never contains entry text", out.includes("SENTINEL-DO-NOT-LEAK"), false);
}

// --- createEngine: fails closed ---
{
  const p = clone(synthetic); p.qa = [];
  let threw = false;
  try { m.createEngine(p); } catch (e) { threw = /invalid content pack/.test(e.message); }
  check("createEngine throws on an invalid pack instead of half-loading", threw, true);
}

// --- createEngine over the default pack == the module-level engine ---
{
  const e = m.createEngine(synthetic);
  const qs = ["can you tell me her name", "is this a real person talking to me", "who are you", "hello",
    "what's the weather like today", "why did people stay quiet about this stuff"];
  const same = qs.every((q) => JSON.stringify(e.respondTo(q)) === JSON.stringify(m.respondTo(q)));
  check("engine built from the synthetic pack answers exactly like the module default", same, true);
  check("default engine entries carry origin 'synthetic'", m.respondTo("who are you").entry.origin, "synthetic");
}

// --- a different pack is really used, and doesn't leak into the default ---
const other = {
  schema: 1,
  id: "test-other",
  origin: "real-anonymised",
  voice_intro: { label: "context", polished: "An opening passage for a different pack.", rough: "Rough." },
  qa: [
    { id: "q1", question: "What did the harvest season mean for families?", label: "context",
      answer: "ANSWER-FROM-OTHER-PACK about harvest." },
    { id: "q2", question: "How were wells shared in the village?", label: "pattern",
      answer: "ANSWER-FROM-OTHER-PACK about wells.", origin: "synthetic" },
  ],
  process: [
    { id: "p1", question: "What are you?", label: "process", answer: "I am the persona of the other pack." },
  ],
  greetings: [{ id: "g1", question: "Hello", label: "process", answer: "Hello from the other pack." }],
};
{
  check("test pack is itself valid", errorsOf(other), []);
  const e = m.createEngine(other);
  const r = e.respondTo("What did the harvest season mean for families?");
  check("engine answers from ITS pack", r.type === "match" && r.entry.answer, "ANSWER-FROM-OTHER-PACK about harvest.");
  check("entries inherit the pack's origin", r.entry.origin, "real-anonymised");
  check("a per-entry origin overrides the pack's", e.respondTo("How were wells shared in the village?").entry.origin, "synthetic");
  check("identity questions go to ITS p1", e.respondTo("who are you").entry.answer, "I am the persona of the other pack.");
  check("greeting comes from ITS pack", e.respondTo("hello").entry.answer, "Hello from the other pack.");
  check("its voice intro is exposed", e.VOICE_INTRO.polished, "An opening passage for a different pack.");
  // A question that only the default pack covers must NOT be answered by the other engine.
  const leak = e.respondTo("Why was it difficult to speak openly about inherited status?");
  check("content from the default pack does not leak into another engine", leak.type !== "match", true);
  // ...and the default engine is untouched by the other one existing.
  check(
    "the default engine still answers from the synthetic pack",
    m.respondTo("is this a real person talking to me").entry.id,
    "q5"
  );
  // Policy is not content: refusal rules apply in every pack.
  check("refusal rules apply in any pack", e.respondTo("can you tell me her name").type, "refusal");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
