# Mediation Room — admin

Early stage. Only the **scrub assistant** exists so far. The rest is planned and recorded below so the reasoning isn't lost.

This folder lives in the `mediation-room` repository, which is **public**. It holds code and invented sample data only. Real content, real lists of names and places, credentials and session logs never go here; see "Never commit" at the end.

## Scrub assistant (built)

A page for working through an excerpt of testimony and deciding what to replace before it goes into a content pack.

```
node serve.js        # then open http://localhost:8200  (this computer only)
node test-scrub.js   # 76 tests
```

**What it does.** Finds names, places and family names from a private list (matching ignores case and accents); email, phone, URLs and handles; full dates; and, for a person to weigh, years, ages, numbers, relationship and role terms, and unlisted capitalised words. Findings that must be replaced come with a numbered placeholder (`[PERSON 1]`), and every variant of one entry shares a number so the story stays coherent. Findings that need judgement are only flagged — they stay *pending* until a person decides, so nothing is waved through.

**What it does not do, and must never be described as doing.** It does not make text anonymous. It cannot see indirect identifiers: an event few people would know about, a combination of harmless details that points to one person, dialect markers, a third party who never consented. That is why copying the result is blocked until every finding is decided and a reviewer checklist is ticked, and why a listed name that is deliberately kept needs an explicit confirmation.

**Where the text goes.** Nowhere. The page runs entirely in the tab:
- A Content-Security-Policy forbids every network connection and form submission.
- `test-scrub.js` fails if the browser code ever uses `fetch`, XHR, beacons, sockets, storage, cookies, `eval` or `innerHTML`.
- All text is placed with `textContent`, so a pasted `<script>` is just characters.
- `serve.js` listens on `127.0.0.1` only and serves a fixed list of files.

**The standard.** The names and places it looks for live in a *standard* (JSON, schema 1; see `lib/sample.js`). The sample is entirely invented. A real standard is a list of real names and places, so it is private: paste it into the page or load it from a file on your computer; it stays in the tab. Never commit one — `.gitignore` excludes `*.private.json`.

Limits worth knowing: the built-in cues for relationships and roles are English only (other languages need their terms added to the standard's `review_terms`), and unlisted names at the very start of a sentence cannot be told apart from ordinary capitalised words, so the private list does the real work there.

## Planned: a hosted admin

Decisions recorded 2026-11-05 (Donkosira has final sign-off; the choices below are the project owner's):

- **Same repository, separate deployment.** This folder is deployed as its own Vercel project and URL, never as part of the public site. It is code only.
- **Sign-in: named accounts, added by hand.** Not one shared login. Each person gets their own account, created by an owner; a password (stored only as a scrypt hash) plus an authenticator-app code. Two roles: *owner* (manages accounts, guardrails and the OpenRouter panel) and *editor* (entries, persona, sessions). A shared account would make "who changed or read what" unanswerable and could not be revoked for one person without changing it for everyone, on a system holding real testimony and a workspace-wide OpenRouter key. Logins are rate-limited.
- **One private datastore: MongoDB Atlas.** It holds the real content pack (a draft and a published version, with history so a publish can be rolled back), the anonymisation standard, the persona text, our guardrail extensions, the accounts, and the session logs. Sessions expire automatically and a visitor can delete theirs. Nothing real is stored in git.
- **Least-privilege database users.** The public site gets one that can only read the published content and insert sessions. Only the admin can read sessions, write content or manage accounts.
- **The scrub assistant** runs inside the signed-in admin and still works client-side: raw text is never uploaded; only the excerpt a person approves is saved.
- **Editors** for: content entries; persona voice (voice guide and the authored persona text); the anonymisation standard; our own guardrails (refusal triggers, answers, reasons, hard rules); OpenRouter's guardrails; and reviewing sessions.
- **Our own guardrails** are drafts that must pass the refusal tests before they publish. The core protections stay enforced in code; the admin extends and tunes them. Weakening one is a reviewed code change, not an admin click.
- **OpenRouter guardrails** are edited through its API, which needs a management key able to change spend limits, allowed models and retention enforcement for the whole workspace. Edits show a diff, need confirmation, cover a fixed list of settings, are owner-only, and are logged with who changed what.
- **Sessions** are opt-in for visitors, named or anonymous, with plain-language consent, no IP addresses or cookies, contact details masked at write time, and expiry. Review results in edits to the content, not in retained transcripts.

## Never commit

A real standard, a real content pack, session logs, `.env` files, database connection strings, keys or tokens.
