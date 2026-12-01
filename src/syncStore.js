// Connects sync to the local database: which changes are waiting, what each record looks like now,
// and how a change from the other phone is applied. Remote changes are written directly so they
// are not uploaded again.
const { isSyncedSetting } = require('./storage');

const recordTables = { workout: 'workouts', dose: 'doses', meal: 'meals', drink: 'drinks', note: 'notes', scan: 'scans', pantry: 'pantry', pantryMove: 'pantryMoves', shopping: 'shopping', mealPlan: 'mealPlans' };

async function stamp(db, kind, id) {
  return db.getFirstAsync('SELECT updated, pending FROM sync_changes WHERE kind = ? AND id = ?', kind, id);
}

// Queues every existing record, for the first sync on a phone.
async function queueEverything(db, now = Date.now()) {
  const add = async (kind, ids) => {
    for (const id of ids) {
      await db.runAsync(`INSERT INTO sync_changes (kind, id, updated, pending) VALUES (?, ?, ?, 1)
        ON CONFLICT(kind, id) DO UPDATE SET pending = 1`, kind, String(id), now);
    }
  };
  await add('entry', (await db.getAllAsync('SELECT id FROM entries')).map((row) => row.id));
  await add('favorite', (await db.getAllAsync('SELECT key FROM favorites')).map((row) => row.key));
  for (const [kind, table] of Object.entries(recordTables)) {
    await add(kind, (await db.getAllAsync(`SELECT id FROM ${table}`)).map((row) => row.id));
  }
  const keys = (await db.getAllAsync('SELECT key FROM settings')).map((row) => row.key).filter((key) => isSyncedSetting(key));
  await add('setting', keys);
  await add('health', (await db.getAllAsync('SELECT DISTINCT type, day FROM health_samples')).map((row) => `${row.type}|${row.day}`));
}

async function build(db, { kind, id, updated }) {
  const change = { kind, id, updated, deleted: false, body: null };
  if (kind === 'entry') {
    const row = await db.getFirstAsync('SELECT payload, hidden FROM entries WHERE id = ?', id);
    if (!row) return { ...change, deleted: true };
    return { ...change, deleted: Boolean(row.hidden), body: JSON.parse(row.payload) };
  }
  if (kind === 'favorite') {
    const row = await db.getFirstAsync('SELECT payload, created_at FROM favorites WHERE key = ?', id);
    return row ? { ...change, body: { ...JSON.parse(row.payload), createdAt: row.created_at } } : { ...change, deleted: true };
  }
  if (recordTables[kind]) {
    const row = await db.getFirstAsync(`SELECT payload, hidden FROM ${recordTables[kind]} WHERE id = ?`, id);
    if (!row) return { ...change, deleted: true };
    return { ...change, deleted: Boolean(row.hidden), body: JSON.parse(row.payload) };
  }
  if (kind === 'setting') {
    const row = await db.getFirstAsync('SELECT value FROM settings WHERE key = ?', id);
    return row ? { ...change, body: JSON.parse(row.value) } : { ...change, deleted: true };
  }
  if (kind === 'health') {
    const [type, day] = id.split('|');
    const rows = await db.getAllAsync('SELECT payload FROM health_samples WHERE type = ? AND day = ?', type, day);
    return rows.length ? { ...change, body: rows.map((row) => JSON.parse(row.payload)) } : { ...change, deleted: true };
  }
  return { ...change, deleted: true };
}

async function write(db, { kind, id, deleted, body, updated }) {
  if (kind === 'entry') {
    if (body) {
      await db.runAsync(`INSERT INTO entries (id, day, hidden, payload) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET day = excluded.day, hidden = excluded.hidden, payload = excluded.payload`,
      id, body.day, deleted ? 1 : 0, JSON.stringify(body));
    } else await db.runAsync('UPDATE entries SET hidden = 1 WHERE id = ?', id);
    return true;
  }
  if (kind === 'favorite') {
    if (deleted || !body) await db.runAsync('DELETE FROM favorites WHERE key = ?', id);
    else {
      const { createdAt, ...payload } = body;
      await db.runAsync(`INSERT INTO favorites (key, payload, created_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET payload = excluded.payload`, id, JSON.stringify(payload), createdAt ?? new Date(updated).toISOString());
    }
    return true;
  }
  if (recordTables[kind]) {
    const table = recordTables[kind];
    if (body) {
      const payload = kind === 'workout' && body.source === 'REPULSE'
        ? { ...body, importedAt: new Date().toISOString() } : body;
      await db.runAsync(`INSERT INTO ${table} (id, day, hidden, payload) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET day = excluded.day, hidden = excluded.hidden, payload = excluded.payload`,
      id, body.day, deleted ? 1 : 0, JSON.stringify(payload));
    } else await db.runAsync(`UPDATE ${table} SET hidden = 1 WHERE id = ?`, id);
    return true;
  }
  if (kind === 'setting' && isSyncedSetting(id)) {
    if (deleted) await db.runAsync('DELETE FROM settings WHERE key = ?', id);
    else await db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      id, JSON.stringify(body));
    return true;
  }
  if (kind === 'health') {
    const [type, day] = id.split('|');
    await db.runAsync('DELETE FROM health_samples WHERE type = ? AND day = ?', type, day);
    for (const record of deleted || !body ? [] : body) {
      await db.runAsync(`INSERT INTO health_samples (id, type, day, payload) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET type = excluded.type, day = excluded.day, payload = excluded.payload`,
      record.id, record.type, record.day, JSON.stringify(record));
    }
    return true;
  }
  return false;
}

// The newer change wins, deletions and restores included. Returns true when something changed here.
async function apply(db, change) {
  const local = await stamp(db, change.kind, change.id);
  if (local && local.updated >= change.updated) return false;
  let changed = false;
  await db.withExclusiveTransactionAsync(async (transaction) => {
    changed = await write(transaction, change);
    if (changed) {
      await transaction.runAsync(`INSERT INTO sync_changes (kind, id, updated, pending) VALUES (?, ?, ?, 0)
        ON CONFLICT(kind, id) DO UPDATE SET updated = excluded.updated, pending = 0`, change.kind, change.id, change.updated);
    }
  });
  return changed;
}

function syncStore(db) {
  return {
    pending: () => db.getAllAsync('SELECT kind, id, updated FROM sync_changes WHERE pending = 1 ORDER BY updated'),
    build: (change) => build(db, change),
    // A change made while uploading stays pending because its stamp moved on.
    acknowledge: async (changes) => {
      for (const change of changes) {
        await db.runAsync('UPDATE sync_changes SET pending = 0 WHERE kind = ? AND id = ? AND updated = ?', change.kind, change.id, change.updated);
      }
    },
    apply: (change) => apply(db, change),
    cursor: async () => {
      const row = await db.getFirstAsync("SELECT value FROM settings WHERE key = 'syncCursor'");
      return row ? Number(JSON.parse(row.value)) : 0;
    },
    setCursor: (rev) => db.runAsync(`INSERT INTO settings (key, value) VALUES ('syncCursor', ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`, JSON.stringify(rev)),
  };
}

const pendingCount = async (db) => (await db.getFirstAsync('SELECT COUNT(*) AS count FROM sync_changes WHERE pending = 1')).count;

module.exports = { syncStore, queueEverything, pendingCount, build, apply };
