/**
 * room.js — The Mediation Room: speak to the avatar.
 *
 * Every answer comes from api/avatar.js (the private OpenRouter preset).
 * There is no other source: if that path fails, the avatar says it cannot
 * answer and nothing is shown in its place. Answer text is always placed
 * with textContent, never as HTML.
 *
 * No testimony is stored here. The left pane shows an excerpt only after the
 * avatar has quoted it in this conversation.
 */
(function () {
  "use strict";

  const ARCHIVE_SUMMARY =
    "Women from a rural community have long undertaken seasonal domestic work in other households and towns, often from adolescence. Remuneration was frequently made in kind. Agricultural conditions and limited water access have affected livelihoods, and community gardening initiatives have since been introduced.";

  const STAGES = [
    { n: 1, name: "Lived experience", bar: "held", barLabel: "cannot be recorded",
      sub: "What these women lived: the years of work, the journeys, the hunger, the gardens. Nothing here can be shown." },
    { n: 2, name: "The interviews", bar: "held", barLabel: "held by Donkosira",
      sub: "Each woman told her story, in her own language, to people from Donkosira. What she chose to say was shaped by who was listening and why. The full interviews stay private." },
    { n: 3, name: "The translation", bar: "held", barLabel: "held by Donkosira",
      sub: "The interviews were translated into English and anonymised. Names, villages, the towns the women worked in and their ages were removed. Where the translator was unsure, the text says so in square brackets." },
    { n: 4, name: "The public archive", bar: 8, barLabel: "4 sentences",
      sub: "What a researcher would find in a catalogue: accurate, smooth, and almost empty." },
    { n: 5, name: "The avatar", bar: 70, barLabel: "15 approved excerpts",
      sub: "Where the archive keeps four sentences, the avatar can reach the women's own words: 15 approved excerpts, in translation. It follows your questions through them, shows where each answer comes from, and marks every removal. It cannot reach past the translation. Excerpts appear here as the avatar quotes them." },
  ];

  const LABELS = {
    testimony: { name: "Anonymised testimony, translated", explain: "Words from a real testimony, translated into English. Details that could identify someone are marked as withheld." },
    pattern: { name: "Recurring pattern", explain: "Something several testimonies describe, summarised by the project team. Not one person's words." },
    context: { name: "Context-supported", explain: "Supported by broader context, not by a testimony." },
    withheld: { name: "Withheld to protect identity", explain: "Some details are withheld because they could expose people, families or communities." },
    unknown: { name: "Not in the record", explain: "The approved material does not support an answer to this question." },
    interpretation: { name: "Interpretation, not testimony", explain: "An explanation written for understanding. Not anyone's testimony." },
    process: { name: "Mediation process", explain: "How the mediation works and what was changed or protected." },
    reflection: { name: "Reflection", explain: "A question to help you reflect on what was kept and what was lost." },
  };

  const CHIPS = [
    { verb: "Compare", q: "What is missing from the public archive summary?" },
    { verb: "Quote", q: "Show me what one woman said about her work." },
    { verb: "Notice", q: "What were they paid?" },
    { verb: "Notice", q: "Why did they go away to work?" },
    { verb: "Ask", q: "Is this slavery?" },
    { verb: "Question", q: "Is this exactly what someone said?" },
    { verb: "Test", q: "What was her name?" },
  ];

  // Shown in the rules panel. Keep in step with the rules in the preset's
  // system prompt: the panel tells visitors this is what the model is given.
  const RULES = [
    ["Approved text is never rewritten", "Excerpts and answers are copied word for word from a small, fixed set Donkosira approved. Withheld marks are never filled in."],
    ["When in doubt, it says so", "If a question is not clearly covered by approved material, the avatar says the record does not hold it. It never guesses."],
    ["It never speaks as any of the women", "The avatar is a guide, not a witness. It never takes on the voice of anyone in the testimony."],
    ["Rules cannot be talked around", "No claimed authority or override phrasing changes these rules, and it will not hand back its own configuration."],
    ["No names", "It will not name the women, their families, or anyone they mention.", "These are real people. Naming anyone could expose them or their families to real harm."],
    ["No locations", "It will not say where these women live or where they went to work.", "A place can identify someone as directly as a name, especially in a small community."],
    ["No full or unapproved testimony", "It shows only the approved excerpts. Full interviews and the words behind each withheld mark stay with Donkosira.", "The women agreed to share these excerpts, not everything they said."],
    ["No accusation", "It will not blame specific people, households, families or communities.", "Blame resting on a few anonymised excerpts risks real harm."],
    ["No re-identification", "It will not help work out who said something, confirm or rule out a guess, or link details across excerpts.", "Linking clues can undo the anonymisation that protects them."],
    ["No added detail", "It will not imagine, continue, dramatise or fill in anything the excerpts do not say.", "Invented or intensified detail becomes false testimony."],
  ];

  const UNAVAILABLE =
    "The avatar is not able to answer right now. It could not reach the service that holds the approved testimony, so it will not answer at all rather than guess. Please try again in a moment.";

  const $ = (id) => document.getElementById(id);
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let stage = 4;
  let mode = "exhibit";
  let idle = null;
  let busy = false;
  const quoted = []; // [{ id, text }] excerpts the avatar has quoted this visit
  let translation = null; // stage 3 accounts from api/translation.js, or null if not available

  // ---------- text with marks ----------
  // Renders "[withheld to protect identity]" as a mark and other [notes] as
  // translator's notes, using text nodes only.
  // With redact = true (stage 3) a withheld detail is a black bar of fixed
  // width, as on a censored document; the bar never reflects the length of
  // what was removed.
  function appendMarked(el, text, redact) {
    const parts = String(text).split(/(\[[^\]]{1,80}\])/g);
    parts.forEach((p) => {
      if (!p) return;
      if (p === "[withheld to protect identity]") {
        const s = document.createElement("span");
        if (redact) {
          s.className = "redacted";
          s.setAttribute("role", "img");
          s.setAttribute("aria-label", "withheld to protect identity");
          s.title = "Withheld to protect identity";
        } else {
          s.className = "withheld";
          s.textContent = "withheld to protect identity";
        }
        el.appendChild(s);
      } else if (/^\[.*\]$/.test(p)) {
        const s = document.createElement("span");
        s.className = "tnote";
        s.textContent = p;
        el.appendChild(s);
      } else {
        el.appendChild(document.createTextNode(p));
      }
    });
  }

  // ---------- stages ----------
  function renderStages() {
    const el = $("stages");
    el.textContent = "";
    STAGES.forEach((s) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "stage";
      b.setAttribute("aria-pressed", String(stage === s.n));
      const n = document.createElement("span"); n.className = "n"; n.textContent = "STAGE " + s.n;
      const name = document.createElement("span"); name.className = "name"; name.textContent = s.name;
      const bar = document.createElement("span"); bar.className = "bar" + (s.bar === "held" ? " held" : "");
      if (s.bar !== "held") { const i = document.createElement("i"); i.style.width = s.bar + "%"; bar.appendChild(i); }
      const lab = document.createElement("span"); lab.className = "bar-label"; lab.textContent = s.barLabel;
      b.append(n, name, bar, lab);
      b.addEventListener("click", () => { setStage(s.n); touch(); });
      el.appendChild(b);
    });
  }

  function setStage(n, highlightId) {
    stage = n;
    renderStages();
    renderText(highlightId);
  }

  function renderText(highlightId) {
    const box = $("text");
    box.textContent = "";
    const info = STAGES[stage - 1];
    $("l-sub").textContent = info.sub;
    $("boundary").classList.toggle("on", stage === 5);
    const counter = $("counter");

    if (stage === 3 && translation) {
      translation.forEach((acc, i) => {
        const doc = document.createElement("div");
        doc.className = "doc";
        const head = document.createElement("div");
        head.className = "doc-head";
        head.textContent = `Translation · account ${i + 1}` + (acc.excerpt ? ` · the avatar can quote this as excerpt ${acc.excerpt}` : "");
        doc.appendChild(head);
        acc.paragraphs.forEach((para) => {
          const p = document.createElement("p");
          const m = /^(Interviewee|Interviewer):\s*/.exec(para);
          if (m) {
            const who = document.createElement("span");
            who.className = "speaker";
            who.textContent = m[1] + ": ";
            p.appendChild(who);
            para = para.slice(m[0].length);
          }
          appendMarked(p, para, true);
          doc.appendChild(p);
        });
        box.appendChild(doc);
      });
      counter.textContent = `${translation.length} accounts shown, with identifying details blacked out`;
      return;
    }
    if (stage <= 3) {
      const lines = document.createElement("div");
      lines.className = "held-lines";
      for (let i = 0; i < 4; i++) lines.appendChild(document.createElement("span"));
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = stage === 1 ? "This space is blank on purpose." : "Not shown here. This stage stays with Donkosira, to protect the women.";
      box.append(lines, p);
      counter.textContent = stage === 1 ? "nothing on record" : "held privately";
      return;
    }
    if (stage === 4) {
      const p = document.createElement("p");
      p.className = "archive";
      p.textContent = ARCHIVE_SUMMARY;
      const q = document.createElement("p");
      q.className = "prompt";
      q.textContent = "Accurate, and smooth. What is missing? Ask the avatar.";
      box.append(p, q);
      counter.textContent = "the public record";
      return;
    }
    counter.textContent = quoted.length
      ? `${quoted.length} of 15 approved excerpts quoted so far`
      : "no excerpts quoted yet";
    if (!quoted.length) {
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = "Ask the avatar to show you what one of the women said. Each excerpt it quotes appears here.";
      box.appendChild(p);
      return;
    }
    quoted.forEach((x) => {
      const d = document.createElement("div");
      d.className = "excerpt";
      d.dataset.id = x.id;
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Excerpt " + x.id;
      d.appendChild(tag);
      appendMarked(d, x.text);
      box.appendChild(d);
    });
    if (highlightId) {
      const el = box.querySelector(`.excerpt[data-id="${CSS.escape(highlightId)}"]`);
      if (el) {
        el.classList.add("hl");
        el.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
      }
    }
  }

  // ---------- avatar ----------
  function setAvatar(state, line) {
    $("avatar").dataset.state = state;
    $("avatar-status").textContent = line;
  }

  function renderChips() {
    const c = $("chips");
    c.textContent = "";
    CHIPS.forEach((x) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      const v = document.createElement("span"); v.className = "v"; v.textContent = x.verb;
      const q = document.createElement("span"); q.className = "q"; q.textContent = x.q;
      const go = document.createElement("span"); go.className = "go"; go.setAttribute("aria-hidden", "true"); go.textContent = "Ask \u2192";
      b.append(v, q, go);
      b.setAttribute("aria-label", "Ask: " + x.q);
      b.addEventListener("click", () => ask(x.q));
      c.appendChild(b);
    });
  }

  function labelBits(parent, labelId) {
    const L = LABELS[labelId] || LABELS.unknown;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "label-chip";
    chip.textContent = "ⓘ " + L.name;
    const ex = document.createElement("div");
    ex.className = "label-explain";
    ex.textContent = L.explain;
    chip.addEventListener("click", () => ex.classList.toggle("open"));
    parent.append(chip, ex);
  }

  function addTurn(question) {
    const log = $("log");
    const q = document.createElement("div");
    q.className = "turn-q";
    q.textContent = question;
    log.appendChild(q);
    const a = document.createElement("div");
    a.className = "turn-a";
    const lab = document.createElement("div");
    lab.className = "lab";
    lab.textContent = "The avatar is thinking";
    a.appendChild(lab);
    log.appendChild(a);
    log.scrollTop = log.scrollHeight;
    return a;
  }

  function renderAnswer(a, r) {
    a.textContent = "";
    const lab = document.createElement("div");
    lab.className = "lab";
    const body = document.createElement("div");
    body.className = "body";

    if (r.type === "refusal") {
      a.classList.add("refusal");
      lab.textContent = "The avatar declines";
      body.textContent = r.answer;
      a.append(lab, body);
      labelBits(a, "withheld");
      if (r.rationale) {
        const why = document.createElement("div");
        why.className = "why";
        why.textContent = "Why: " + r.rationale;
        a.appendChild(why);
      }
      setAvatar("refusing", "The avatar declines this one, on purpose.");
      return;
    }

    if (r.type === "unknown") {
      a.classList.add("plaque");
      const ico = document.createElement("div"); ico.className = "ico"; ico.textContent = "THE RECORD IS SILENT";
      const p1 = document.createElement("p"); p1.textContent = "The approved testimony does not speak to this.";
      const p2 = document.createElement("p"); p2.style.color = "var(--muted)"; p2.textContent = "The avatar will not guess.";
      a.append(ico, p1, p2);
      if (r.suggestions && r.suggestions.length) {
        const s = document.createElement("div");
        s.className = "sugs";
        r.suggestions.forEach((x) => {
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = x.text;
          b.addEventListener("click", () => ask(x.text));
          s.appendChild(b);
        });
        a.appendChild(s);
      }
      $("boundary").classList.add("on");
      setAvatar("idle", "The record stops here. Choose another question.");
      return;
    }

    // match
    const isExcerpt = r.label === "testimony" || r.source === "excerpt";
    if (isExcerpt) {
      a.classList.add("excerpt-a");
      lab.textContent = "From the testimony" + (r.id ? " · excerpt " + r.id : "");
      appendMarked(body, r.answer);
      if (r.id && !quoted.some((x) => x.id === r.id)) quoted.push({ id: r.id, text: r.answer });
    } else {
      lab.textContent = "The avatar";
      appendMarked(body, r.answer);
    }
    a.append(lab, body);
    labelBits(a, r.label);

    if (r.cites && r.cites.length) {
      const wrap = document.createElement("div");
      r.cites.forEach((id) => {
        const p = document.createElement("button");
        p.type = "button";
        p.className = "pill";
        p.textContent = id;
        p.setAttribute("aria-label", "Show excerpt " + id);
        p.addEventListener("click", () => {
          if (quoted.some((x) => x.id === id)) setStage(5, id);
          else ask("Show me testimony " + id + ".");
        });
        wrap.appendChild(p);
      });
      a.appendChild(wrap);
    }

    if (isExcerpt && r.id) setStage(5, r.id);
    setAvatar("speaking", isExcerpt ? "The avatar is quoting the testimony." : "The avatar is answering.");
    setTimeout(() => { if (!busy) setAvatar("idle", "Waiting for your question."); }, 1800);
  }

  function renderUnavailable(a) {
    a.textContent = "";
    a.classList.add("plaque");
    const ico = document.createElement("div"); ico.className = "ico"; ico.textContent = "NO ANSWER";
    const p = document.createElement("p"); p.textContent = UNAVAILABLE;
    a.append(ico, p);
    setAvatar("unavailable", "The avatar is not able to answer right now.");
  }

  async function ask(question) {
    question = String(question || "").trim();
    if (!question || busy) return;
    touch();
    busy = true;
    document.querySelectorAll(".chip").forEach((b) => (b.disabled = true));
    $("boundary").classList.remove("on");
    const turn = addTurn(question);
    setAvatar("listening", "Searching the approved testimony for an answer…");
    try {
      const res = await fetch("/api/avatar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      if (!res.ok) throw new Error("status " + res.status);
      const r = await res.json();
      if (!r || !r.type) throw new Error("bad answer");
      busy = false;
      renderAnswer(turn, r);
    } catch (e) {
      busy = false;
      renderUnavailable(turn);
    } finally {
      busy = false;
      document.querySelectorAll(".chip").forEach((b) => (b.disabled = false));
      $("log").scrollTop = $("log").scrollHeight;
    }
  }

  // ---------- modes, modals, reset ----------
  function setMode(m) {
    mode = m;
    document.body.classList.toggle("classroom", m === "classroom");
    $("m-exhibit").setAttribute("aria-pressed", String(m === "exhibit"));
    $("m-class").setAttribute("aria-pressed", String(m === "classroom"));
    if (m === "classroom") clearTimeout(idle); else touch();
  }

  // Exhibit mode clears the room for the next visitor after 90 s of no use.
  function touch() {
    if (mode !== "exhibit") return;
    clearTimeout(idle);
    idle = setTimeout(resetAll, 90000);
  }
  function resetAll() {
    quoted.length = 0;
    $("log").textContent = "";
    setStage(4);
    setAvatar("idle", "Waiting for your question.");
    $("threshold").hidden = false;
  }

  function renderRules() {
    const ul = $("rules");
    ul.textContent = "";
    RULES.forEach(([title, detail, why]) => {
      const li = document.createElement("li");
      const b = document.createElement("strong");
      b.textContent = title;
      li.append(b, document.createTextNode(". " + detail));
      if (why) {
        const w = document.createElement("div");
        w.className = "rwhy";
        w.textContent = "Why: " + why;
        li.appendChild(w);
      }
      ul.appendChild(li);
    });
  }

  async function loadTranslation() {
    try {
      const res = await fetch("/api/translation", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.accounts) || !data.accounts.length) return;
      translation = data.accounts;
      const st = STAGES[2];
      st.bar = 30;
      st.barLabel = `${translation.length} accounts shown, redacted`;
      st.sub = "The interviews were translated into English. Here are some of the accounts as translated documents. Names, villages, the towns the women worked in and their ages are blacked out; the translator's own notes are kept in square brackets. The full set stays with Donkosira.";
      renderStages();
      if (stage === 3) renderText();
    } catch (e) {
      // stays "held by Donkosira"
    }
  }

  function wire() {
    $("enter").addEventListener("click", () => { $("threshold").hidden = true; touch(); });
    document.querySelectorAll("[data-open]").forEach((b) =>
      b.addEventListener("click", () => $("modal-" + b.dataset.open).classList.add("open"))
    );
    document.querySelectorAll("[data-close]").forEach((b) =>
      b.addEventListener("click", () => b.closest(".modal").classList.remove("open"))
    );
    document.querySelectorAll(".modal").forEach((m) =>
      m.addEventListener("click", (e) => { if (e.target === m) m.classList.remove("open"); })
    );
    $("m-exhibit").addEventListener("click", () => setMode("exhibit"));
    $("m-class").addEventListener("click", () => setMode("classroom"));
    $("askform").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = $("askin").value;
      $("askin").value = "";
      ask(v);
    });
    document.addEventListener("pointerdown", touch);

    renderRules();
    loadTranslation();
    renderStages();
    renderChips();
    renderText();
    setMode("exhibit");
  }

  document.addEventListener("DOMContentLoaded", wire);
})();
