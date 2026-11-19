const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const storage = require('../src/storage');
const { initialize, readEntries, putEntry, hideEntry, schemaVersion } = storage;

// A minimal stand-in for the expo-sqlite async API, backed by Node's SQLite.
function open() {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    sqlite,
    execAsync: async (sql) => sqlite.exec(sql),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    withExclusiveTransactionAsync: async (task) => {
      sqlite.exec('BEGIN EXCLUSIVE');
      try {
        await task(db);
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return db;
}

// Exactly what v0.1.0 created on first launch, with no user_version set.
const v010Schema = `
  CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY NOT NULL,
    day TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS entries_day ON entries(day);`;

const food = { id: 'manual-1', day: '2026-11-19', meal: 'Breakfast', name: 'Oats', amount: '40 g',
  time: '', source: 'manual', kcal: 150, protein: 5, carbs: null, fat: 3, fiber: 4 };

test('upgrading a v0.1.0 diary keeps entries, removals and dates', async () => {
  const db = open();
  db.sqlite.exec(v010Schema);
  const insert = db.sqlite.prepare('INSERT INTO entries (id, day, hidden, payload) VALUES (?, ?, ?, ?)');
  insert.run(food.id, food.day, 0, JSON.stringify(food));
  const removed = { ...food, id: 'cronometer:x:1', source: 'cronometer', day: '2026-11-18' };
  insert.run(removed.id, removed.day, 1, JSON.stringify(removed));

  await initialize(db);
  assert.equal((await db.getFirstAsync('PRAGMA user_version')).user_version, schemaVersion);
  const entries = await readEntries(db);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.find((entry) => entry.id === food.id), { ...food, hidden: false });
  assert.equal(entries.find((entry) => entry.id === removed.id).hidden, true);
  assert.equal((await readEntries(db, '2026-11-19')).length, 1);

  // Opening again is a no-op.
  await initialize(db);
  assert.equal((await readEntries(db)).length, 2);
});

test('a fresh install creates the schema', async () => {
  const db = open();
  await initialize(db);
  await putEntry(db, food);
  assert.deepEqual(await readEntries(db), [{ ...food, hidden: false }]);
});

test('a diary from a newer app version is not opened', async () => {
  const db = open();
  db.sqlite.exec(v010Schema + `PRAGMA user_version = ${schemaVersion + 1};`);
  await assert.rejects(initialize(db), /newer version/);
});

test('removed entries stay removed when written again', async () => {
  const db = open();
  await initialize(db);
  await putEntry(db, food);
  await hideEntry(db, food.id);
  await putEntry(db, { ...food, kcal: 999 });
  const [entry] = await readEntries(db);
  assert.equal(entry.hidden, true);
  assert.equal(entry.kcal, 150);
});

test('settings and favorites survive reopening, and favorites are unique per food', async () => {
  const db = open();
  db.sqlite.exec(v010Schema);
  await initialize(db);
  await storage.writeSetting(db, 'goals', { kcal: 2000, protein: null });
  await storage.putFavorite(db, { key: 'k1', name: 'Oats', amount: '40 g', kcal: 150, lastDay: '2026-11-19' });
  await storage.putFavorite(db, { key: 'k1', name: 'Oats again', amount: '40 g', kcal: 1 });
  await initialize(db);
  assert.deepEqual(await storage.readSettings(db), { goals: { kcal: 2000, protein: null } });
  const favorites = await storage.readFavorites(db);
  assert.equal(favorites.length, 1);
  assert.equal(favorites[0].name, 'Oats');
  assert.equal(favorites[0].lastDay, undefined);
  await storage.removeFavorite(db, 'k1');
  assert.equal((await storage.readFavorites(db)).length, 0);
});

test('undo brings back an entry removed moments ago', async () => {
  const db = open();
  await initialize(db);
  await putEntry(db, food);
  await hideEntry(db, food.id);
  await storage.unhideEntry(db, food.id);
  assert.equal((await readEntries(db))[0].hidden, false);
});

test('workouts and doses are saved, updated and removed with lasting markers', async () => {
  const db = open();
  await initialize(db);
  const session = { id: 'w1', day: '2026-11-16', finishedAt: null, exercises: [] };
  await storage.putRecord(db, 'workouts', session);
  await storage.putRecord(db, 'workouts', { ...session, finishedAt: '2026-11-16T18:12:00Z' });
  assert.equal((await storage.readRecords(db, 'workouts'))[0].finishedAt, '2026-11-16T18:12:00Z');
  await storage.putRecord(db, 'doses', { id: 'd1', day: '2026-11-17', medication: 'Example', dose: '1 mg' });
  await storage.hideRecord(db, 'doses', 'd1');
  await storage.putRecord(db, 'doses', { id: 'd1', day: '2026-11-17', medication: 'Example', dose: '2 mg' });
  assert.equal((await storage.readRecords(db, 'doses')).length, 0);
  await assert.rejects(storage.readRecords(db, 'entries; DROP TABLE entries'), /Unknown record type/);
});

test('repeated Health reads never duplicate samples, and Health deletions are applied', async () => {
  const db = open();
  await initialize(db);
  const record = { id: 'HK-1', type: 'weight', day: '2026-11-18', value: 180, unit: 'lb', source: 'Example Scale' };
  await storage.applyHealthChanges(db, { records: [record, { ...record, id: 'HK-2', day: '2026-11-19' }] });
  await storage.applyHealthChanges(db, { records: [record] });
  assert.equal((await storage.readHealthSamples(db, { types: ['weight'] })).length, 2);
  await storage.applyHealthChanges(db, { deleted: ['HK-1'] });
  assert.deepEqual((await storage.readHealthSamples(db)).map((item) => item.id), ['HK-2']);
  assert.equal((await storage.readHealthSamples(db, { sinceDay: '2026-11-20' })).length, 0);
  await storage.clearHealthSamples(db);
  assert.equal((await storage.readHealthSamples(db)).length, 0);
});
