const test = require('node:test');
const assert = require('node:assert/strict');
const t = require('../src/training');

const routine = t.defaultRoutine;

test('the routine is scheduled Monday, Wednesday and Friday at 6 PM', () => {
  assert.equal(t.isScheduled(routine, '2026-11-16'), true); // Monday
  assert.equal(t.isScheduled(routine, '2026-11-19'), false); // Thursday
  assert.equal(t.nextScheduled(routine, '2026-11-19'), '2026-11-20');
  assert.equal(t.nextScheduled(routine, '2026-11-21'), '2026-11-23');
  assert.equal(t.scheduleText(routine), 'Mon · Wed · Fri at 6:00 PM');
  assert.equal(routine.exercises.length, 5);
});

test('a session tracks completion and optional sets without changing the routine', () => {
  let session = t.startSession(routine, { id: 's1', day: '2026-11-16', startedAt: '2026-11-16T18:00:00Z' });
  assert.deepEqual(t.progress(session), { done: 0, total: 5 });
  session = t.toggleDone(session, 'wall-push-ups');
  session = t.addSet(session, 'chest-press', { reps: '12', resistance: '50' });
  session = t.addSet(session, 'chest-press', { reps: 10, resistance: '' });
  assert.deepEqual(t.progress(session), { done: 2, total: 5 });
  assert.deepEqual(session.exercises[0].sets, [{ reps: 12, resistance: 50 }, { reps: 10, resistance: null }]);
  assert.equal(routine.exercises[0].sets, undefined);
  session = t.removeSet(session, 'chest-press', 0);
  assert.equal(session.exercises[0].sets.length, 1);
  assert.throws(() => t.addSet(session, 'chest-press', { reps: '1.5' }), /whole number/);
  assert.throws(() => t.addSet(session, 'chest-press', { reps: '10', resistance: '-5' }), /pounds/);
});

test('last performance comes from the latest finished session', () => {
  const older = t.addSet(t.startSession(routine, { id: 'a', day: '2026-11-11', startedAt: 'x' }), 'seated-row', { reps: 10, resistance: 40 });
  const newer = t.addSet(t.startSession(routine, { id: 'b', day: '2026-11-13', startedAt: 'x' }), 'seated-row', { reps: 12, resistance: 40 });
  const unfinished = t.startSession(routine, { id: 'c', day: '2026-11-16', startedAt: 'x' });
  const sessions = [unfinished, { ...newer, finishedAt: 'y' }, { ...older, finishedAt: 'y' }];
  assert.deepEqual(t.lastPerformance(sessions, 'seated-row', 'c'), { day: '2026-11-13', sets: [{ reps: 12, resistance: 40 }] });
  assert.equal(t.lastPerformance(sessions, 'leg-extension', 'c'), null);
  assert.equal(t.setsText([{ reps: 12, resistance: 40 }, { reps: 8, resistance: null }]), '12 × 40 lb, 8 reps');
});

test('the weekly count uses finished sessions in the Monday-first week', () => {
  const done = (id, day) => ({ ...t.startSession(routine, { id, day, startedAt: 'x' }), finishedAt: 'y' });
  const sessions = [done('a', '2026-11-16'), done('b', '2026-11-18'), done('dup', '2026-11-18'), done('old', '2026-11-13'),
    t.startSession(routine, { id: 'open', day: '2026-11-20', startedAt: 'x' })];
  assert.deepEqual(t.weekCount(sessions, routine, '2026-11-19'), { done: 2, planned: 3 });
});
