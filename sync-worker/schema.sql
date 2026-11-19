-- One vault per pair of phones. Items are opaque encrypted blobs; the server cannot read them.
CREATE TABLE IF NOT EXISTS vaults (id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS counters (vault TEXT PRIMARY KEY NOT NULL, rev INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items (
  vault TEXT NOT NULL,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  deleted INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (vault, id)
);
CREATE INDEX IF NOT EXISTS items_vault_rev ON items (vault, rev);
