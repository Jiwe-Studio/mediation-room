/**
 * scrub.js — the engine behind the scrub assistant.
 *
 * This is NOT an anonymiser. It cannot make text anonymous on its own, and
 * nothing here should ever be described as doing so. It finds things a
 * person must then decide on:
 *
 *   - "replace" findings (names, places, family names from a private list;
 *     contact details; full dates) come with a suggested placeholder.
 *   - "review" findings (years, ages, numbers, kin and role terms, unlisted
 *     capitalised words, terms the standard marks for review) are only
 *     flagged. A person decides whether each one identifies someone.
 *
 * What it cannot find: indirect identifiers — an event few people would
 * know about, a combination of harmless details that points to one person,
 * a dialect marker, a third party who never consented. That is the human
 * reviewer's job, which is why the interface makes a checklist mandatory.
 *
 * Pure functions only. No network, no storage, no DOM. Raw text passed in
 * is never written anywhere. Works in Node and in a browser.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Scrub = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SCHEMA = 1;

  // Order is priority when two findings overlap: earlier kinds win the span.
  const KIND_ORDER = [
    "contact", "name", "place", "lineage", "date", "year", "age",
    "review_term", "kin", "role", "number", "proper_noun",
  ];
  const SEVERITY = {
    contact: "replace", name: "replace", place: "replace", lineage: "replace", date: "replace",
    year: "review", age: "review", review_term: "review", kin: "review", role: "review",
    number: "review", proper_noun: "review",
  };
  const DEFAULT_PLACEHOLDERS = {
    name: "PERSON", place: "PLACE", lineage: "FAMILY", contact: "CONTACT",
    date: "DATE", year: "YEAR", age: "AGE", number: "NUMBER",
  };
  const NUMBERED_KINDS = ["name", "place", "lineage"];
  const REVIEW_SUGGESTION = "[…]";

  // English-only defaults. Testimony in another language needs its own terms
  // in the standard (review_terms); these only cover the generic cases.
  const KIN_TERMS = [
    "mother", "father", "mum", "mom", "dad", "parents", "parent", "grandmother", "grandfather",
    "grandma", "grandpa", "grandparents", "uncle", "aunt", "auntie", "cousin", "brother", "sister",
    "sibling", "husband", "wife", "spouse", "son", "daughter", "child", "children", "nephew", "niece",
    "stepmother", "stepfather", "mother-in-law", "father-in-law", "brother-in-law", "sister-in-law",
    "neighbour", "neighbor",
  ];
  const ROLE_TERMS = [
    "chief", "elder", "imam", "priest", "pastor", "teacher", "headmaster", "headmistress", "mayor",
    "councillor", "chairman", "landlord", "landowner", "employer", "boss", "policeman", "officer",
    "soldier", "judge", "lawyer", "nurse", "doctor", "midwife",
  ];
  const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\\.?";
  const SAFE_CAPITALISED = new Set([
    "i", "january", "february", "march", "april", "may", "june", "july", "august", "september",
    "october", "november", "december", "monday", "tuesday", "wednesday", "thursday", "friday",
    "saturday", "sunday",
  ]);

  const CHECKLIST = [
    "Could someone in the community tell who this is from the combination of details, even with every name removed?",
    "Is there an event described that only a few people would know about?",
    "Does any role, occupation or relationship point to one specific person?",
    "Does it describe or name anyone who has not agreed to be part of this (a third party)?",
    "Do any dialect, phrasing or language details identify a speaker or a place?",
  ];

  // ---- text folding ------------------------------------------------------
  // Matching ignores case and accents ("Kayès" finds "kayes"). Folding can
  // change string length, so every folded character remembers the span of
  // the original character it came from, and matches are mapped back.
  function fold(text) {
    let f = "";
    const mapStart = [];
    const mapEnd = [];
    for (let i = 0; i < text.length; ) {
      const cp = text.codePointAt(i);
      const ch = String.fromCodePoint(cp);
      const len = ch.length;
      const folded = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
      for (let k = 0; k < folded.length; k++) {
        mapStart.push(i);
        mapEnd.push(i + len);
      }
      f += folded;
      i += len;
    }
    return { f, mapStart, mapEnd };
  }

  function canonical(term) {
    return fold(String(term)).f.trim().replace(/\s+/g, " ");
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // One alternation per list, longest term first, so "Maren Oduya" wins over
  // "Maren" at the same position. Whole-word only; runs of spaces/newlines
  // in the text match a single space in the term.
  function buildAlternation(canonTerms) {
    const sorted = canonTerms.slice().sort((a, b) => b.length - a.length);
    const body = sorted.map((t) => escapeRe(t).replace(/ /g, "\\s+")).join("|");
    return new RegExp("(?<![\\p{L}\\p{N}])(?:" + body + ")(?![\\p{L}\\p{N}])", "gu");
  }

  function normalizeGroups(list) {
    return (list || []).map((item) => (Array.isArray(item) ? item : [item]));
  }

  // ---- the standard ------------------------------------------------------
  function mergeStandard(s) {
    const given = s || {};
    return {
      schema: SCHEMA,
      names: given.names || [],
      places: given.places || [],
      lineage: given.lineage || [],
      review_terms: given.review_terms || [],
      placeholders: Object.assign({}, DEFAULT_PLACEHOLDERS, given.placeholders || {}),
      options: Object.assign(
        { numbered: true, flag_proper_nouns: true, flag_numbers: true, flag_default_terms: true },
        given.options || {}
      ),
    };
  }

  /**
   * Checks a standard. Never echoes a term — the standard is a private list
   * of real names and places — only which list and position is at fault.
   */
  function validateStandard(std) {
    const errors = [];
    const warnings = [];
    if (!std || typeof std !== "object" || Array.isArray(std)) {
      return { errors: ["standard must be an object"], warnings };
    }
    if (std.schema !== SCHEMA) errors.push(`schema must be ${SCHEMA}`);

    const seen = new Map();
    ["names", "places", "lineage", "review_terms"].forEach((key) => {
      const list = std[key];
      if (list === undefined) return;
      if (!Array.isArray(list)) {
        errors.push(`${key} must be an array`);
        return;
      }
      list.forEach((item, i) => {
        const variants = Array.isArray(item) ? item : [item];
        if (variants.length === 0) errors.push(`${key}[${i}] is an empty group`);
        variants.forEach((v) => {
          if (typeof v !== "string" || !v.trim()) {
            errors.push(`${key}[${i}] contains a blank or non-string term`);
            return;
          }
          const c = canonical(v);
          if (c.length < 3) {
            errors.push(`${key}[${i}] has a term shorter than 3 characters (it would match inside ordinary words)`);
          }
          if (seen.has(c)) warnings.push(`${key}[${i}] repeats a term already listed in ${seen.get(c)}`);
          else seen.set(c, `${key}[${i}]`);
        });
      });
    });

    if (std.placeholders !== undefined) {
      if (!std.placeholders || typeof std.placeholders !== "object") errors.push("placeholders must be an object");
      else Object.keys(std.placeholders).forEach((k) => {
        if (typeof std.placeholders[k] !== "string" || !std.placeholders[k].trim()) {
          errors.push(`placeholders.${k} must be a non-empty string`);
        }
      });
    }
    if (std.options !== undefined) {
      if (!std.options || typeof std.options !== "object") errors.push("options must be an object");
      else Object.keys(std.options).forEach((k) => {
        if (typeof std.options[k] !== "boolean") errors.push(`options.${k} must be true or false`);
      });
    }
    return { errors, warnings };
  }

  // ---- detectors ---------------------------------------------------------
  // Quantifiers are bounded and every pattern is anchored by a lookbehind so
  // that a long run of look-alike characters cannot make the scan quadratic.
  const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
  const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/giu;
  const HANDLE = /(?<![\p{L}\p{N}_@])@[A-Za-z0-9_]{2,30}/gu;
  const PHONE = /(?<![\p{N}])\+?\d[\d\s().-]{6,25}\d(?![\p{N}])/gu;
  const DATE_NUMERIC = /(?<![\p{N}])\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}(?![\p{N}])/gu;
  const DATE_DMY = new RegExp("(?<![\\p{N}])\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?" + MONTH + "(?:,?\\s+\\d{4})?(?![\\p{L}\\p{N}])", "giu");
  const DATE_MDY = new RegExp("(?<![\\p{L}\\p{N}])" + MONTH + "\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?(?![\\p{L}\\p{N}])", "giu");
  const YEAR = /(?<![\p{N}])(?:1[89]\d{2}|20\d{2})(?![\p{N}])/gu;
  const AGE_YEARS_OLD = /(?<![\p{N}])\d{1,3}[\s-]+years?[\s-]+old(?![\p{L}])/giu;
  const AGE_AGED = /(?<![\p{L}])aged\s+\d{1,3}(?![\p{N}])/giu;
  const NUMBER = /(?<![\p{L}\p{N}.])\d+(?:[.,]\d+)*(?![\p{L}\p{N}])/gu;
  const KIN_RE = new RegExp(
    "(?<![\\p{L}\\p{N}])(?:my|our|his|her|their)\\s+(?:" +
      KIN_TERMS.slice().sort((a, b) => b.length - a.length).map(escapeRe).join("|") + ")(?![\\p{L}\\p{N}])", "giu");
  const ROLE_RE = new RegExp(
    "(?<![\\p{L}\\p{N}])(?:" + ROLE_TERMS.slice().sort((a, b) => b.length - a.length).map(escapeRe).join("|") +
      ")(?![\\p{L}\\p{N}])", "giu");
  const CAPITALISED_RUN = /(?<![\p{L}\p{N}'’-])\p{Lu}[\p{L}\p{M}'’-]*(?:[ \t]+\p{Lu}[\p{L}\p{M}'’-]*)*/gu;
  const CAPITALISED_TOKEN = /\p{Lu}[\p{L}\p{M}'’-]*/gu;

  function isSentenceStart(text, idx) {
    let j = idx - 1;
    let sawNewline = false;
    while (j >= 0 && /[\s"'“‘(\[«]/.test(text[j])) {
      if (text[j] === "\n") sawNewline = true;
      j--;
    }
    if (j < 0 || sawNewline) return true;
    return /[.!?…:]/.test(text[j]);
  }

  function isSafeToken(tok) {
    const w = tok.toLowerCase().replace(/['’]s$/, "");
    return SAFE_CAPITALISED.has(w) || /^i['’]/i.test(tok);
  }

  function exec(re, text, fn) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      fn(m);
      if (m[0].length === 0) re.lastIndex++;
    }
  }

  // ---- scan --------------------------------------------------------------
  /**
   * Finds what a person needs to look at. Returns { flags, stats }, where
   * each flag is { id, start, end, text, kind, severity, suggestion }.
   * Throws if the standard is invalid.
   */
  function scan(text, standardInput) {
    const input = typeof text === "string" ? text : "";
    const { errors } = validateStandard(standardInput || { schema: SCHEMA });
    if (errors.length > 0) throw new Error("invalid standard: " + errors.join("; "));
    const std = mergeStandard(standardInput);

    const cands = [];
    const add = (start, end, kind, group) => {
      if (end > start) cands.push({ start, end, kind, group: group === undefined ? null : group });
    };

    // 1. The private lists, matched ignoring case and accents.
    const folded = fold(input);
    [["name", "names"], ["place", "places"], ["lineage", "lineage"], ["review_term", "review_terms"]].forEach(
      ([kind, key]) => {
        const groupOf = new Map();
        normalizeGroups(std[key]).forEach((variants, gi) =>
          variants.forEach((v) => {
            const c = canonical(v);
            if (c && !groupOf.has(c)) groupOf.set(c, gi);
          })
        );
        if (groupOf.size === 0) return;
        exec(buildAlternation(Array.from(groupOf.keys())), folded.f, (m) => {
          const start = folded.mapStart[m.index];
          const end = folded.mapEnd[m.index + m[0].length - 1];
          add(start, end, kind, kind === "review_term" ? null : groupOf.get(m[0].replace(/\s+/g, " ")));
        });
      }
    );

    // 2. Contact details and dates.
    exec(EMAIL, input, (m) => add(m.index, m.index + m[0].length, "contact"));
    exec(URL_RE, input, (m) => add(m.index, m.index + m[0].length, "contact"));
    exec(HANDLE, input, (m) => add(m.index, m.index + m[0].length, "contact"));
    exec(PHONE, input, (m) => {
      const digits = m[0].replace(/\D/g, "").length;
      if (digits >= 9 && digits <= 15) add(m.index, m.index + m[0].length, "contact");
    });
    [DATE_NUMERIC, DATE_DMY, DATE_MDY].forEach((re) =>
      exec(re, input, (m) => add(m.index, m.index + m[0].length, "date"))
    );
    exec(YEAR, input, (m) => add(m.index, m.index + m[0].length, "year"));
    exec(AGE_YEARS_OLD, input, (m) => add(m.index, m.index + m[0].length, "age"));
    exec(AGE_AGED, input, (m) => add(m.index, m.index + m[0].length, "age"));

    // 3. Generic cues, for a person to weigh.
    if (std.options.flag_default_terms) {
      exec(KIN_RE, input, (m) => add(m.index, m.index + m[0].length, "kin"));
      exec(ROLE_RE, input, (m) => add(m.index, m.index + m[0].length, "role"));
    }
    if (std.options.flag_numbers) {
      exec(NUMBER, input, (m) => add(m.index, m.index + m[0].length, "number"));
    }
    if (std.options.flag_proper_nouns) {
      exec(CAPITALISED_RUN, input, (run) => {
        const tokens = [];
        const seq = run[0];
        exec(CAPITALISED_TOKEN, seq, (t) => tokens.push({ s: run.index + t.index, e: run.index + t.index + t[0].length, text: t[0] }));
        let i = 0;
        // A capitalised first word of a sentence is just grammar; skip it.
        if (tokens.length > 0 && isSentenceStart(input, tokens[0].s)) i = 1;
        let runStart = null;
        let runEnd = null;
        const flush = () => {
          if (runStart === null) return;
          let end = runEnd;
          const piece = input.slice(runStart, end);
          const trimmed = piece.replace(/['’]s$/, "").replace(/['’-]+$/, "");
          end = runStart + trimmed.length;
          add(runStart, end, "proper_noun");
          runStart = null;
          runEnd = null;
        };
        for (; i < tokens.length; i++) {
          if (isSafeToken(tokens[i].text)) {
            flush();
          } else {
            if (runStart === null) runStart = tokens[i].s;
            runEnd = tokens[i].e;
          }
        }
        flush();
      });
    }

    // 4. Overlaps: the higher-priority kind keeps the span; within a kind the
    // longer finding wins. A coverage map keeps this linear in text length.
    cands.forEach((c) => (c.priority = KIND_ORDER.indexOf(c.kind)));
    cands.sort((a, b) => a.priority - b.priority || b.end - b.start - (a.end - a.start) || a.start - b.start);
    const covered = new Uint8Array(input.length + 1);
    const accepted = [];
    const capitalisedRuns = [];
    for (const c of cands) {
      if (c.kind === "proper_noun") {
        capitalisedRuns.push(c);
        continue;
      }
      let clash = false;
      for (let i = c.start; i < c.end; i++) {
        if (covered[i]) { clash = true; break; }
      }
      if (clash) continue;
      for (let i = c.start; i < c.end; i++) covered[i] = 1;
      accepted.push(c);
    }
    // A run of capitalised words that overlaps a listed term must not be
    // dropped whole: in "Brightwater Ridge" the listed place claims
    // "Brightwater", but "Ridge" is still a capitalised word a person should
    // see. Keep whatever part of the run nothing else has claimed.
    for (const run of capitalisedRuns) {
      let i = run.start;
      while (i < run.end) {
        while (i < run.end && covered[i]) i++;
        let j = i;
        while (j < run.end && !covered[j]) j++;
        let s = i;
        let e = j;
        while (s < e && /\s/.test(input[s])) s++;
        while (e > s && /\s/.test(input[e - 1])) e--;
        if (e > s) {
          for (let k = s; k < e; k++) covered[k] = 1;
          accepted.push({ start: s, end: e, kind: "proper_noun", group: null });
        }
        i = j;
      }
    }
    accepted.sort((a, b) => a.start - b.start);

    // 5. Placeholders. Names, places and family names are numbered in order
    // of first appearance (not list order, which could leak), and every
    // variant of one list entry shares a number so the story stays coherent.
    const counters = {};
    const numberOf = {};
    const flags = accepted.map((c, id) => {
      const severity = SEVERITY[c.kind];
      let suggestion = REVIEW_SUGGESTION;
      const word = std.placeholders[c.kind];
      if (word) {
        suggestion = `[${word}]`;
        if (std.options.numbered && NUMBERED_KINDS.includes(c.kind) && c.group !== null) {
          const key = c.kind + ":" + c.group;
          if (!(key in numberOf)) {
            counters[c.kind] = (counters[c.kind] || 0) + 1;
            numberOf[key] = counters[c.kind];
          }
          suggestion = `[${word} ${numberOf[key]}]`;
        }
      }
      return { id, start: c.start, end: c.end, text: input.slice(c.start, c.end), kind: c.kind, severity, suggestion };
    });

    const byKind = {};
    flags.forEach((f) => (byKind[f.kind] = (byKind[f.kind] || 0) + 1));
    return { flags, stats: { total: flags.length, byKind } };
  }

  // ---- decisions ---------------------------------------------------------
  /**
   * Builds the scrubbed text. decisions[id] = { action: "replace"|"keep",
   * replacement? }. A "replace"-severity finding is replaced unless a person
   * keeps it. A "review"-severity finding stays *pending* until a person
   * decides, so nothing is quietly waved through. Returns
   * { text, pending: [ids], replaced, kept }.
   */
  function applyDecisions(text, flags, decisions) {
    const d = decisions || {};
    let out = "";
    let cursor = 0;
    const pending = [];
    let replaced = 0;
    let kept = 0;
    flags.slice().sort((a, b) => a.start - b.start).forEach((f) => {
      const dec = d[f.id];
      const action = dec && dec.action ? dec.action : f.severity === "replace" ? "replace" : "pending";
      out += text.slice(cursor, f.start);
      if (action === "replace") {
        out += dec && typeof dec.replacement === "string" ? dec.replacement : f.suggestion;
        replaced++;
      } else {
        out += text.slice(f.start, f.end);
        if (action === "keep") kept++;
        else pending.push(f.id);
      }
      cursor = f.end;
    });
    out += text.slice(cursor);
    return { text: out, pending, replaced, kept };
  }

  /**
   * A last check on the finished text: anything the standard says must be
   * replaced (names, places, family names, contact details, full dates) that
   * is still there. A person may deliberately keep one (a false alarm), but
   * the interface makes them say so.
   */
  function residualCheck(text, standardInput) {
    const hard = ["contact", "name", "place", "lineage", "date"];
    const { flags } = scan(text, standardInput);
    return flags.filter((f) => hard.includes(f.kind)).map((f) => ({ kind: f.kind, text: f.text, start: f.start }));
  }

  return {
    SCHEMA, KIND_ORDER, SEVERITY, CHECKLIST,
    mergeStandard, validateStandard, scan, applyDecisions, residualCheck,
  };
});
