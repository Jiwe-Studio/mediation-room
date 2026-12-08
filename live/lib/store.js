/**
 * lib/store.js — the private datastore (MongoDB Atlas), plus an in-memory twin for tests.
 *
 * Collections (database "mediation"):
 *   published_content  _id "pack"     the live content pack, with version + who published it
 *                      _id "settings" { enabled } — the off switch
 *   content_versions   every published pack, newest last, so a publish can be rolled back
 *   content_draft      _id "draft"    the pack being edited (admin only)
 *   sessions           one document per saved event; TTL index on expiresAt
 *
 * Privilege split (see admin/README.md): the public site's database user can only
 * read published_content and insert into sessions. Everything else here is for the
 * admin project. A function that needs more than the public user can do must not
 * be called from the public site.
 *
 * Nothing here ever logs content or visitor text.
 */
const crypto = require("crypto");

const SESSION_TTL_DAYS_DEFAULT = 120;
const SCHEMA_VERSION = 1;

// ---- contact masking: applied before any visitor text is written -----------
const MASKS = [
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]"],
  [/https?:\/\/\S+|www\.\S+/gi, "[link removed]"],
  [/(?<![\w@])@[A-Za-z0-9_.]{2,}/g, "[handle removed]"],
  [/(?<!\d)(?:\+?\d[\d\s().-]{7,}\d)(?!\d)/g, "[number removed]"],
];
function maskContacts(text) {
  let out = String(text == null ? "" : text);
  for (const [re, label] of MASKS) out = out.replace(re, label);
  return out;
}

function newSessionToken() {
  // The token is shown to the visitor once; only its hash is stored, so a copy
  // of the database cannot be used to delete or claim anyone's session.
  const token = crypto.randomBytes(24).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}
function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function expiryFrom(now, days) {
  return new Date(now.getTime() + days * 24 * 3600 * 1000);
}

/**
 * Builds a session event document. Pure, so both stores share it and tests can
 * check it without a database.
 */
function buildSessionEvent(input, opts = {}) {
  const now = opts.now || new Date();
  const days = opts.ttlDays || SESSION_TTL_DAYS_DEFAULT;
  if (!input || typeof input.sessionId !== "string" || !input.sessionId) throw new Error("sessionId required");
  if (!["turn", "feedback", "meta"].includes(input.kind)) throw new Error("kind must be turn|feedback|meta");
  const doc = {
    schema: SCHEMA_VERSION,
    sessionId: input.sessionId,
    tokenHash: input.tokenHash || null,
    seq: Number.isInteger(input.seq) ? input.seq : 0,
    kind: input.kind,
    createdAt: now,
    expiresAt: expiryFrom(now, days),
  };
  if (input.displayName) doc.displayName = maskContacts(String(input.displayName).slice(0, 60));
  if (input.kind === "turn") {
    doc.question = maskContacts(String(input.question || "").slice(0, 500));
    doc.label = typeof input.label === "string" ? input.label.slice(0, 80) : null;
    doc.entryId = typeof input.entryId === "string" ? input.entryId.slice(0, 80) : null;
    doc.refused = !!input.refused;
    doc.engine = typeof input.engine === "string" ? input.engine.slice(0, 40) : null;
  } else if (input.kind === "feedback") {
    doc.answers = {};
    for (const [k, v] of Object.entries(input.answers || {}).slice(0, 8)) {
      doc.answers[String(k).slice(0, 40)] = maskContacts(String(v).slice(0, 1500));
    }
  } else {
    doc.consent = input.consent === "named" ? "named" : "anonymous";
  }
  return doc;
}

// ---- in-memory twin -------------------------------------------------------
function createMemoryStore() {
  const published = new Map();
  const versions = [];
  const drafts = new Map();
  let sessions = [];
  let seq = 0;
  const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const store = {
    kind: "memory",
    async ensureIndexes() {},
    async getPublished() {
      return clone(published.get("pack")) || null;
    },
    async getSettings() {
      return { enabled: true, ...(clone(published.get("settings")) || {}) };
    },
    async setSettings(s, by) {
      published.set("settings", { _id: "settings", enabled: !!s.enabled, updatedAt: new Date().toISOString(), updatedBy: by || null });
    },
    async getDraft() {
      return clone(drafts.get("draft")) || null;
    },
    async saveDraft(pack, by) {
      drafts.set("draft", { _id: "draft", pack: clone(pack), updatedAt: new Date().toISOString(), updatedBy: by || null });
    },
    async publish(pack, by, note) {
      const version = ++seq;
      const doc = { _id: "pack", version, pack: clone(pack), publishedAt: new Date().toISOString(), publishedBy: by || null, note: note || "" };
      published.set("pack", doc);
      versions.push({ ...clone(doc), _id: `v${version}` });
      return version;
    },
    async listVersions() {
      return versions.map(({ pack, ...meta }) => clone(meta));
    },
    async rollbackTo(version, by) {
      const v = versions.find((x) => x.version === version);
      if (!v) throw new Error("no such version");
      return store.publish(v.pack, by, `rollback to v${version}`);
    },
    async insertSessionEvent(input, opts) {
      sessions.push(buildSessionEvent(input, opts));
    },
    async listSessions() {
      return clone(sessions);
    },
    async deleteSession(sessionId, token) {
      const h = hashToken(token);
      const before = sessions.length;
      sessions = sessions.filter((s) => !(s.sessionId === sessionId && s.tokenHash === h));
      return before - sessions.length;
    },
    async expireNow(now) {
      sessions = sessions.filter((s) => s.expiresAt > now);
    },
    async close() {},
  };
  return store;
}

// ---- MongoDB --------------------------------------------------------------
function createMongoStore(uri, dbName) {
  if (!uri) throw new Error("MONGODB_URI not set");
  const { MongoClient } = require("mongodb");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  let dbp = null;
  const db = async () => {
    if (!dbp) {
      // A failed connect must not be cached: the next call has to try again.
      dbp = client.connect().then(() => client.db(dbName || "mediation"), (e) => { dbp = null; throw e; });
    }
    return dbp;
  };
  const col = async (name) => (await db()).collection(name);
  const strip = (d) => (d ? (({ _id, ...rest }) => rest)(d) : null);

  return {
    kind: "mongo",
    // Admin only (needs createIndex).
    async ensureIndexes() {
      await (await col("sessions")).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await (await col("sessions")).createIndex({ sessionId: 1, seq: 1 });
      await (await col("content_versions")).createIndex({ version: 1 }, { unique: true });
    },
    // Public site: read-only.
    async getPublished() {
      return strip(await (await col("published_content")).findOne({ _id: "pack" }));
    },
    async getSettings() {
      const d = await (await col("published_content")).findOne({ _id: "settings" });
      return { enabled: true, ...(strip(d) || {}) };
    },
    // Public site: insert only.
    async insertSessionEvent(input, opts) {
      await (await col("sessions")).insertOne(buildSessionEvent(input, opts));
    },
    // ---- admin only below ----
    async setSettings(s, by) {
      await (await col("published_content")).replaceOne(
        { _id: "settings" },
        { _id: "settings", enabled: !!s.enabled, updatedAt: new Date().toISOString(), updatedBy: by || null },
        { upsert: true }
      );
    },
    async getDraft() {
      return strip(await (await col("content_draft")).findOne({ _id: "draft" }));
    },
    async saveDraft(pack, by) {
      await (await col("content_draft")).replaceOne(
        { _id: "draft" },
        { _id: "draft", pack, updatedAt: new Date().toISOString(), updatedBy: by || null },
        { upsert: true }
      );
    },
    async publish(pack, by, note) {
      const versions = await col("content_versions");
      const last = await versions.find().sort({ version: -1 }).limit(1).next();
      const version = (last ? last.version : 0) + 1;
      const doc = { version, pack, publishedAt: new Date().toISOString(), publishedBy: by || null, note: note || "" };
      await versions.insertOne({ ...doc }); // history first: a failed live write never loses a version
      await (await col("published_content")).replaceOne({ _id: "pack" }, { _id: "pack", ...doc }, { upsert: true });
      return version;
    },
    async listVersions() {
      return (await col("content_versions")).find({}, { projection: { _id: 0, pack: 0 } }).sort({ version: 1 }).toArray();
    },
    async rollbackTo(version, by) {
      const v = await (await col("content_versions")).findOne({ version });
      if (!v) throw new Error("no such version");
      return this.publish(v.pack, by, `rollback to v${version}`);
    },
    async listSessions() {
      return (await col("sessions")).find({}, { projection: { _id: 0 } }).sort({ createdAt: 1 }).toArray();
    },
    async deleteSession(sessionId, token) {
      const r = await (await col("sessions")).deleteMany({ sessionId, tokenHash: hashToken(token) });
      return r.deletedCount;
    },
    async close() {
      const p = dbp; dbp = null;
      if (p) { try { await p; } catch (e) { /* never connected */ } await client.close(); }
    },
  };
}

function createStoreFromEnv(env = process.env) {
  return createMongoStore(env.MONGODB_URI, env.MONGODB_DB);
}

module.exports = {
  SESSION_TTL_DAYS_DEFAULT,
  maskContacts,
  newSessionToken,
  hashToken,
  buildSessionEvent,
  createMemoryStore,
  createMongoStore,
  createStoreFromEnv,
};
