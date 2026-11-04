# Content packs

A pack is plain data: the opening voice passage, the answer bank, the persona/process answers and the greeting. The engine in `matcher.js` is the same for every pack. Policy — the mediation labels, the refusal rules and the hard-rules list — stays in `matcher.js`, not in a pack.

## Files

- `synthetic.json` — the public demo pack. The one source of truth.
- `synthetic.pack.js` — generated from it by `node tools/build-pack-js.js`, so the static page can load it with a plain `<script>` tag. `node test-pack.js` fails if it is out of date.

## Format (schema 1)

```json
{
  "schema": 1,
  "id": "synthetic",
  "origin": "synthetic",
  "voice_intro": { "label": "synthetic", "polished": "…", "rough": "…" },
  "qa":        [ { "id": "q1", "question": "…", "label": "context", "answer": "…", "rough": "optional" } ],
  "process":   [ { "id": "p1", "question": "What are you?", "label": "process", "answer": "…" } ],
  "greetings": [ { "id": "g1", "question": "Hello / Hi / Hey", "label": "process", "answer": "…" } ]
}
```

- `origin` is `synthetic` or `real-anonymised`. An entry may set its own `origin`; otherwise it inherits the pack's.
- `label` is an id from `LABELS` in `matcher.js`.
- Ids are unique across all three banks. `process` must contain `p1` (identity questions are routed to it).
- Real-origin content may not be labelled `synthetic`, so a visitor is never told real testimony is synthetic.

Check a pack with `node tools/validate-pack.js <file>`. It prints ids and field names only, never entry text, so it is safe to run on a private pack.

## Real packs

A real pack never goes in this folder or in this repository, which is public. It is served from the server out of a private location, selected by the deployment (`CONTENT_PACK`), and is never sent to a browser. A visitor cannot choose a pack.

Real packs are published only with Donkosira's final sign-off. That is stated here once and is not repeated per entry or per release.
