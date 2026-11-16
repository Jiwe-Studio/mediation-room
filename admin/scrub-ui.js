/**
 * scrub-ui.js — the scrub assistant page.
 *
 * Everything here happens in the tab. There is no network, no storage and no
 * logging of the text. All text is placed in the page with textContent, never
 * as markup, so a pasted "<script>" is just characters. test-scrub.js checks
 * this file for the obvious ways those guarantees could be broken by accident.
 */
(function () {
  "use strict";

  const S = window.Scrub;
  const SAMPLE = window.ScrubSample;
  const $ = (id) => document.getElementById(id);

  const KIND_LABEL = {
    contact: "Contact detail", name: "Name", place: "Place", lineage: "Family name", date: "Date",
    year: "Year", age: "Age", review_term: "Marked for review", kin: "Relationship", role: "Role",
    number: "Number", proper_noun: "Capitalised word",
  };

  const state = { text: "", standard: SAMPLE.SAMPLE_STANDARD, flags: [], decisions: {} };

  function el(tag, props, ...kids) {
    const node = document.createElement(tag);
    Object.keys(props || {}).forEach((k) => {
      const v = props[k];
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
      else if (["value", "checked", "disabled", "type", "title", "readOnly"].includes(k)) node[k] = v;
      else node.setAttribute(k, v);
    });
    kids.forEach((c) => node.appendChild(typeof c === "string" ? document.createTextNode(c) : c));
    return node;
  }
  const empty = (node) => { while (node.firstChild) node.removeChild(node.firstChild); };

  // ---- decisions ---------------------------------------------------------
  const actionOf = (f) => (state.decisions[f.id] && state.decisions[f.id].action) || (f.severity === "replace" ? "replace" : "pending");
  function setAction(f, action) {
    const prev = state.decisions[f.id] || {};
    state.decisions[f.id] = { action, replacement: prev.replacement };
    refresh();
  }
  function cycle(f) {
    const order = f.severity === "replace" ? ["replace", "keep"] : ["pending", "replace", "keep"];
    setAction(f, order[(order.indexOf(actionOf(f)) + 1) % order.length]);
  }

  // ---- rendering ---------------------------------------------------------
  function renderAnnotated() {
    const box = $("annotated");
    empty(box);
    let cursor = 0;
    state.flags.forEach((f) => {
      if (f.start > cursor) box.appendChild(document.createTextNode(state.text.slice(cursor, f.start)));
      box.appendChild(el("span", {
        class: `flag s-${actionOf(f)}`,
        title: `${KIND_LABEL[f.kind]} — click to change`,
        text: state.text.slice(f.start, f.end),
        onclick: () => cycle(f),
      }));
      cursor = f.end;
    });
    box.appendChild(document.createTextNode(state.text.slice(cursor)));
  }

  function renderFlags() {
    const list = $("flags");
    empty(list);
    state.flags.forEach((f) => {
      const a = actionOf(f);
      const input = el("input", {
        type: "text",
        value: (state.decisions[f.id] && state.decisions[f.id].replacement) || f.suggestion,
        "aria-label": `Replacement for ${KIND_LABEL[f.kind]}`,
        oninput: (e) => {
          const v = e.target.value;
          state.decisions[f.id] = { action: "replace", replacement: v && v !== f.suggestion ? v : undefined };
          renderAnnotated();
          renderOutput();
        },
      });
      const btn = (label, action) =>
        el("button", { class: a === action ? "on" : "", type: "button", text: label, onclick: () => setAction(f, action) });
      list.appendChild(el("div", { class: "frow" },
        el("span", { class: `badge ${f.severity === "replace" ? "hard" : ""}`, text: KIND_LABEL[f.kind] }),
        el("span", { class: "orig", text: f.text }),
        input,
        el("span", { class: "btns" }, btn("Replace", "replace"), btn("Keep", "keep"))
      ));
    });
  }

  function renderChecklist() {
    const ul = $("checks");
    empty(ul);
    S.CHECKLIST.forEach((q, i) => {
      ul.appendChild(el("li", {}, el("label", {},
        el("input", { type: "checkbox", id: `chk-${i}`, onchange: renderOutput }), " " + q)));
    });
  }

  function renderOutput() {
    const res = S.applyDecisions(state.text, state.flags, state.decisions);
    $("output").value = res.text;
    $("summary").textContent =
      `${state.flags.length} found · ${res.replaced} replaced · ${res.kept} kept · ${res.pending.length} still need your decision`;

    const residual = S.residualCheck(res.text, state.standard);
    const warn = $("residual");
    warn.hidden = residual.length === 0;
    warn.textContent = residual.length
      ? `Still in the text: ${residual.map((r) => `“${r.text}”`).join(", ")} — each is on the standard's must-replace list.`
      : "";
    $("override-row").hidden = residual.length === 0;
    if (residual.length === 0) $("override").checked = false;

    const unticked = S.CHECKLIST.filter((_, i) => !$(`chk-${i}`) || !$(`chk-${i}`).checked).length;
    const blockers = [];
    if (res.pending.length) blockers.push(`${res.pending.length} finding(s) still need a decision.`);
    if (residual.length && !$("override").checked) blockers.push("Listed names, places or contact details remain — replace them, or tick the confirmation above.");
    if (unticked) blockers.push(`${unticked} reviewer-checklist item(s) not yet ticked.`);
    const ul = $("blockers");
    empty(ul);
    blockers.forEach((b) => ul.appendChild(el("li", { text: b })));
    $("copy").disabled = blockers.length > 0;
    $("copy-msg").textContent = blockers.length ? "" : "Ready to copy.";
  }

  function refresh() {
    renderAnnotated();
    renderFlags();
    renderOutput();
  }

  // ---- actions -----------------------------------------------------------
  function clearEverything() {
    $("raw").value = "";
    $("output").value = "";
    state.text = "";
    state.flags = [];
    state.decisions = {};
    empty($("annotated"));
    empty($("flags"));
    empty($("checks"));
    empty($("blockers"));
    $("results").hidden = true;
    $("copy-msg").textContent = "";
  }

  function scan() {
    state.text = $("raw").value;
    let result;
    try {
      result = S.scan(state.text, state.standard);
    } catch (e) {
      $("standard-panel").open = true;
      showStandardMessages([e.message], []);
      return;
    }
    state.flags = result.flags;
    state.decisions = {};
    $("results").hidden = false;
    renderChecklist();
    refresh();
  }

  function showStandardMessages(errors, warnings) {
    const ul = $("standard-msg");
    empty(ul);
    errors.forEach((m) => ul.appendChild(el("li", { class: "warn", text: m })));
    warnings.forEach((m) => ul.appendChild(el("li", { text: "Note: " + m })));
  }

  function applyStandard() {
    let parsed;
    try {
      parsed = JSON.parse($("standard-json").value);
    } catch (e) {
      showStandardMessages(["That is not valid JSON."], []);
      return;
    }
    const { errors, warnings } = S.validateStandard(parsed);
    showStandardMessages(errors, warnings);
    if (errors.length) return;
    state.standard = parsed;
    $("standard-label").textContent = "Using: the standard you loaded (it stays in this tab and is gone when you close it).";
    if (!$("results").hidden) scan();
  }

  $("scan").addEventListener("click", scan);
  $("clear").addEventListener("click", clearEverything);
  $("sample").addEventListener("click", () => { $("raw").value = SAMPLE.SAMPLE_TEXT; });
  $("apply-standard").addEventListener("click", applyStandard);
  $("override").addEventListener("change", renderOutput);
  $("standard-file").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { $("standard-json").value = String(reader.result); applyStandard(); };
    reader.readAsText(file);
  });
  $("copy").addEventListener("click", () => {
    navigator.clipboard.writeText($("output").value).then(
      () => { $("copy-msg").textContent = "Copied. Use “Clear everything” when you are done."; },
      () => { $("copy-msg").textContent = "Could not copy automatically — select the text above and copy it."; }
    );
  });
  // Best effort: never leave pasted text behind in a tab that is going away.
  window.addEventListener("pagehide", clearEverything);

  $("standard-json").value = JSON.stringify(SAMPLE.SAMPLE_STANDARD, null, 2);
})();
