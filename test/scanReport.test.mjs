// Reading an Arboleaf report from recognised text. The fixture is a synthetic report in the real layout,
// including the usual text-recognition misreads ("Ib", "1b", "281b"); it holds no real person's values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseArboleafReport, normalise } = require('../src/scanReport.js');
const lines = readFileSync(new URL('./fixtures/arboleaf-report-synthetic.txt', import.meta.url), 'utf8').split('\n');

test('every value on the report is read, and the report time becomes the scan time', () => {
  const { ok, takenAt, values, checks } = parseArboleafReport(lines);
  assert.equal(ok, true);
  assert.equal(new Date(takenAt).getTime(), new Date(2026, 2, 2, 7, 45).getTime());
  assert.deepEqual(
    [values.weight, values.bodyWater, values.softLeanMass, values.protein, values.boneMass, values.fatMass, values.leanMass],
    [190, 48.1, 140.2, 31.6, 6.9, 40, 150]);
  assert.deepEqual([values.skeletalMuscle, values.bmr, values.subcutaneousFat, values.metabolicAge, values.bmi, values.bodyFat, values.visceralFat],
    [92.4, 1850, 18, 47, 26.4, 21.1, 8]);
  assert.deepEqual(values.segmentMuscle, { leftArm: 7.1, rightArm: 7.9, trunk: 58, leftLeg: 22, rightLeg: 22.3 });
  assert.deepEqual(values.segmentFat, { leftArm: 3.5, rightArm: 3.6, trunk: 24, leftLeg: 6.2, rightLeg: 6.3 });
  assert.deepEqual(checks, ['Check the arm, leg and trunk values: they\'re read from around the body drawings.']);
});

test('misread units are repaired, and numbers that disagree are flagged instead of trusted', () => {
  assert.equal(normalise('281b 25.21b 4Ib (1b) 169lb'), '28lb 25.2lb 4lb 169lb');
  const broken = lines.map((line) => (line === '40' ? '46' : line)); // fat mass misread
  const { checks } = parseArboleafReport(broken);
  assert.ok(checks.some((check) => /don't add up/.test(check)));
  assert.ok(checks.some((check) => /Body fat %/.test(check)));
});

test('something that is not a report is refused politely', () => {
  const result = parseArboleafReport(['Grocery list', 'eggs', 'rice']);
  assert.equal(result.ok, false);
  assert.match(result.checks[0], /doesn't look like an Arboleaf/);
});
