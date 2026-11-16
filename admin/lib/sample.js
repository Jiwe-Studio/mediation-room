/**
 * sample.js — SYNTHETIC demo data for the scrub assistant. Every name,
 * place and event below is invented. It exists so the tool can be tried,
 * tested and demonstrated without any real testimony or any real list of
 * names ever being involved. A real standard (a private list of real
 * names and places) must never be committed here.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ScrubSample = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLE_STANDARD = {
    schema: 1,
    // Each entry is one thing; an array lists its variants. All variants of
    // an entry share a placeholder number so the story stays coherent.
    names: [["Maren", "Maren Oduya"], "Tobias", "Ilse"],
    places: ["Brightwater", "Ostrel River", ["Harlow Market", "the Harlow market"]],
    lineage: ["Valdane"],
    // Anything that should always be shown to a person for a decision.
    review_terms: ["schoolteacher", "the flood of the third year"],
    placeholders: { name: "PERSON", place: "PLACE", lineage: "FAMILY", contact: "CONTACT", date: "DATE" },
    options: { numbered: true, flag_proper_nouns: true, flag_numbers: true, flag_default_terms: true },
  };

  const SAMPLE_TEXT =
    "My name is Maren Oduya and I grew up near Brightwater, close to the Ostrel River. " +
    "On 12 March 1987 my uncle took me to Harlow Market for the first time. I was 14 years old. " +
    "The schoolteacher, Mr Pell, told us that 23 families from the Valdane side had moved away that year. " +
    "Tobias's shop was the only one open, and the chief asked my grandmother to speak with Ilse about the water. " +
    "You can reach the committee on 0712 345 678 or at committee@brightwater-example.org. " +
    "In 1994 the flood of the third year changed everything for us.";

  return { SAMPLE_STANDARD, SAMPLE_TEXT };
});
