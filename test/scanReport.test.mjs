// Reading an Arboleaf report from recognised text. The fixtures are synthetic reports in the real layout, in the
// two reading orders seen from Apple's text recognition (line by line, and column by column), with the usual
// misreads ("Ib", "1b", "281b", "16916"). They hold no real person's values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseArboleafReport, normalise } = require('../src/scanReport.js');
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8').split('\n');
const lines = fixture('arboleaf-report-synthetic.txt');
const columns = fixture('arboleaf-report-synthetic-columns.txt');

test('every value on the report is read, and the report time becomes the scan time', () => {
  const { ok, takenAt, values, checks } = parseArboleafReport(lines);
  assert.equal(ok, true);
  assert.equal(new Date(takenAt).getTime(), new Date(2026, 2, 2, 7, 45).getTime());
  assert.deepEqual(
    [values.weight, values.bodyWater, values.softLeanMass, values.protein, values.boneMass, values.fatMass, values.leanMass],
    [190, 48.1, 143.1, 31.6, 6.9, 40, 150]);
  assert.deepEqual([values.skeletalMuscle, values.bmr, values.subcutaneousFat, values.metabolicAge, values.bmi, values.bodyFat, values.visceralFat],
    [92.4, 1850, 18, 47, 27.3, 21.1, 8]);
  assert.deepEqual(values.segmentMuscle, { leftArm: 7.1, rightArm: 7.9, trunk: 58, leftLeg: 22, rightLeg: 22.3 });
  assert.deepEqual(values.segmentFat, { leftArm: 3.5, rightArm: 3.6, trunk: 24, leftLeg: 6.2, rightLeg: 6.3 });
  assert.deepEqual(checks, ['Check the arm, leg and trunk values: they\'re read from around the body drawings.']);
});

test('text read column by column gives the same values, and what it can\'t place is left blank, never guessed', () => {
  const { values, checks } = parseArboleafReport(columns);
  assert.deepEqual(
    [values.weight, values.fatMass, values.leanMass, values.bodyFat, values.bodyWater, values.boneMass, values.protein, values.bmi],
    [190, 40, 150, 21.1, 48.1, 6.9, 31.6, 27.3]);
  assert.deepEqual([values.skeletalMuscle, values.bmr, values.subcutaneousFat, values.metabolicAge], [92.4, 1850, 18, 47]);
  assert.equal(values.softLeanMass, undefined);
  assert.equal(values.segmentMuscle, undefined, 'segments in a different order are not trusted');
  assert.ok(checks.some((check) => /soft lean mass/.test(check)));
});

test('misread units are repaired, and a misread number can\'t slip through the report\'s own arithmetic', () => {
  assert.equal(normalise('281b 25.21b 4Ib (1b) 169lb 109.216 16916'), '28lb 25.2lb 4lb 169lb 109.2lb 169lb');
  const broken = lines.map((line) => (line === '40' ? '46' : line)); // fat mass misread
  const { values } = parseArboleafReport(broken);
  assert.notEqual(values.fatMass, 46, 'a fat mass that doesn\'t add up is not used');
});

test('something that is not a report is refused politely', () => {
  const result = parseArboleafReport(['Grocery list', 'eggs', 'rice']);
  assert.equal(result.ok, false);
  assert.match(result.checks[0], /doesn't look like an Arboleaf/);
});
