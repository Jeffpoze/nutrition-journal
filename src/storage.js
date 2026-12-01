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
  // 2 (v0.3.0): editable settings such as goals, and favorite foods. A favorite
  // stores a snapshot of the food; logging it creates a separate diary entry.
  `CREATE TABLE IF NOT EXISTS settings (
     key TEXT PRIMARY KEY NOT NULL,
     value TEXT NOT NULL
   );
   CREATE TABLE IF NOT EXISTS favorites (
     key TEXT PRIMARY KEY NOT NULL,
     payload TEXT NOT NULL,
     created_at TEXT NOT NULL
   );`,
  // 3 (v0.3.0): workout sessions and medication doses (such as GLP-1), each with a lasting removal marker.
  `CREATE TABLE IF NOT EXISTS workouts (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS workouts_day ON workouts(day);
   CREATE TABLE IF NOT EXISTS doses (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS doses_day ON doses(day);`,
  // 4 (v0.3.0): samples read from Apple Health, keyed by their HealthKit id so repeated reads never duplicate.
  `CREATE TABLE IF NOT EXISTS health_samples (
     id TEXT PRIMARY KEY NOT NULL,
     type TEXT NOT NULL,
     day TEXT NOT NULL,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS health_samples_type_day ON health_samples(type, day);`,
  // 5 (v0.3.0): saved meals, each a named list of food snapshots logged together.
  `CREATE TABLE IF NOT EXISTS meals (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );`,
  // 6 (v0.3.0): change log for sync. Every local write stamps its record; pending ones are uploaded.
  `CREATE TABLE IF NOT EXISTS sync_changes (
     kind TEXT NOT NULL,
     id TEXT NOT NULL,
     updated INTEGER NOT NULL,
     pending INTEGER NOT NULL,
     PRIMARY KEY (kind, id)
   );
   CREATE INDEX IF NOT EXISTS sync_changes_pending ON sync_changes(pending);`,
  // 7 (v0.4.0): water logged in the app (glasses, coffee) and a note per day. Same record shape as workouts.
  `CREATE TABLE IF NOT EXISTS drinks (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS drinks_day ON drinks(day);
   CREATE TABLE IF NOT EXISTS notes (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );`,
  // 8 (v0.4.1): body scans — a full body composition report (muscle, water, visceral fat, segments) per scan.
  `CREATE TABLE IF NOT EXISTS scans (
     id TEXT PRIMARY KEY NOT NULL,
     day TEXT NOT NULL,
     hidden INTEGER NOT NULL DEFAULT 0,
     payload TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS scans_day ON scans(day);`,
  // 9: pantry stock, movement history, and saved labels on paired phones.
  `CREATE TABLE pantry (id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
   CREATE TABLE pantryMoves (id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
   INSERT INTO sync_changes (kind, id, updated, pending)
   SELECT 'setting', key, CAST(strftime('%s', 'now') AS INTEGER) * 1000, 1 FROM settings
   WHERE key GLOB 'packageLabel:*' AND length(key) = 27 AND substr(key, 14) NOT GLOB '*[^0-9]*'
   ON CONFLICT(kind, id) DO UPDATE SET updated = MAX(excluded.updated, sync_changes.updated + 1), pending = 1;
   UPDATE settings SET value = '0' WHERE key = 'syncCursor';`,
  // 10: shopping preferences and dated meals share the same encrypted sync as the pantry.
  `CREATE TABLE IF NOT EXISTS shopping (id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS mealPlans (id TEXT PRIMARY KEY NOT NULL, day TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
   UPDATE settings SET value = '0' WHERE key = 'syncCursor';`,
];

// Records the latest local change to a record so sync can upload it. Stamps only move forward.
const syncedSettings = new Set(['goals', 'bodyGoals', 'routine', 'doseSchedule']);
const isSyncedSetting = (key) => syncedSettings.has(key) || /^packageLabel:\d{14}$/.test(key);
async function touch(db, kind, id) {
  await db.runAsync(`INSERT INTO sync_changes (kind, id, updated, pending) VALUES (?, ?, ?, 1)
    ON CONFLICT(kind, id) DO UPDATE SET updated = MAX(excluded.updated, sync_changes.updated + 1), pending = 1`,
  kind, String(id), Date.now());
}
const recordKind = { workouts: 'workout', doses: 'dose', meals: 'meal', drinks: 'drink', notes: 'note', scans: 'scan', pantry: 'pantry', pantryMoves: 'pantryMove', shopping: 'shopping', mealPlans: 'mealPlan' };

// Workouts and doses share one shape: a JSON payload per id, newest first, removal as a marker.
const recordTypes = new Set(Object.keys(recordKind));
function table(name) {
  if (!recordTypes.has(name)) throw new Error('Unknown record type: ' + name);
  return name;
}

async function readRecords(db, name) {
  const rows = await db.getAllAsync(`SELECT payload FROM ${table(name)} WHERE hidden = 0 ORDER BY day DESC, rowid DESC`);
  return rows.map(({ payload }) => JSON.parse(payload));
}

async function putRecord(db, name, record) {
  await db.runAsync(`INSERT INTO ${table(name)} (id, day, payload) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET day = excluded.day, payload = excluded.payload WHERE hidden = 0`,
  record.id, record.day, JSON.stringify(record));
  await touch(db, recordKind[name], record.id);
}

async function hideRecord(db, name, id) {
  await db.runAsync(`UPDATE ${table(name)} SET hidden = 1 WHERE id = ?`, id);
  await touch(db, recordKind[name], id);
}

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
  await touch(db, 'entry', entry.id);
}

async function hideEntry(db, id) {
  await db.runAsync('UPDATE entries SET hidden = 1 WHERE id = ?', id);
  await touch(db, 'entry', id);
}

// Only for Undo right after a removal on this phone.
async function unhideEntry(db, id) {
  await db.runAsync('UPDATE entries SET hidden = 0 WHERE id = ?', id);
  await touch(db, 'entry', id);
}

async function readSettings(db) {
  const rows = await db.getAllAsync('SELECT key, value FROM settings');
  return Object.fromEntries(rows.map(({ key, value }) => [key, JSON.parse(value)]));
}

async function writeSetting(db, key, value) {
  await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key, JSON.stringify(value));
  if (isSyncedSetting(key)) await touch(db, 'setting', key);
}

async function readFavorites(db) {
  const rows = await db.getAllAsync('SELECT key, payload, created_at FROM favorites ORDER BY created_at DESC');
  return rows.map(({ key, payload, created_at: createdAt }) => ({ ...JSON.parse(payload), key, createdAt }));
}

async function putFavorite(db, food, createdAt = new Date().toISOString()) {
  const { key, createdAt: _ignored, lastDay, ...payload } = food;
  await db.runAsync('INSERT INTO favorites (key, payload, created_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING',
    key, JSON.stringify(payload), createdAt);
  await touch(db, 'favorite', key);
}

async function removeFavorite(db, key) {
  await db.runAsync('DELETE FROM favorites WHERE key = ?', key);
  await touch(db, 'favorite', key);
}

// Applies one sync batch: new or changed samples are upserted, samples deleted in Health are removed.
// Health samples sync as one bucket per type and day, which keeps the number of uploads small.
async function applyHealthChanges(db, { records = [], deleted = [] }) {
  const buckets = new Set(records.map((record) => `${record.type}|${record.day}`));
  for (const id of deleted) {
    const row = await db.getFirstAsync('SELECT type, day FROM health_samples WHERE id = ?', id);
    if (row) buckets.add(`${row.type}|${row.day}`);
  }
  for (const record of records) {
    await db.runAsync(`INSERT INTO health_samples (id, type, day, payload) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET type = excluded.type, day = excluded.day, payload = excluded.payload`,
    record.id, record.type, record.day, JSON.stringify(record));
  }
  for (const id of deleted) await db.runAsync('DELETE FROM health_samples WHERE id = ?', id);
  for (const bucket of buckets) await touch(db, 'health', bucket);
}

async function readHealthSamples(db, { types, sinceDay } = {}) {
  const where = [];
  const args = [];
  if (types?.length) { where.push(`type IN (${types.map(() => '?').join(',')})`); args.push(...types); }
  if (sinceDay) { where.push('day >= ?'); args.push(sinceDay); }
  const rows = await db.getAllAsync(`SELECT payload FROM health_samples ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY day`, ...args);
  return rows.map(({ payload }) => JSON.parse(payload));
}

async function clearHealthSamples(db) {
  const buckets = await db.getAllAsync('SELECT DISTINCT type, day FROM health_samples');
  await db.runAsync('DELETE FROM health_samples');
  for (const { type, day } of buckets) await touch(db, 'health', `${type}|${day}`);
}

module.exports = {
  applyHealthChanges, readHealthSamples, clearHealthSamples,
  initialize, readEntries, putEntry, hideEntry, unhideEntry, readSettings, writeSetting,
  readFavorites, putFavorite, removeFavorite, readRecords, putRecord, hideRecord, isSyncedSetting, schemaVersion: migrations.length,
};
