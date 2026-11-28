// Body scans and backups of every record list. Synthetic values only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const scans = require('../src/scans.js');
const backup = require('../src/backup.js');

const at = (day) => new Date(day + 'T12:00:00').toISOString();

test('old uncorroborated muscle readings need review and lean mass cannot pass as skeletal muscle', () => {
  const legacy = { source: 'Arboleaf report', skeletalMuscle: 168, reviewedReport: true };
  assert.equal(scans.suspectMuscle(legacy), true);
  assert.equal(scans.suspectMuscle({ ...legacy, leanMass: 168, muscleReviewed: true }), true);
  assert.equal(scans.suspectMuscle({ ...legacy, skeletalMuscle: 108.4, leanMass: 168 }), false);
  assert.throws(() => scans.cleanScan({ weight: '217', fatMass: '49', skeletalMuscle: '168' },
    { id: 's', takenAt: at('2026-11-27') }), /below total lean mass/);
});

test('a scan keeps the report values, blanks stay unknown, and impossible numbers are refused', () => {
  const scan = scans.cleanScan({ weight: '180,5', skeletalMuscle: '80.2', visceralFat: '9', bodyWater: '', 'muscle.trunk': '50', 'fat.leftLeg': '6.1' },
    { id: 's1', takenAt: at('2026-11-19') });
  assert.equal(scan.day, '2026-11-19');
  assert.deepEqual([scan.weight, scan.skeletalMuscle, scan.visceralFat, scan.bodyWater], [180.5, 80.2, 9, undefined]);
  assert.deepEqual(scan.segmentMuscle, { trunk: 50 });
  assert.deepEqual(scan.segmentFat, { leftLeg: 6.1 });
  assert.throws(() => scans.cleanScan({ bmr: '90000' }, { id: 's', takenAt: at('2026-11-19') }), /BMR looks off/);
  assert.throws(() => scans.cleanScan({}, { id: 's', takenAt: at('2026-11-19') }), /at least one value/);
});

test('scan trends are oldest first, with the change between the first and last scan', () => {
  const list = [
    { id: 'b', day: '2026-11-19', takenAt: at('2026-11-19'), skeletalMuscle: 81, source: 'x' },
    { id: 'a', day: '2026-10-19', takenAt: at('2026-10-19'), skeletalMuscle: 79.5, source: 'x' },
    { id: 'c', day: '2026-11-01', takenAt: at('2026-11-01'), source: 'x' },
  ];
  assert.deepEqual(scans.scanSeries(list, 'skeletalMuscle').map((point) => point.value), [79.5, 81]);
  assert.equal(scans.scanChange(list, 'skeletalMuscle'), 1.5);
  assert.equal(scans.scanChange(list, 'bmr'), null);
});

test('backups carry drinks, notes and scans, and a restore adds only what is missing', () => {
  const drinks = [{ id: 'd1', day: '2026-11-19', ml: 250 }];
  const notes = [{ id: 'note-2026-11-19', day: '2026-11-19', text: 'Felt good' }];
  const scanList = [{ id: 's1', day: '2026-11-19', takenAt: at('2026-11-19'), weight: 180 }];
  const read = backup.readBackup(backup.buildBackup([], { appVersion: 'test', schemaVersion: 8, drinks, notes, scans: scanList }));
  assert.deepEqual([read.drinks, read.notes, read.scans], [drinks, notes, scanList]);
  const extras = backup.restoreExtras(read, { favorites: [], settings: {}, drinks, notes: [], scans: [] });
  assert.deepEqual([extras.drinks.length, extras.notes.length, extras.scans.length], [0, 1, 1]);
});

test('a scan keeps the report\'s rating for each part it has a value for, and nothing it didn\'t print', () => {
  const scan = scans.cleanScan({ 'muscle.trunk': '65.8', 'fat.trunk': '28.4' }, { id: 's', takenAt: '2026-11-20T12:00:00.000Z', details: {
    segmentMuscleInfo: { trunk: { status: 'Low', normal: 88.6, share: 29.6 }, leftArm: { status: 'Normal' } },
    segmentFatInfo: { trunk: { status: 'Sky high', normal: 258.5 } },
  } });
  assert.deepEqual(scan.segmentMuscleInfo, { trunk: { status: 'Low', normal: 88.6, share: 29.6 } });
  assert.deepEqual(scan.segmentFatInfo, { trunk: { normal: 258.5 } });
});

test('a repeated report with a different local ID is not restored twice', () => {
  const scan = { id: 'scan-a', source: 'Arboleaf report', day: '2026-01-02',
    takenAt: '2026-01-02T12:34:00.000Z', weight: 185, skeletalMuscle: 95 };
  const copy = { ...scan, id: 'scan-b' };
  const secondReading = { ...copy, id: 'scan-c', weight: 185.2 };
  const savedBackup = { favorites: [], settings: {}, workouts: [], doses: [], health: [], scans: [copy, secondReading] };
  assert.deepEqual(backup.restoreExtras(savedBackup, { favorites: [], settings: {}, scans: [scan] }).scans, [secondReading]);
});

test('a body scan cannot save total lean mass as skeletal muscle', () => {
  assert.throws(() => scans.cleanScan({ skeletalMuscle: '160', leanMass: '160' },
    { id: 's2', takenAt: at('2026-11-19') }), /Check skeletal muscle/);
});
