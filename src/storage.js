// Each migration runs once, in order, inside a transaction. PRAGMA user_version
// records the last one applied. Never edit or reorder a released migration:
// append a new one so existing installs upgrade in place.
const migrations = [
  // 1: the v0.1.0 schema. Installs from v0.1.0 already have this table and
  // index, so this only records the version and leaves their entries intact.
  `CREATE TABLE IF NOT EXISTS entries (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS entries_day ON entries(day);`,
];

async function initialize(db) {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const { user_version: current } = await db.getFirstAsync('PRAGMA user_version');
  if (current > migrations.length) {
    throw new Error('This diary was saved by a newer version of Nutrition Journal. Install the latest version.');
  }
  for (let version = current + 1; version <= migrations.length; version++) {
    await db.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.execAsync(migrations[version - 1]);
      await transaction.execAsync(`PRAGMA user_version = ${version}`);
    });
  }
}

async function readEntries(db, day) {
  const rows = day
    ? await db.getAllAsync('SELECT payload, hidden FROM entries WHERE day = ? ORDER BY rowid DESC', day)
    : await db.getAllAsync('SELECT payload, hidden FROM entries ORDER BY rowid DESC');
  return rows.map(({ payload, hidden }) => ({ ...JSON.parse(payload), hidden: Boolean(hidden) }));
}

// Updates never revive a removed entry: removal is a lasting marker.
async function putEntry(db, entry) {
  const { hidden, ...payload } = entry;
  await db.runAsync(`
    INSERT INTO entries (id, day, hidden, payload)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET day = excluded.day, payload = excluded.payload
    WHERE entries.hidden = 0
  `, entry.id, entry.day, hidden ? 1 : 0, JSON.stringify(payload));
}

async function hideEntry(db, id) {
  await db.runAsync('UPDATE entries SET hidden = 1 WHERE id = ?', id);
}

module.exports = { initialize, readEntries, putEntry, hideEntry, schemaVersion: migrations.length };
