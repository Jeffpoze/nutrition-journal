const { test } = require('node:test');
const assert = require('node:assert/strict');
const { repulseEnergy } = require('../src/repulse');
const { deriveKeys, open, seal } = require('../src/sync');
const fixture = require('./fixtures/repulse-wire.json');

test('REPULSE workout and tombstone use the shared wire format', () => {
  const keys = deriveKeys(Uint8Array.from(fixture.secret));
  for (const entry of fixture.records) {
    assert.deepEqual(seal(keys, entry.change, Uint8Array.from(entry.nonce)), entry.item);
    assert.deepEqual(open(keys, entry.item), entry.change);
  }
});
test('counts visible REPULSE activity once and excludes unrelated calories', () => {
  const workout = { id: 'repulse-test', day: '2026-11-20', source: 'REPULSE', activeCalories: 112, finishedAt: '2026-11-20T15:30:00Z' };
  assert.deepEqual(repulseEnergy([workout, workout, { ...workout, id: 'apple', source: 'Apple' }], workout.day, 500), { burned: 112, net: 388 });
  assert.equal(repulseEnergy([{ ...workout, hidden: true }], workout.day, 500), null);
});
