// Body scans: the full body composition report from a smart scale's app (such as an Arboleaf report), entered by
// hand or restored from a file. Apple Health only carries weight, body fat and lean mass; a scan keeps the rest.
// Values are what the report says; nothing here estimates or recomputes them.

// Every field a scan can hold, in report order. `range` is a sanity check on entry, not a health judgement.
const scanFields = [
  { key: 'weight', label: 'Weight', unit: 'lb', range: [40, 700], group: 'Body' },
  { key: 'bodyFat', label: 'Body fat', unit: '%', range: [2, 75], group: 'Body' },
  { key: 'fatMass', label: 'Fat mass', unit: 'lb', range: [1, 400], group: 'Body' },
  { key: 'leanMass', label: 'Lean body mass', unit: 'lb', range: [20, 400], group: 'Body' },
  { key: 'skeletalMuscle', label: 'Skeletal muscle', unit: 'lb', range: [10, 250], group: 'Muscle and water' },
  { key: 'softLeanMass', label: 'Soft lean mass', unit: 'lb', range: [10, 400], group: 'Muscle and water' },
  { key: 'protein', label: 'Protein', unit: 'lb', range: [5, 150], group: 'Muscle and water' },
  { key: 'bodyWater', label: 'Body water', unit: 'L', range: [10, 120], group: 'Muscle and water' },
  { key: 'boneMass', label: 'Bone mass', unit: 'lb', range: [1, 30], group: 'Muscle and water' },
  { key: 'visceralFat', label: 'Visceral fat', unit: '', range: [1, 60], group: 'Fat and metabolism' },
  { key: 'subcutaneousFat', label: 'Subcutaneous fat', unit: '%', range: [1, 70], group: 'Fat and metabolism' },
  { key: 'bmr', label: 'BMR', unit: 'kcal', range: [500, 5000], group: 'Fat and metabolism' },
  { key: 'metabolicAge', label: 'Metabolic age', unit: 'yr', range: [10, 120], group: 'Fat and metabolism' },
  { key: 'bmi', label: 'BMI', unit: '', range: [10, 80], group: 'Fat and metabolism' },
];

const segments = [
  { key: 'leftArm', label: 'Left arm' }, { key: 'rightArm', label: 'Right arm' }, { key: 'trunk', label: 'Trunk' },
  { key: 'leftLeg', label: 'Left leg' }, { key: 'rightLeg', label: 'Right leg' },
];

const number = (value) => {
  const text = String(value ?? '').trim().replace(',', '.');
  if (text === '') return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : NaN;
};

// Turns the entry form into a scan, or throws a readable error. Blank fields stay unknown.
function cleanScan(form, { id, takenAt, source = 'Entered by hand', details = {} }) {
  const scan = { id, day: localDay(takenAt), takenAt, source };
  for (const field of scanFields) {
    const value = number(form[field.key]);
    if (value === null) continue;
    if (Number.isNaN(value) || value < field.range[0] || value > field.range[1]) {
      throw new Error(`${field.label} looks off. Check the number on your report.`);
    }
    scan[field.key] = value;
  }
  if (muscleExceedsLean(scan)) {
    throw new Error('Check skeletal muscle against the report. It must be below total lean mass.');
  }
  for (const kind of ['muscle', 'fat']) {
    const values = {};
    for (const segment of segments) {
      const value = number(form[`${kind}.${segment.key}`]);
      if (value === null) continue;
      if (Number.isNaN(value) || value < 0 || value > 200) throw new Error(`${segment.label} ${kind} looks off.`);
      values[segment.key] = value;
    }
    if (Object.keys(values).length) scan[kind === 'muscle' ? 'segmentMuscle' : 'segmentFat'] = values;
  }
  if (Object.keys(scan).length <= 4) throw new Error('Enter at least one value from the report.');
  // The report's rating for each part (Normal/High/Low, % compared to normal, % of body), kept for parts that
  // have a value. Only what the report printed; nothing is worked out here.
  for (const [field, infoField] of [['segmentMuscle', 'segmentMuscleInfo'], ['segmentFat', 'segmentFatInfo']]) {
    const info = {};
    for (const [key, item] of Object.entries(details[infoField] ?? {})) {
      if (scan[field]?.[key] == null) continue;
      const kept = {};
      if (['Normal', 'High', 'Low'].includes(item.status)) kept.status = item.status;
      if (Number.isFinite(item.normal) && item.normal > 0 && item.normal < 1000) kept.normal = item.normal;
      if (Number.isFinite(item.share) && item.share > 0 && item.share < 100) kept.share = item.share;
      if (Object.keys(kept).length) info[key] = kept;
    }
    if (Object.keys(info).length) scan[infoField] = info;
  }
  return scan;
}

function localDay(iso) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

// One point per scan for a field, oldest first, shaped for the trend chart (the trend is the reading itself:
// scans are occasional, so there is nothing to average).
function scanSeries(scans, key) {
  return scans.filter((scan) => scan[key] != null)
    .sort((a, b) => (a.takenAt < b.takenAt ? -1 : 1))
    .map((scan) => ({ day: scan.day, value: scan[key], trend: scan[key], source: scan.source, start: scan.takenAt }));
}

// Change in a field between the first and last scan that have it.
function scanChange(scans, key) {
  const series = scanSeries(scans, key);
  if (series.length < 2) return null;
  return Math.round((series[series.length - 1].value - series[0].value) * 10) / 10;
}

// Restored copies can have a different local ID when the same report was imported on two phones.
function sameScan(a, b) {
  if (a.id === b.id) return true;
  if (!a.takenAt || a.takenAt !== b.takenAt || a.source !== 'Arboleaf report' || b.source !== a.source) return false;
  return scanFields.every(({ key }) => a[key] === b[key]) && segments.every(({ key }) =>
    a.segmentMuscle?.[key] === b.segmentMuscle?.[key] && a.segmentFat?.[key] === b.segmentFat?.[key]);
}

function leanMeasurements(scan) {
  return [scan.leanMass, scan.softLeanMass, scan.weight != null && scan.fatMass != null ? scan.weight - scan.fatMass : null]
    .filter((value) => Number.isFinite(value) && value > 0);
}

function muscleExceedsLean(scan) {
  return scan.skeletalMuscle != null && leanMeasurements(scan).some((value) => scan.skeletalMuscle >= value);
}

function suspectMuscle(scan) {
  if (scan.skeletalMuscle == null) return false;
  return muscleExceedsLean(scan)
    || (scan.source === 'Arboleaf report' && !scan.muscleReviewed && !leanMeasurements(scan).length);
}

module.exports = { scanFields, segments, cleanScan, scanSeries, scanChange, sameScan, suspectMuscle };
