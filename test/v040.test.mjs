// v0.4.0 logic: dose schedule, body composition, weigh-in list, macro estimates, eating window, routines, walks,
// the week summary, and the new drinks and notes tables. Values are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(import.meta.url);
const { doseStatus } = require('../src/doses.js');
const { weighIns, withFatMass, metricSeries } = require('../src/healthData.js');
const foods = require('../src/foods.js');
const training = require('../src/training.js');
const { weekSummary } = require('../src/summary.js');
const storage = require('../src/storage.js');
const { build, apply } = require('../src/syncStore.js');

const at = (iso) => new Date(iso);

test('a weekly dose is due from its time until logged, and an early dose counts', () => {
  const schedule = { medication: 'Example', dose: '1 mg', weekday: 4, time: '18:00' }; // Thursdays
  const thursdayEvening = at('2026-11-19T19:00:00');
  assert.equal(doseStatus(schedule, [], thursdayEvening).needsLog, true);
  const taken = [{ medication: 'example', takenAt: '2026-11-19T18:05:00' }];
  assert.equal(doseStatus(schedule, taken, thursdayEvening).needsLog, false);
  assert.equal(doseStatus(schedule, taken, thursdayEvening).logged, true);
  // Wednesday: not due yet; a dose taken Wednesday counts for Thursday.
  const wednesday = at('2026-11-18T12:00:00');
  assert.equal(doseStatus(schedule, [], wednesday).needsLog, false);
  assert.equal(doseStatus(schedule, [{ medication: 'Example', takenAt: '2026-11-18T09:00:00' }], wednesday).upcomingDone, true);
  // Four days late, it stops asking.
  assert.equal(doseStatus(schedule, [], at('2026-11-23T19:00:00')).needsLog, false);
  assert.equal(doseStatus(null, []), null);
});

const reading = (type, start, value, extra = {}) => ({ id: type + start, type, start, end: start, value, day: start.slice(0, 10),
  source: 'Example Scale', unit: type === 'bodyFat' ? '%' : 'lb', ...extra });

test('weigh-ins list every reading with body fat, fat mass and lean mass from the same weigh-in', () => {
  const records = [
    reading('weight', '2026-11-18T12:00:00.000Z', 200), reading('bodyFat', '2026-11-18T12:00:30.000Z', 30),
    reading('leanMass', '2026-11-18T12:00:30.000Z', 140), reading('weight', '2026-11-18T23:00:00.000Z', 201.5),
    reading('weight', '2026-11-19T12:00:00.000Z', 199),
  ];
  const list = weighIns(records, { from: '2026-11-18', to: '2026-11-18' });
  assert.equal(list.length, 2, 'morning and evening, range respected');
  assert.equal(list[1].fatMass, 60);
  assert.equal(list[1].leanMass, 140);
  assert.equal(list[0].bodyFat, null);
  const fatMass = withFatMass(records).filter((record) => record.type === 'fatMass');
  assert.deepEqual(fatMass.map((record) => record.value), [60]);
  assert.equal(metricSeries(records, 'bodyFat')[0].value, 30);
});

test('missing macros are estimated from a similar food scaled to the logged calories, blanks only', () => {
  const entry = { id: 'e', day: '2026-11-18', name: 'Beef Patties, Uncooked, Lean Ground', kcal: 250, protein: null, carbs: null, fat: null, fiber: 0, source: 'manual' };
  const estimate = foods.estimateMacros(entry, { name: 'Beef patty', per100g: { kcal: 250, protein: 20, carbs: 0, fat: 18, fiber: 0 } });
  assert.deepEqual([estimate.protein, estimate.carbs, estimate.fat, estimate.fiber, estimate.kcal], [20, 0, 18, 0, 250]);
  assert.deepEqual(estimate.estimated.keys, ['protein', 'carbs', 'fat']);
  assert.equal(foods.estimateMacros({ ...entry, kcal: null }, { per100g: { kcal: 100 } }), null);
  const groups = foods.missingMacros([entry, { ...entry, id: 'f' }, { ...entry, id: 'g', protein: 1, carbs: 1, fat: 1 }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].entries.length, 2);
  assert.ok(foods.relaxedQueries(entry.name).includes('Beef Patties'));
});

test('the eating window uses entries with a clock time', () => {
  assert.deepEqual(foods.eatingWindow([{ time: '8:05' }, { time: '19:35' }, { time: '' }]), { first: '08:05', last: '19:35', hours: 11.5, count: 2 });
  assert.equal(foods.eatingWindow([{ time: '' }]), null);
});

test('routines are checked and new exercises get ids; walks validate their numbers', () => {
  const edited = training.cleanRoutine({ ...training.defaultRoutine, exercises: [...training.defaultRoutine.exercises, { id: '', name: ' Curl ', reps: '10' }] },
    (name) => 'new-' + name);
  assert.equal(edited.exercises.at(-1).id, 'new-Curl');
  assert.throws(() => training.cleanRoutine({ ...training.defaultRoutine, days: [] }, String), /at least one day/);
  const walk = training.makeWalk({ id: 'w', day: '2026-11-18', minutes: '32', distance: '2,4', startedAt: '2026-11-18T17:00:00.000Z' });
  assert.equal(training.walkText(walk), '32 min · 2.4 km');
  assert.throws(() => training.makeWalk({ id: 'w', day: '2026-11-18', minutes: '' }), /minutes/);
});

test('exercise history lists finished sessions newest first with the heaviest set', () => {
  const session = (id, day, sets) => ({ id, day, finishedAt: day, exercises: [{ id: 'row', done: true, sets }] });
  const history = training.exerciseHistory([
    session('a', '2026-11-16', [{ reps: 12, resistance: 30 }]),
    session('b', '2026-11-18', [{ reps: 10, resistance: 40 }, { reps: 12, resistance: 35 }]),
    { id: 'walk', day: '2026-11-17', kind: 'walk', finishedAt: 'x', exercises: [] },
  ], 'row');
  assert.deepEqual(history.map((item) => item.day), ['2026-11-18', '2026-11-16']);
  assert.deepEqual(history[0].best, { reps: 10, resistance: 40 });
});

test('the week summary averages logged days and counts workouts, walks and doses', () => {
  const days = foods.weekOf('2026-11-18');
  const entries = [
    { day: '2026-11-16', kcal: 1400, protein: 120, carbs: 1, fat: 1, fiber: 1, name: 'a' },
    { day: '2026-11-17', kcal: 1600, protein: 140, carbs: 1, fat: 1, fiber: 1, name: 'b' },
  ];
  const summary = weekSummary({ days, entries, records: [reading('weight', '2026-11-16T12:00:00.000Z', 202), reading('weight', '2026-11-18T12:00:00.000Z', 200)],
    workouts: [{ day: '2026-11-16', finishedAt: 'x' }, { day: '2026-11-17', finishedAt: 'x', kind: 'walk', minutes: 30 }],
    routine: training.defaultRoutine, doses: [{ day: '2026-11-19' }] });
  assert.equal(summary.kcal, 1500);
  assert.equal(summary.protein, 130);
  assert.equal(summary.workouts.done, 1);
  assert.equal(summary.workouts.planned, 3);
  assert.deepEqual(summary.walks, { count: 1, minutes: 30 });
  assert.equal(summary.doses, 1);
  assert.equal(summary.weight.change, -1);
});

function phone() {
  const sqlite = new DatabaseSync(':memory:');
  const db = {
    execAsync: async (sql) => sqlite.exec(sql),
    getFirstAsync: async (sql, ...args) => sqlite.prepare(sql).get(...args),
    getAllAsync: async (sql, ...args) => sqlite.prepare(sql).all(...args),
    runAsync: async (sql, ...args) => sqlite.prepare(sql).run(...args),
    withExclusiveTransactionAsync: async (task) => { sqlite.exec('BEGIN'); try { await task(db); sqlite.exec('COMMIT'); } catch (e) { sqlite.exec('ROLLBACK'); throw e; } },
  };
  return db;
}

test('drinks and notes are stored, synced and removable like other records', async () => {
  const one = phone();
  const two = phone();
  await storage.initialize(one);
  await storage.initialize(two);
  assert.equal(storage.schemaVersion, 7);
  await storage.putRecord(one, 'drinks', { id: 'd1', day: '2026-11-19', ml: 250, at: '2026-11-19T15:00:00.000Z' });
  await storage.putRecord(one, 'notes', { id: 'note-2026-11-19', day: '2026-11-19', text: 'Felt good' });
  for (const [kind, id] of [['drink', 'd1'], ['note', 'note-2026-11-19']]) {
    const stamp = await one.getFirstAsync('SELECT updated FROM sync_changes WHERE kind = ? AND id = ?', kind, id);
    assert.ok(stamp, kind + ' is queued for sync');
    assert.equal(await apply(two, await build(one, { kind, id, updated: stamp.updated })), true);
  }
  assert.equal((await storage.readRecords(two, 'drinks'))[0].ml, 250);
  assert.equal((await storage.readRecords(two, 'notes'))[0].text, 'Felt good');
  await storage.hideRecord(one, 'drinks', 'd1');
  assert.equal((await storage.readRecords(one, 'drinks')).length, 0);
  assert.ok(storage.syncedSettings.has('doseSchedule'));
});
