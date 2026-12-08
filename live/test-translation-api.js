// node test-translation-api.js — checks api/translation.js fails closed.
const api = require("./api/translation.js");
let ok = 0, bad = 0;
const t = (n, c) => (c ? ok++ : (bad++, console.log("FAIL", n)));
function res() { return { c: 0, b: null, h: {}, status(c) { this.c = c; return this; }, json(b) { this.b = b; return this; }, setHeader(k, v) { this.h[k] = v; } }; }
delete process.env.STAGE3_ACCOUNTS;
let r = res(); api({ method: "GET" }, r); t("unset -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = "not json"; r = res(); api({ method: "GET" }, r); t("bad json -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify([{ excerpt: "T1", paragraphs: [] }]); r = res(); api({ method: "GET" }, r); t("empty account -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify([{ excerpt: "x<script>", paragraphs: ["Invented line. [withheld to protect identity]", 5] }]);
r = res(); api({ method: "GET" }, r);
t("valid -> 200", r.c === 200 && r.b.accounts[0].paragraphs.length === 1 && r.b.accounts[0].excerpt === null);
r = res(); api({ method: "POST" }, r); t("POST -> 405", r.c === 405);
// limits reject the whole set instead of cutting text
const P = (o) => JSON.stringify([Object.assign({ excerpt: "T01", paragraphs: ["Fine. [withheld to protect identity]"] }, o)]);
process.env.STAGE3_ACCOUNTS = P({ paragraphs: ["x".repeat(2001)] }); r = res(); api({ method: "GET" }, r); t("long paragraph rejects whole set", r.c === 404);
process.env.STAGE3_ACCOUNTS = P({ paragraphs: Array(31).fill("a") }); r = res(); api({ method: "GET" }, r); t("too many paragraphs rejects", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify(Array(7).fill({ paragraphs: ["a"] })); r = res(); api({ method: "GET" }, r); t("too many accounts rejects", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify(Array(6).fill({ paragraphs: Array(30).fill("x".repeat(2000)) })); r = res(); api({ method: "GET" }, r); t("oversized variable rejects", r.c === 404);
process.env.STAGE3_ACCOUNTS = P({ paragraphs: ["x".repeat(2000)] }); r = res(); api({ method: "GET" }, r); t("exactly at the limit is accepted whole", r.c === 200 && r.b.accounts[0].paragraphs[0].length === 2000);
// excerpt label must be a real excerpt
process.env.STAGE3_ACCOUNTS = P({ excerpt: "T99" }); r = res(); api({ method: "GET" }, r); t("unknown excerpt id drops the label, keeps the text", r.c === 200 && r.b.accounts[0].excerpt === null);
process.env.STAGE3_ACCOUNTS = P({ excerpt: "T07" }); r = res(); api({ method: "GET" }, r); t("real excerpt id kept", r.c === 200 && r.b.accounts[0].excerpt === "T07");
// rate limit
let last; for (let i = 0; i < 35; i++) { last = res(); api({ method: "GET", headers: { "x-forwarded-for": "7.7.7.7" } }, last); }
t("rate limited after 30 a minute", last.c === 429 && last.h && true);
r = res(); api({ method: "GET", headers: { "x-forwarded-for": "6.6.6.6" } }, r); t("other address unaffected", r.c === 200);
console.log(`${ok} passed, ${bad} failed`);
