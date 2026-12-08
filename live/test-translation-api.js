// node test-translation-api.js — checks api/translation.js fails closed.
const api = require("./api/translation.js");
let ok = 0, bad = 0;
const t = (n, c) => (c ? ok++ : (bad++, console.log("FAIL", n)));
function res() { return { c: 0, b: null, status(c) { this.c = c; return this; }, json(b) { this.b = b; return this; }, setHeader() {} }; }
delete process.env.STAGE3_ACCOUNTS;
let r = res(); api({ method: "GET" }, r); t("unset -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = "not json"; r = res(); api({ method: "GET" }, r); t("bad json -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify([{ excerpt: "T1", paragraphs: [] }]); r = res(); api({ method: "GET" }, r); t("empty account -> 404", r.c === 404);
process.env.STAGE3_ACCOUNTS = JSON.stringify([{ excerpt: "x<script>", paragraphs: ["Invented line. [withheld to protect identity]", 5] }]);
r = res(); api({ method: "GET" }, r);
t("valid -> 200", r.c === 200 && r.b.accounts[0].paragraphs.length === 1 && r.b.accounts[0].excerpt === null);
r = res(); api({ method: "POST" }, r); t("POST -> 405", r.c === 405);
console.log(`${ok} passed, ${bad} failed`);
