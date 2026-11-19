export async function initialize(db) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY NOT NULL,
      day TEXT NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS entries_day ON entries(day);
  `);
}

export async function readEntries(db, day) {
  const rows = day
    ? await db.getAllAsync('SELECT payload, hidden FROM entries WHERE day = ? ORDER BY rowid DESC', day)
    : await db.getAllAsync('SELECT payload, hidden FROM entries ORDER BY rowid DESC');
  return rows.map(({ payload, hidden }) => ({ ...JSON.parse(payload), hidden: Boolean(hidden) }));
}

export async function putEntry(db, entry) {
  await db.runAsync(`
    INSERT INTO entries (id, day, payload)
    VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET day = excluded.day, payload = excluded.payload
    WHERE entries.hidden = 0
  `, entry.id, entry.day, JSON.stringify(entry));
}
