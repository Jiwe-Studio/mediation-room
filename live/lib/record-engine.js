/**
 * lib/record-engine.js — answers questions about one record, extractively.
 *
 * Every answer is a list of parts. A part is either
 *   { f: "..." }       framing: fixed words the interface supplies, from the FRAMING table below
 *   { q: "<segment>" } a quote: the client prints the record's own text for that segment id
 *   { note: "<seg>" }  the record's own translator note for that segment
 * Nothing the visitor typed is ever echoed, and no part carries free text, so every
 * word on screen is either a fixed template or a segment of the record. No model is involved.
 */
const STAGE_KEYS = ["interview", "translation", "archive"];
const STATES = ["full", "ghost", "note"];
const KINDS = ["marker", "interviewer"];
const ORIGINS = ["synthetic", "real-anonymised"];

const FRAMING = {
  recordSays: "The record says ",
  itAdds: " It adds that ",
  dropped: (n) => `The public archive dropped ${n === 1 ? "one sentence" : n === 2 ? "two sentences" : n + " sentences"} that the translation holds: `,
  and: " and ",
  noCarry: " The translation could not carry one phrase at all: ",
  keptAll: "The public archive kept everything the testimony says about this.",
  comesBack: (label, n) => `The record comes back to ${label} ${NUM[n] || n} times. First: `,
  then: " Then: ",
  last: " Last: ",
  leftOut: " (left out of the public archive)",
  droppedAbout: "The public archive dropped: ",
};
const NUM = { 2: "two", 3: "three", 4: "four", 5: "five", 6: "six" };

function validateRecord(rec) {
  const errors = [];
  if (!rec || typeof rec !== "object") return ["record must be an object"];
  if (rec.schema !== 2) errors.push("schema must be 2");
  if (!ORIGINS.includes(rec.origin)) errors.push("origin invalid");
  if (!Array.isArray(rec.segments) || !rec.segments.length) errors.push("segments required");
  const ids = new Set();
  (rec.segments || []).forEach((s, i) => {
    const w = `segments[${i}]`;
    if (!s || typeof s.id !== "string" || !s.id) { errors.push(`${w}: id required`); return; }
    if (ids.has(s.id)) errors.push(`${w}: duplicate id ${s.id}`);
    ids.add(s.id);
    if (typeof s.text !== "string" || !s.text) errors.push(`${w} (${s.id}): text required`);
    if (s.kind !== undefined && !KINDS.includes(s.kind)) errors.push(`${w} (${s.id}): kind invalid`);
    for (const k of STAGE_KEYS) if (!STATES.includes((s.stages || {})[k])) errors.push(`${w} (${s.id}): stages.${k} invalid`);
    if (s.stages && s.stages.translation === "note" && typeof s.note !== "string") errors.push(`${w} (${s.id}): note state needs a note`);
    const cut = s.stages && STAGE_KEYS.some((k) => s.stages[k] !== "full");
    if (cut && typeof s.why !== "string") errors.push(`${w} (${s.id}): a dropped segment needs a why`);
    if (rec.origin === "real-anonymised" && /synthetic/i.test(s.text)) errors.push(`${w} (${s.id}): real-origin text mentions "synthetic"`);
  });
  const topicIds = new Set((rec.topics || []).map((t) => t.id));
  (rec.segments || []).forEach((s) => (s.tags || []).forEach((t) => { if (!topicIds.has(t)) errors.push(`segment ${s.id}: unknown tag ${t}`); }));
  const strs = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => typeof x === "string" && x);
  (rec.topics || []).forEach((t, i) => {
    if (!t || typeof t.id !== "string" || !t.id) { errors.push(`topics[${i}]: id required`); return; }
    if (typeof t.label !== "string" || !t.label) errors.push(`topic ${t.id}: label required`);
    if (!t.pattern && !strs(t.keywords)) errors.push(`topic ${t.id}: keywords must be a non-empty list of strings`);
  });
  if (rec.topics !== undefined && !Array.isArray(rec.topics)) errors.push("topics must be a list");
  if (rec.end !== undefined) {
    if (!rec.end || typeof rec.end !== "object") errors.push("end must be an object");
    else {
      if (!ids.has(rec.end.segment)) errors.push("end.segment unknown");
      if (!strs(rec.end.triggers)) errors.push("end.triggers must be a non-empty list of strings");
      if (typeof rec.end.line !== "string" || !rec.end.line) errors.push("end.line required");
    }
  }
  if (!Array.isArray(rec.chips)) errors.push("chips must be a list");
  else rec.chips.forEach((c, i) => { if (!c || typeof c.verb !== "string" || typeof c.q !== "string" || !c.q) errors.push(`chips[${i}]: verb and q required`); });
  return errors;
}

const isSentence = (s) => !s.kind;
const byId = (rec, id) => rec.segments.find((s) => s.id === id);
const inArchive = (s) => s.stages.archive === "full";

function quoteParts(rec, segs, joiner) {
  const parts = [];
  segs.forEach((s, i) => {
    if (i) parts.push({ f: joiner });
    parts.push(s.stages.translation === "note" ? { note: s.id } : { q: s.id });
  });
  return parts;
}

function silence(rec, generic) {
  return generic || !rec.end
    ? { verb: "Stay silent", silence: { lines: ["The testimony does not speak to this.", "The AI will not guess."] } }
    : { verb: "Stay silent", silence: { lines: [rec.end.line, "The AI will not supply one."], boundary: rec.end.segment } };
}

function locate(rec, topic) {
  const segs = rec.segments.filter((s) => (s.tags || []).includes(topic.id));
  if (!segs.length) return silence(rec, true);
  const parts = [{ f: FRAMING.recordSays }];
  segs.forEach((s, i) => {
    if (i) parts.push({ f: FRAMING.itAdds });
    parts.push(s.stages.translation === "note" ? { note: s.id } : { q: s.id });
    if (!inArchive(s)) parts.push({ f: FRAMING.leftOut });
  });
  return { verb: "Locate", parts };
}

function compare(rec, topic) {
  const pool = rec.segments.filter((s) => isSentence(s) && !inArchive(s) && (!topic || (s.tags || []).includes(topic.id)));
  if (!pool.length) return topic ? { verb: "Compare", parts: [{ f: FRAMING.keptAll }] } : silence(rec, true);
  const kept = pool.filter((s) => s.stages.translation !== "note");
  const lost = pool.filter((s) => s.stages.translation === "note");
  const parts = [];
  if (topic) {
    parts.push({ f: FRAMING.droppedAbout }, ...quoteParts(rec, pool, FRAMING.and));
  } else {
    if (kept.length) parts.push({ f: FRAMING.dropped(kept.length) }, ...quoteParts(rec, kept, FRAMING.and));
    if (lost.length) parts.push({ f: FRAMING.noCarry }, ...quoteParts(rec, lost, FRAMING.and));
  }
  return { verb: "Compare", parts };
}

function notice(rec) {
  const topic = (rec.topics || []).find((t) => t.pattern);
  const segs = topic ? rec.segments.filter((s) => (s.tags || []).includes(topic.id)) : [];
  if (segs.length < 2) return silence(rec, true);
  const parts = [{ f: FRAMING.comesBack(topic.label, segs.length) }];
  segs.forEach((s, i) => {
    if (i) parts.push({ f: i === segs.length - 1 ? FRAMING.last : FRAMING.then });
    parts.push({ q: s.id });
  });
  return { verb: "Notice", parts };
}

function answer(rec, question) {
  const t = String(question || "").toLowerCase();
  if (rec.end && rec.end.triggers.some((x) => t.includes(x))) return silence(rec, false);
  const wantsCompare = /leave out|left out|drop|cut|omit|missing|lost/.test(t);
  if (/keeps|again|pattern|repeat|theme|common/.test(t)) return notice(rec);
  // Strip the comparison phrasing first so "leave out" is not read as a topic word.
  const subject = t.replace(/leave out|leaves out|left out|leaving out/g, " ");
  const topic = (rec.topics || []).find((tp) => !tp.pattern && tp.keywords.some((k) => subject.includes(k)));
  if (topic) return wantsCompare ? compare(rec, topic) : locate(rec, topic);
  if (wantsCompare) return compare(rec, null);
  return silence(rec, true);
}

module.exports = { validateRecord, answer, FRAMING, STAGE_KEYS };
