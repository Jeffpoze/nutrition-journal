const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBackup, readBackup, restorePlan, restoreExtras } = require('../src/backup');
const { supplementEntry } = require('../src/supplements');

const entry = (id, extra = {}) => ({ id, day: '2026-11-19', meal: 'Lunch', name: 'Soup ' + id, amount: '1 bowl',
  time: '', source: 'manual', kcal: 200, protein: 10, carbs: null, fat: 5, fiber: 2, ...extra });
const meta = { appVersion: '0.2.0', schemaVersion: 1, exportedAt: '2026-11-19T12:00:00.000Z' };

test('a backup round-trips entries and removal markers', () => {
  const entries = [entry('a'), entry('b', { hidden: true })];
  const backup = readBackup(buildBackup(entries, meta));
  assert.equal(backup.entries.length, 2);
  assert.equal(backup.entries[1].hidden, true);
  const plan = restorePlan(backup, []);
  assert.equal(plan.add.length, 2);
  assert.equal(plan.add.filter((item) => !item.hidden).length, 1);
});

test('restoring the same backup twice adds nothing', () => {
  const entries = [entry('a'), entry('b')];
  const plan = restorePlan(readBackup(buildBackup(entries, meta)), entries);
  assert.equal(plan.add.length, 0);
  assert.equal(plan.unchanged, 2);
});

test('a supplement and a Cronometer daily total can be restored on the same day', () => {
  const total = entry('summary', { source: 'summary' });
  const supplement = supplementEntry({ name: 'Vitamin D3', strength: '1000', unit: 'IU', servings: '1', barcode: '012345678905' },
    { id: 'd3', day: total.day });
  const read = readBackup(buildBackup([supplement, total], meta));
  const plan = restorePlan(read, []);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.add[0], { ...supplement, hidden: false });
  assert.equal(plan.add[1].id, total.id);
});

test('restore keeps local versions, applies removals and never deletes local entries', () => {
  const local = [entry('a', { kcal: 250 }), entry('b'), entry('local-only')];
  const backup = readBackup(buildBackup([entry('a'), entry('b', { hidden: true }), entry('c')], meta));
  const plan = restorePlan(backup, local);
  assert.deepEqual(plan.add.map((item) => item.id), ['c']);
  assert.deepEqual(plan.hide.map((item) => item.id), ['b']);
  assert.equal(plan.unchanged, 1);
});

test('restore does not combine a daily total with foods on the same date', () => {
  const total = entry('cronometer:total:1', { source: 'summary', meal: 'Daily total', name: 'Cronometer daily total' });
  const backup = readBackup(buildBackup([total, entry('x', { day: '2026-11-20' })], meta));
  const plan = restorePlan(backup, [entry('a')]);
  assert.deepEqual(plan.conflicts.map((item) => item.id), [total.id]);
  assert.deepEqual(plan.add.map((item) => item.id), ['x']);
});

test('invalid backups are rejected before anything is restored', () => {
  assert.throws(() => readBackup('not json'), /backup file/);
  assert.throws(() => readBackup('{"entries":[]}'), /backup file/);
  const bad = buildBackup([entry('a'), entry('b', { day: '2026-02-30' }), entry('c', { kcal: -1 })], meta);
  assert.throws(() => readBackup(bad), /2 unreadable entries/);
  const future = JSON.stringify({ app: 'nutrition-journal', format: 99, entries: [] });
  assert.throws(() => readBackup(future), /newer version/);
});

test('v0.2.0 backups still restore, and favorites and goals merge without overwriting', () => {
  const v020 = JSON.stringify({ app: 'nutrition-journal', format: 1, entries: [entry('a')] });
  const old = readBackup(v020);
  assert.deepEqual([old.favorites, old.settings], [[], {}]);
  const backup = readBackup(buildBackup([], { ...meta,
    favorites: [{ key: 'k1', name: 'Oats' }, { key: 'k2', name: 'Soup' }],
    settings: { goals: { kcal: 2000 }, units: 'lb' } }));
  const extras = restoreExtras(backup, { favorites: [{ key: 'k1', name: 'Oats' }], settings: { goals: { kcal: 1800 } } });
  assert.deepEqual(extras.favorites.map((food) => food.key), ['k2']);
  assert.deepEqual(extras.settings, { units: 'lb' });
  assert.throws(() => readBackup(JSON.stringify({ app: 'nutrition-journal', format: 2, entries: [], favorites: [{}] })), /favorites/);
});

test('backups carry workouts, doses and Health samples, but not Health sync state', () => {
  const backup = readBackup(buildBackup([], { ...meta,
    settings: { goals: { kcal: 2000 }, healthAnchors: { weight: 'x' }, healthConnected: true },
    workouts: [{ id: 'w1', day: '2026-11-16' }, { id: 'w2', day: '2026-11-18' }],
    doses: [{ id: 'd1', day: '2026-11-17' }],
    health: [{ id: 'HK-1', day: '2026-11-18', type: 'weight' }], meals: [{ id: 'm1', day: '2026-11-19', name: 'Lunch', items: [] }] }));
  assert.deepEqual(Object.keys(backup.settings), ['goals']);
  const extras = restoreExtras(backup, { favorites: [], settings: {}, workouts: [{ id: 'w1' }], doses: [] });
  assert.deepEqual(extras.workouts.map((item) => item.id), ['w2']);
  assert.deepEqual(extras.doses.map((item) => item.id), ['d1']);
  assert.equal(extras.health.length, 1);
  assert.deepEqual(extras.meals.map((item) => item.id), ['m1']);
  assert.throws(() => readBackup(JSON.stringify({ app: 'nutrition-journal', format: 3, entries: [], health: [{}] })), /health/);
});
