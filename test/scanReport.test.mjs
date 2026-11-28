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
  assert.equal(values.segmentMuscleInfo.rightLeg.normal, 98, 'whole percentages keep their place in the body map');
  assert.equal(values.segmentFatInfo.rightLeg.normal, 165.9);
  assert.deepEqual(checks, ['Check the arm, leg and trunk values: they\'re read from around the body drawings.']);
});

test('report timestamps preserve PM and reject OCR calendar errors', () => {
  const report = (time) => ['Body Composition Analysis', time, ...lines.filter((line) => !line.includes('03/02/2026'))];
  assert.equal(parseArboleafReport(report('03/02/2026 7:45 PM')).takenAt, new Date(2026, 2, 2, 19, 45).toISOString());
  assert.equal(parseArboleafReport(report('02/30/2026 7:45 AM')).takenAt, null);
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

test('screenshots of the app\'s In-depth Report are read by label, misreads included', () => {
  // Synthetic values, in the order and with the misreads text recognition returns for these screens.
  const shots = [
    '12:14', 'In-depth Report', 'Weight Control', 'Normal weight', '180lb', '-12.4b', 'Muscle balance', 'Details',
    'Left Upper', 'Extremity', 'Normal', '• 7.1lb', '• 3.5%', '190.2%', 'Right Upper', 'Extremity', 'Normal', '| 91.5%', '7.3lb', '3.6%',
    'Trunk', 'Low', '• 58.01b', '• 27.6%', '87.6%', 'Left Lower', 'Extremity', 'Normal', '• 22.01b', '• 10.4%', '1 95.4%',
    'Right Lower', 'Extremity', 'Normal', '• 96.6% • 22.311', '• 10.5%',
    'In-depth Report', 'Segmental fat analysis', 'Left Upper', 'Extremity', 'High', '• 3.51b', '• 241.4%', '• 1.6%',
    'Right Upper', 'Extremity', 'High', '• 251.7%', '3.7lb', '• 1.7%', 'Trunk', 'High', '• 24.21b', '• 11.8%', '238.5%',
    'Left Lower', 'Extremity', 'High', '• 6.21b', '• 3.1%', '| 156.3%', 'Right Lower', 'Extremity', 'High', '• 157.7% • 6.4', 'b', '• 3.1%',
    '• Fat mass', '• Body Fat', '• Compared to normal', 'Other Measurements', 'Muscle Mass', '143.11b', 'Muscle Mass Percentage', '73.5%',
    'BMR', '1850kcal', 'Fat-free Body Weight', '150.21b', 'Subcutaneous Fat Percentage', '18.6%', 'Metabolic Age', '47',
  ];
  const { ok, takenAt, values, checks } = parseArboleafReport(shots);
  assert.equal(ok, true);
  assert.equal(takenAt, null, 'these screens carry no date');
  assert.deepEqual(values.segmentMuscle, { leftArm: 7.1, rightArm: 7.3, trunk: 58, leftLeg: 22, rightLeg: 22.3 });
  assert.deepEqual(values.segmentFat, { leftArm: 3.5, rightArm: 3.7, trunk: 24.2, leftLeg: 6.2, rightLeg: 6.4 });
  assert.deepEqual([values.softLeanMass, values.bmr, values.leanMass, values.subcutaneousFat, values.metabolicAge], [143.1, 1850, 150.2, 18.6, 47]);
  assert.equal(values.weight, undefined, 'weight isn\'t on these screens, so it isn\'t guessed');
  assert.deepEqual(values.segmentMuscleInfo.trunk, { status: 'Low', normal: 87.6, share: 27.6 });
  assert.deepEqual(values.segmentMuscleInfo.leftArm, { status: 'Normal', normal: 90.2, share: 3.5 }, 'a bullet read as 1 is dropped from 190.2%');
  assert.deepEqual(values.segmentFatInfo.rightLeg, { status: 'High', normal: 157.7, share: 3.1 });
  assert.ok(checks.some((check) => /scan date/.test(check)));

  // The bullet dot read as a leading 1 ("• 6.2lb" → "16.2lb") doesn't match that part's % of body weight: it's repaired.
  const misread = parseArboleafReport(shots.map((line) => (line === '• 6.21b' ? '16.2lb' : line)));
  assert.equal(misread.values.segmentFat.leftLeg, 6.2);
  assert.ok(misread.checks.some((check) => /% of body weight/.test(check)));
  // A misread that can't be repaired is left blank, not guessed.
  const unknown = parseArboleafReport(shots.map((line) => (line === '• 6.21b' ? '9.9lb' : line)));
  assert.equal(unknown.values.segmentFat.leftLeg, undefined);
});

test('a lean and bone subtotal does not become total weight or body fat', () => {
  const { values } = parseArboleafReport([
    'Body Composition Analysis', 'Values Body Water Protein Bone Mass Body Fat Mass',
    '52.9 52.9 36.9 151.4 8.2 159.6 47.2',
    'Muscle Fat Analysis', 'Skeletal Muscle 159.6lb',
    'Fat Analysis', 'BMI 27.1', 'PBF 22.8', 'Visceral Fat Under 10 Over 10',
  ]);
  assert.equal(values.weight, undefined);
  assert.equal(values.bodyFat, undefined);
  assert.equal(values.protein, undefined);
  assert.equal(values.skeletalMuscle, undefined);
});

test('a better OCR layout recovers labelled values from the Additional Data table', () => {
  const { parseArboleafLayouts } = require('../src/scanReport');
  const aligned = [
    'Body Composition Analysis', 'Additional Data', 'Fat-free Body Weight 155lb 120~160',
    'Skeletal Muscle 98.2lb 70~100', 'Fat Analysis',
  ];
  const result = parseArboleafLayouts(['Body Composition Analysis'], aligned);
  assert.deepEqual([result.values.leanMass, result.values.skeletalMuscle], [155, 98.2]);
  const wrong = parseArboleafLayouts(['Body Composition Analysis'], aligned.map((line) =>
    line.startsWith('Skeletal') ? 'Skeletal Muscle 155lb 70~100' : line));
  assert.equal(wrong.values.skeletalMuscle, undefined);
});
