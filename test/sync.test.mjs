// Two phones syncing through the real Worker code, with Node's SQLite standing in for D1 and the app database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../sync-worker/src/handler.js';

const require = createRequire(import.meta.url);
const storage = require('../src/storage.js');
const { syncStore, queueEverything, pendingCount } = require('../src/syncStore.js');
const sync = require('../src/sync.js');

function d1() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../sync-worker/schema.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => ({
    sql, args,
    bind: (...values) => statement(sql, values),
    first: async () => sqlite.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
    run: async () => sqlite.prepare(sql).run(...args),
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        for (const item of statements) sqlite.prepare(item.sql).run(...item.args);
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function phone() {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql) => sqlite.exec(sql),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    withExclusiveTransactionAsync: async (task) => {
      sqlite.exec('BEGIN EXCLUSIVE');
      try { await task(db); sqlite.exec('COMMIT'); } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  };
  return db;
}

const server = d1();
let online = true;
const fetchImpl = async (url, init) => {
  if (!online) throw new TypeError('Network request failed');
  return handle(new Request(url, init), { DB: server });
};
const run = (db, keys) => sync.runSync({ url: 'https://sync.example', keys, store: syncStore(db), fetchImpl, randomBytes });

const entry = (id, extra = {}) => ({ id, day: '2026-11-18', meal: 'Lunch', name: 'Food ' + id, amount: '1 serving', time: '',
  source: 'manual', kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, ...extra });

test('a pairing code round-trips and keys are deterministic', () => {
  const secret = randomBytes(32);
  const code = sync.pairingCode(secret);
  assert.deepEqual(Buffer.from(sync.readPairingCode(code)), Buffer.from(secret));
  assert.equal(sync.deriveKeys(secret).vault, sync.deriveKeys(sync.readPairingCode(code)).vault);
  assert.throws(() => sync.readPairingCode('hello'), /not a Nutrition Journal/);
  assert.throws(() => sync.readPairingCode('NJ1-abc'), /incomplete/);
});

test('two phones sync entries, Health data, goals, deletions and edits through the encrypted relay', async () => {
  const iphone = phone();
  const pixel = phone();
  await storage.initialize(iphone);
  await storage.initialize(pixel);
  const keys = sync.deriveKeys(randomBytes(32));

  // iPhone data before pairing, including a weigh-in read from Apple Health (synthetic values).
  await storage.putEntry(iphone, entry('a'));
  await storage.putEntry(iphone, entry('b'));
  const weighIn = { id: 'HK-1', type: 'weight', day: '2026-11-18', value: 180.2, unit: 'lb', start: '2026-11-18T12:05:00.000Z',
    end: '2026-11-18T12:05:00.000Z', source: 'Example Scale', bundle: 'com.example.scale' };
  await storage.applyHealthChanges(iphone, { records: [weighIn] });
  await storage.writeSetting(iphone, 'goals', { kcal: 1800 });
  await storage.writeSetting(iphone, 'healthAnchors', { weight: 'local only' });
  await queueEverything(iphone);

  const first = await run(iphone, keys);
  assert.equal(first.pushed, 4);
  assert.equal(await pendingCount(iphone), 0);
  // The server holds ciphertext only.
  const stored = server.sqlite.prepare('SELECT data FROM items').all().map((row) => row.data).join('');
  assert.ok(!stored.includes('Example Scale') && !Buffer.from(stored, 'base64url').toString('latin1').includes('Example Scale'));

  // The Pixel joins with its own earlier entry.
  await storage.putEntry(pixel, entry('p'));
  await queueEverything(pixel);
  const joined = await run(pixel, keys);
  assert.equal(joined.pulled, 4);
  const [synced] = await storage.readHealthSamples(pixel);
  assert.deepEqual(synced, weighIn, 'the weigh-in keeps its source, unit and timestamp');
  assert.deepEqual((await storage.readSettings(pixel)).goals, { kcal: 1800 });
  assert.equal((await storage.readSettings(pixel)).healthAnchors, undefined, 'phone-only settings stay on their phone');

  // Repeating a sync changes nothing and duplicates nothing.
  const again = await run(pixel, keys);
  assert.deepEqual([again.pushed, again.pulled], [0, 0]);
  assert.equal((await storage.readEntries(pixel)).length, 3);

  // The Pixel edits one entry and deletes another; the iPhone picks both up, plus the Pixel's own entry.
  await new Promise((resolve) => setTimeout(resolve, 5));
  await storage.putEntry(pixel, { ...entry('a'), kcal: 250 });
  await storage.hideEntry(pixel, 'b');
  await run(pixel, keys);
  await run(iphone, keys);
  const onIphone = Object.fromEntries((await storage.readEntries(iphone)).map((item) => [item.id, item]));
  assert.equal(onIphone.a.kcal, 250);
  assert.equal(onIphone.b.hidden, true);
  assert.equal(onIphone.p.name, 'Food p');
});

test('offline changes wait and upload later; the newer of two offline edits wins', async () => {
  const one = phone();
  const two = phone();
  await storage.initialize(one);
  await storage.initialize(two);
  const keys = sync.deriveKeys(randomBytes(32));
  await storage.putEntry(one, entry('x'));
  await run(one, keys);
  await run(two, keys);

  online = false;
  await storage.putEntry(one, { ...entry('x'), kcal: 300 });
  await assert.rejects(run(one, keys), /connection/);
  assert.equal(await pendingCount(one), 1, 'the change is kept for later');
  await new Promise((resolve) => setTimeout(resolve, 5));
  await storage.putEntry(two, { ...entry('x'), kcal: 400 }); // edited later on the other phone
  online = true;

  await run(one, keys);
  await run(two, keys);
  await run(one, keys);
  assert.equal((await storage.readEntries(one))[0].kcal, 400);
  assert.equal((await storage.readEntries(two))[0].kcal, 400);
});

test('a wrong key cannot read or write a vault', async () => {
  const db = phone();
  await storage.initialize(db);
  const keys = sync.deriveKeys(randomBytes(32));
  await storage.putEntry(db, entry('k'));
  await run(db, keys);
  const intruder = { ...sync.deriveKeys(randomBytes(32)), vault: keys.vault };
  const other = phone();
  await storage.initialize(other);
  await storage.putEntry(other, entry('evil'));
  await assert.rejects(run(other, intruder), /no longer paired/);
  assert.equal(server.sqlite.prepare('SELECT COUNT(*) AS n FROM items WHERE vault = ?').get(keys.vault).n, 1);
});
