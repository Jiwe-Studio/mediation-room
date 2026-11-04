#!/usr/bin/env node
/**
 * validate-pack.js — checks a content pack against the schema.
 *
 * Usage: node tools/validate-pack.js <path-to-pack.json>
 *
 * Exits 0 if the pack is valid, 1 if it has errors. Warnings don't fail.
 *
 * Safe to run on a pack whose contents must stay private: it prints only
 * entry ids and field names, never entry text, so CI logs and terminals
 * don't end up holding a copy of the content.
 */
const fs = require("fs");
const { validatePack } = require("../matcher.js");

const file = process.argv[2];
if (!file) {
  console.error("usage: node tools/validate-pack.js <path-to-pack.json>");
  process.exit(2);
}

let pack;
try {
  pack = JSON.parse(fs.readFileSync(file, "utf8"));
} catch (e) {
  console.error(`could not read ${file} as JSON: ${e.message}`);
  process.exit(2);
}

const { errors, warnings } = validatePack(pack);
warnings.forEach((w) => console.log(`warning: ${w}`));
errors.forEach((e) => console.log(`error:   ${e}`));

if (errors.length > 0) {
  console.log(`\nINVALID — ${errors.length} error(s), ${warnings.length} warning(s)`);
  process.exit(1);
}
const counts = ["qa", "process", "greetings"].map((k) => `${k}: ${pack[k].length}`).join(", ");
console.log(`OK — pack "${pack.id}" (origin: ${pack.origin}) — ${counts}, ${warnings.length} warning(s)`);
