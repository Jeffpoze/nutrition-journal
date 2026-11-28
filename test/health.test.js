const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('../src/healthData');

const type = (key) => h.healthTypes.find((item) => item.key === key);
const sample = (uuid, start, quantity, source = 'Example Scale', end = start) => ({
  uuid, startDate: new Date(start), endDate: new Date(end), quantity, value: quantity,
  sourceRevision: { source: { name: source, bundleIdentifier: 'com.example.' + source.toLowerCase().replace(/\W/g, '') } },
});
// Synthetic values only.
const weight = (uuid, start, value) => h.toRecord(type('weight'), sample(uuid, start, value));

test('records keep the HealthKit id, source, unit and local day', () => {
  const record = weight('A', '2026-11-18T13:05:00Z', 180.4);
  assert.equal(record.id, 'A');
  assert.equal(record.unit, 'lb');
  assert.equal(record.source, 'Example Scale');
  assert.equal(record.day, h.localDay('2026-11-18T13:05:00Z'));
  assert.equal(h.toRecord(type('bodyFat'), sample('B', '2026-11-18T13:05:00Z', 0.234)).value, 23.4);
});

test('the daily weight is the earliest reading, and the trend averages the last 7 days that have one', () => {
  const series = h.weightSeries([
    weight('1', '2026-11-10T12:00:00', 182),
    weight('2', '2026-11-12T12:00:00', 181),
    weight('3', '2026-11-12T20:00:00', 183), // evening reading on the same day is kept but not used
    weight('4', '2026-11-18T12:00:00', 179),
  ]);
  assert.deepEqual(series.map((item) => [item.day, item.value, item.readings]),
    [['2026-11-10', 182, 1], ['2026-11-12', 181, 2], ['2026-11-18', 179, 1]]);
  assert.equal(series[1].trend, 181.5);
  assert.equal(series[2].trend, 180, 'Nov 10 is outside the 7-day window for Nov 18');
  assert.deepEqual(h.weightGoal(series, { weight: 170, date: '2026-12-31' }), { current: 180, remaining: 10, target: 170, by: '2026-12-31' });
  assert.equal(h.weightGoal(series, {}), null);
});

test('steps from two sources are not double counted; water from two sources adds up', () => {
  const steps = (uuid, value, source) => h.toRecord(type('steps'), sample(uuid, '2026-11-18T15:00:00', value, source));
  const records = [steps('a', 3000, 'iPhone'), steps('b', 2000, 'iPhone'), steps('c', 4800, 'Oura')];
  assert.deepEqual(h.dailyTotals(records, 'steps', { dedupeSources: true }).get('2026-11-18'),
    { value: 5000, sources: ['iPhone', 'Oura'] });
  const water = (uuid, value, source) => h.toRecord(type('water'), sample(uuid, '2026-11-18T15:00:00', value, source));
  assert.equal(h.dailyTotals([water('w1', 500, 'LARQ'), water('w2', 250, 'Health')], 'water').get('2026-11-18').value, 750);
});

test('sleep counts asleep stages from the most complete source, on the morning it ends', () => {
  const stage = (uuid, start, end, value, source = 'Oura') =>
    h.toRecord(type('sleep'), { ...sample(uuid, start, value, source, end), value });
  const nights = h.sleepByNight([
    stage('s0', '2026-11-17T23:00:00', '2026-11-17T23:20:00', 0), // in bed
    stage('s1', '2026-11-17T23:20:00', '2026-11-18T03:20:00', 3), // core 240 min
    stage('s2', '2026-11-18T03:20:00', '2026-11-18T03:40:00', 2), // awake
    stage('s3', '2026-11-18T03:40:00', '2026-11-18T06:40:00', 5), // REM 180 min
    stage('i1', '2026-11-17T23:30:00', '2026-11-18T05:30:00', 1, 'iPhone'), // 360 min
  ]);
  assert.deepEqual(nights.get('2026-11-18'), { minutes: 420, source: 'Oura' });
});

test('a scale reading wins over an earlier weight typed into another app', () => {
  const scale = (uuid, start, value) => h.toRecord(type('weight'), sample(uuid, start, value, 'Example Scale'));
  const typed = h.toRecord(type('weight'), sample('t', '2026-11-12T06:00:00', 175, 'Diet App'));
  const records = [scale('1', '2026-11-10T07:00:00', 182), scale('2', '2026-11-11T07:00:00', 181),
    scale('3', '2026-11-12T09:00:00', 180), scale('4', '2026-11-13T07:00:00', 180), scale('5', '2026-11-14T07:00:00', 179),
    scale('6', '2026-11-15T07:00:00', 179), typed];
  assert.deepEqual([...h.scaleSources(records)], ['Example Scale']);
  const day = h.weightSeries(records).find((item) => item.day === '2026-11-12');
  assert.equal(day.value, 180);
  assert.equal(day.readings, 2);
});

test('a small-hours weigh-in counts only when the day has no reading from 4 AM on', () => {
  const at = (hour, minute) => new Date(2026, 10, 19, hour, minute).toISOString();
  const late = weight('late', at(1, 51), 180.4);
  const morning = weight('morning', at(10, 6), 180.2);
  assert.equal(h.weightSeries([late, morning])[0].value, 180.2);
  assert.equal(h.weightSeries([morning, late])[0].value, 180.2, 'order does not matter');
  assert.equal(h.weightSeries([late])[0].value, 180.4, 'the only reading still counts');
  const evening = weight('evening', at(21, 0), 181);
  assert.equal(h.weightSeries([evening, morning, late])[0].value, 180.2, 'the first one from 4 AM on, not the latest');
});

test('only reviewed Arboleaf reports link to the matching same-minute weight', () => {
  const health = h.toRecord(type('weight'), sample('a', '2026-10-01T10:52:32Z', 183.1, 'arboleaf'));
  const report = { id: 'scan', day: health.day, takenAt: '2026-10-01T10:52:00.000Z', weight: 183.1,
    reviewedReport: true, bodyFat: 21.2 };
  const records = h.weightHistoryRecords([health], [report, { ...report, id: 'unchecked', reviewedReport: false }]);
  const readings = h.weighIns(records);
  assert.equal(readings.length, 1);
  assert.equal(readings[0].report.id, 'scan');
  assert.equal(readings[0].bodyFat, 21.2);
  assert.equal(h.weightHistoryRecords([], [report])[0].source, 'Arboleaf report');
});
