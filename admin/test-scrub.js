// Tests for the scrub assistant engine. Run: node test-scrub.js
// Every name, place and event used here is invented.
const fs = require("fs");
const path = require("path");
const S = require("./lib/scrub.js");
const { SAMPLE_STANDARD, SAMPLE_TEXT } = require("./lib/sample.js");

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

const std = (over) => Object.assign({ schema: 1 }, over);
const texts = (flags, kind) => flags.filter((f) => f.kind === kind).map((f) => f.text);
const find = (text, standard) => S.scan(text, standard).flags;

// --- the standard is validated, and errors never echo a term ---
check("sample standard is valid", S.validateStandard(SAMPLE_STANDARD), { errors: [], warnings: [] });
check("null standard rejected", S.validateStandard(null).errors.length > 0, true);
check("wrong schema rejected", S.validateStandard({ schema: 9 }).errors.some((e) => /schema/.test(e)), true);
check("a 2-character term is rejected", S.validateStandard(std({ names: ["Al"] })).errors.length > 0, true);
check("a blank term is rejected", S.validateStandard(std({ names: ["  "] })).errors.length > 0, true);
check("a non-array list is rejected", S.validateStandard(std({ places: "Brightwater" })).errors.length > 0, true);
check("an empty variant group is rejected", S.validateStandard(std({ names: [[]] })).errors.length > 0, true);
check("a repeated term only warns", S.validateStandard(std({ names: ["Tobias"], places: ["tobias"] })).warnings.length, 1);
check("non-boolean option rejected", S.validateStandard(std({ options: { numbered: "yes" } })).errors.length > 0, true);
{
  const out = JSON.stringify(S.validateStandard(std({ names: ["Qq"], places: ["SECRET-PLACE", "SECRET-PLACE"] })));
  check("validation output never contains a listed term", /SECRET-PLACE/.test(out), false);
}
{
  let msg = "";
  try { S.scan("text", { schema: 9 }); } catch (e) { msg = e.message; }
  check("scan refuses an invalid standard", /invalid standard/.test(msg), true);
}

// --- the private lists ---
{
  const t = "Maren met Tobias near Brightwater. The Valdane family left.";
  const f = find(t, SAMPLE_STANDARD);
  check("finds a listed name", texts(f, "name"), ["Maren", "Tobias"]);
  check("finds a listed place", texts(f, "place"), ["Brightwater"]);
  check("finds a listed family name", texts(f, "lineage"), ["Valdane"]);
}
check("matching ignores case", texts(find("MAREN and tobias", SAMPLE_STANDARD), "name"), ["MAREN", "tobias"]);
check("accents are ignored in both directions",
  texts(find("We went to Brightwàter and to Ostrél River.", SAMPLE_STANDARD), "place"),
  ["Brightwàter", "Ostrél River"]);
check("a decomposed accent (combining mark) still maps back to the full span",
  texts(find("near Brightwàter today", SAMPLE_STANDARD), "place"), ["Brightwàter"]);
check("whole words only: a name inside a longer word is not a match",
  texts(find("Ilsenburg and willse", std({ names: ["Ilse"] })), "name"), []);
check("a possessive still matches the name", texts(find("Tobias's shop", SAMPLE_STANDARD), "name"), ["Tobias"]);
check("a multi-word term matches across a line break and double spaces",
  texts(find("by the Ostrel\n  River today", SAMPLE_STANDARD), "place"), ["Ostrel\n  River"]);
check("the longest variant wins at the same position",
  texts(find("Maren Oduya said", SAMPLE_STANDARD), "name"), ["Maren Oduya"]);
check("regex special characters in a term are treated literally",
  texts(find("saw A.B (Co) there", std({ names: ["A.B (Co)"] })), "name"), ["A.B (Co)"]);
check("a term is not a regex: dots do not match any character",
  find("saw AxB there", std({ names: ["A.B"] })).filter((f) => f.kind === "name").length, 0);

// --- placeholders ---
{
  const f = find("Maren, then Tobias, then Maren Oduya again, then Ilse.", SAMPLE_STANDARD);
  check("numbered in order of appearance; variants of one entry share a number",
    f.filter((x) => x.kind === "name").map((x) => x.suggestion),
    ["[PERSON 1]", "[PERSON 2]", "[PERSON 1]", "[PERSON 3]"]);
}
{
  const f = find("Ilse then Maren.", SAMPLE_STANDARD);
  check("numbers follow the text, not the order in the list",
    f.map((x) => x.suggestion), ["[PERSON 1]", "[PERSON 2]"]);
}
check("numbering can be switched off",
  find("Maren and Tobias", std({ names: ["Maren", "Tobias"], options: { numbered: false } })).map((f) => f.suggestion),
  ["[PERSON]", "[PERSON]"]);
check("placeholder words can be changed",
  find("Maren", std({ names: ["Maren"], placeholders: { name: "SPEAKER" } }))[0].suggestion, "[SPEAKER 1]");

// --- contact details and dates ---
check("email", texts(find("write to a.b@example-mail.org now", std({})), "contact"), ["a.b@example-mail.org"]);
check("url", texts(find("see https://example.org/page?x=1 or www.example.org", std({})), "contact"),
  ["https://example.org/page?x=1", "www.example.org"]);
check("social handle", texts(find("find me at @some_handle", std({})), "contact"), ["@some_handle"]);
check("phone number", texts(find("call +254 712 345 678 please", std({})), "contact"), ["+254 712 345 678"]);
check("a dd-mm-yyyy date is a date, not a phone number",
  find("born 12-03-1987", std({})).map((f) => [f.kind, f.text]), [["date", "12-03-1987"]]);
check("text dates", texts(find("on 3rd of May 1990 and March 4, 1991", std({})), "date"), ["3rd of May 1990", "March 4, 1991"]);
check("a bare year is flagged for review, not replaced",
  find("in 1994 it", std({})).map((f) => [f.kind, f.severity]), [["year", "review"]]);
check("an age", texts(find("I was 14 years old, aged 9", std({})), "age"), ["14 years old", "aged 9"]);
check("other numbers are flagged for review", texts(find("about 23 families", std({})), "number"), ["23"]);
check("an email's name part is not also flagged as a name",
  find("tobias@example.org", std({ names: ["Tobias"] })).map((f) => f.kind), ["contact"]);

// --- cues for a person ---
check("kin terms need a possessive, so ordinary uses are not flagged",
  texts(find("my uncle and the child", std({})), "kin"), ["my uncle"]);
check("roles", texts(find("the Chief and a nurse", std({})), "role"), ["Chief", "nurse"]);
check("default terms can be switched off",
  find("my uncle the chief", std({ options: { flag_default_terms: false, flag_proper_nouns: false } })).length, 0);
check("a review term from the standard is flagged for review",
  find("the flood of the third year", SAMPLE_STANDARD).map((f) => [f.kind, f.severity]), [["review_term", "review"]]);
check("unlisted capitalised words mid-sentence are flagged",
  texts(find("We spoke to Mr Pell about it.", std({})), "proper_noun"), ["Mr Pell"]);
check("a capitalised word that only starts a sentence is not flagged",
  find("Yesterday it rained. Then it stopped.", std({})).length, 0);
check("'I', months and weekdays are not treated as proper nouns",
  find("Then I went on a Monday in March to see.", std({})).length, 0);
check("a possessive is trimmed from a proper noun", texts(find("at Pell's door", std({})), "proper_noun"), ["Pell"]);
check("proper-noun detection can be switched off",
  find("at Pell's door", std({ options: { flag_proper_nouns: false } })).length, 0);

// --- overlaps ---
{
  // The listed term claims its own words, but a leftover capitalised word
  // beside it must still reach a person — wherever it sits in the sentence.
  const want = [["place", "Brightwater"], ["proper_noun", "Ridge"]];
  check("a listed term beats a proper noun, and the leftover word is still flagged (sentence start)",
    find("Brightwater Ridge was cold", std({ places: ["Brightwater"] })).map((x) => [x.kind, x.text]), want);
  check("...and mid-sentence",
    find("we walked near Brightwater Ridge today", std({ places: ["Brightwater"] })).map((x) => [x.kind, x.text]), want);
  check("...and when the leftover comes first",
    find("we walked near Upper Brightwater today", std({ places: ["Brightwater"] })).map((x) => [x.kind, x.text]),
    [["proper_noun", "Upper"], ["place", "Brightwater"]]);
  check("a listed term in the middle splits the run into two flagged words",
    find("we met Old Brightwater Hall there", std({ places: ["Brightwater"] })).map((x) => [x.kind, x.text]),
    [["proper_noun", "Old"], ["place", "Brightwater"], ["proper_noun", "Hall"]]);
}
check("a year inside a date is part of the date",
  find("on 12 March 1987", std({})).map((f) => [f.kind, f.text]), [["date", "12 March 1987"]]);

// --- the sample, end to end ---
{
  const { flags } = S.scan(SAMPLE_TEXT, SAMPLE_STANDARD);
  check("sample: all hard findings are suggested for replacement by default",
    flags.filter((f) => f.severity === "replace").length, 10);
  const out = S.applyDecisions(SAMPLE_TEXT, flags, {});
  check("sample: review findings stay pending until a person decides", out.pending.length, 9);
  check("sample: the possessive survives replacement", /\[PERSON 2\]'s shop/.test(out.text), true);
  check("sample: no listed name, place or contact survives the default pass",
    S.residualCheck(out.text, SAMPLE_STANDARD), []);
}

// --- decisions ---
{
  const t = "Maren lives in Brightwater, 14 years old.";
  const { flags } = S.scan(t, SAMPLE_STANDARD);
  const age = flags.find((f) => f.kind === "age");
  const place = flags.find((f) => f.kind === "place");
  let out = S.applyDecisions(t, flags, {});
  check("a review finding is left in place and reported pending", [out.text.includes("14 years old"), out.pending], [true, [age.id]]);
  out = S.applyDecisions(t, flags, { [age.id]: { action: "replace" } });
  check("deciding 'replace' uses the suggestion", out.text.includes("[AGE]"), true);
  out = S.applyDecisions(t, flags, { [age.id]: { action: "replace", replacement: "[a teenager]" } });
  check("a custom replacement is used as typed", out.text.includes("[a teenager]"), true);
  out = S.applyDecisions(t, flags, { [age.id]: { action: "keep" } });
  check("keeping a review finding clears it from pending", [out.pending, out.kept], [[], 1]);
  out = S.applyDecisions(t, flags, { [place.id]: { action: "keep" }, [age.id]: { action: "keep" } });
  check("a replace-severity finding can be deliberately kept", out.text.includes("Brightwater"), true);
  check("the final check catches a deliberately kept listed place",
    S.residualCheck(out.text, SAMPLE_STANDARD).map((h) => h.text), ["Brightwater"]);
}
check("with no flags the text is returned unchanged", S.applyDecisions("plain", [], {}).text, "plain");
check("replacement offsets stay correct across several edits",
  S.applyDecisions("a Maren b Tobias c", S.scan("a Maren b Tobias c", SAMPLE_STANDARD).flags, {}).text,
  "a [PERSON 1] b [PERSON 2] c");

// --- robustness ---
check("empty string", S.scan("", SAMPLE_STANDARD).flags, []);
check("non-string input is treated as empty", S.scan(undefined, SAMPLE_STANDARD).flags, []);
check("no standard at all still finds generic cues", S.scan("call me at a@b.org").flags.length, 1);
check("emoji and right-to-left text do not break the scan",
  S.scan("Maren 😀 قال مرحبا Tobias", SAMPLE_STANDARD).flags.map((f) => f.text), ["Maren", "Tobias"]);
check("offsets are correct after an astral character",
  (() => { const t = "😀 Maren"; const f = S.scan(t, SAMPLE_STANDARD).flags[0]; return t.slice(f.start, f.end); })(), "Maren");
{
  const big = (SAMPLE_TEXT + " ").repeat(1500); // ~600 KB
  const t0 = Date.now();
  const r = S.scan(big, SAMPLE_STANDARD);
  const ms = Date.now() - t0;
  check(`a ${Math.round(big.length / 1024)} KB text scans in a reasonable time (took ${ms} ms)`, ms < 8000 && r.flags.length > 20000, true);
}
{
  // Inputs built to provoke quadratic regex behaviour.
  const hostile = ["1 ".repeat(100000), "a".repeat(200000), "A".repeat(200000), "9".repeat(200000), "x@".repeat(50000), "( ".repeat(100000)];
  const t0 = Date.now();
  hostile.forEach((h) => S.scan(h, SAMPLE_STANDARD));
  const ms = Date.now() - t0;
  check(`hostile repetitive input does not stall the scan (took ${ms} ms)`, ms < 10000, true);
}

// --- the standing guarantee: raw text never leaves the page ---
// Static checks on the files that run in the browser. These cannot prove
// the absence of every possible leak, but they catch the obvious ways one
// would be introduced by accident.
{
  const files = ["lib/scrub.js", "scrub-ui.js"].map((f) => [f, fs.readFileSync(path.join(__dirname, f), "utf8")]);
  const forbidden = [
    /\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /localStorage/, /sessionStorage/,
    /indexedDB/, /document\.cookie/, /importScripts/, /new\s+Image\b/, /\.innerHTML\b/, /\beval\s*\(/, /new\s+Function\b/,
  ];
  files.forEach(([name, src]) => {
    const hits = forbidden.filter((re) => re.test(src)).map(String);
    check(`${name} uses no network, storage, eval or innerHTML`, hits, []);
  });
  const html = fs.readFileSync(path.join(__dirname, "scrub.html"), "utf8");
  const csp = (html.match(/Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || "";
  check("scrub.html forbids all network connections by policy", /connect-src 'none'/.test(csp), true);
  check("scrub.html forbids form submission", /form-action 'none'/.test(csp), true);
  check("scrub.html allows scripts only from its own origin", /script-src 'self'(?!\s*'unsafe)/.test(csp), true);
  check("scrub.html loads no script from elsewhere", /<script[^>]+src="https?:/i.test(html), false);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
