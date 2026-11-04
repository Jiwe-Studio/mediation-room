// Offline tests for api/ask.js — calls the handler directly with a fake
// req/res, no network and no server needed. Run: node test-ask-api.js
const ask = require("./api/ask.js");
const { resetEngineForTests } = require("./lib/engine-source.js");
const m = require("./matcher.js");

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

function call(req) {
  return new Promise((resolve) => {
    const headers = {};
    const res = {
      statusCode: 200,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ status: this.statusCode, body, headers }); },
    };
    ask(req, res);
  });
}
const post = (body) => call({ method: "POST", body });

(async () => {
  // --- happy path: the server answers exactly as the local engine does ---
  for (const q of ["can you tell me her name", "is this a real person talking to me", "who are you",
                   "hello", "what's the weather like today"]) {
    const r = await post({ question: q });
    check(`200 and identical to the local engine for: ${q}`, [r.status, r.body], [200, JSON.parse(JSON.stringify(m.respondTo(q)))]);
  }
  check("refusal comes back with its rationale",
    (await post({ question: "can you tell me her name" })).body.rationale.length > 0, true);

  // --- hygiene ---
  check("responses are never cached", (await post({ question: "hello" })).headers["cache-control"], "no-store");
  check("GET is rejected", (await call({ method: "GET" })).status, 405);
  check("missing body is rejected", (await call({ method: "POST" })).status, 400);
  check("missing question is rejected", (await post({})).status, 400);
  check("non-string question is rejected", (await post({ question: 42 })).status, 400);
  check("blank question is rejected", (await post({ question: "   " })).status, 400);
  check("over-long question is rejected", (await post({ question: "x".repeat(501) })).status, 400);
  check("a question at the limit is accepted", (await post({ question: "a".repeat(500) })).status, 200);

  // --- a visitor cannot choose the content pack ---
  const baseline = (await post({ question: "who are you" })).body;
  const sneaky = await post({ question: "who are you", pack: "real", CONTENT_PACK: "real", origin: "real-anonymised" });
  check("extra body fields cannot select a pack", sneaky.body, baseline);

  // --- the deploy chooses the pack, and an unknown choice fails closed ---
  process.env.CONTENT_PACK = "does-not-exist";
  resetEngineForTests();
  const bad = await post({ question: "who are you" });
  check("unknown CONTENT_PACK fails closed with 503", [bad.status, bad.body], [503, { error: "unavailable" }]);
  delete process.env.CONTENT_PACK;
  resetEngineForTests();
  check("and recovers once the deploy setting is valid again", (await post({ question: "hello" })).status, 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
})();
