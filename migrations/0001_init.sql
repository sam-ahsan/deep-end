-- Schema from the design doc. Tier: 1 Shallows … 6 Pearl.
CREATE TABLE packs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE prompts (
  id TEXT PRIMARY KEY, pack_id TEXT NOT NULL REFERENCES packs(id),
  text TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE answers (
  prompt_id TEXT NOT NULL REFERENCES prompts(id),
  id TEXT NOT NULL,
  label TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]',
  tier INTEGER NOT NULL CHECK (tier BETWEEN 1 AND 6),
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (prompt_id, id)
);
CREATE TABLE disputes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  prompt_id TEXT NOT NULL, raw_answer TEXT NOT NULL, normalized TEXT NOT NULL,
  note TEXT, room_code TEXT, created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_answer_id TEXT
);
CREATE INDEX disputes_open ON disputes(status, prompt_id);
CREATE TABLE matches (
  id TEXT PRIMARY KEY, room_code TEXT, started_at INTEGER, ended_at INTEGER,
  player_count INTEGER, bot_count INTEGER, rounds INTEGER, void_rounds INTEGER
);
