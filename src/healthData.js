// Pure Apple Health logic: what we read, how samples become records, and the daily summaries.
// No HealthKit calls here so this can be tested in Node.

// `since` limits the first backfill for high-volume types; later syncs are incremental (anchored).
const healthTypes = [
  { key: 'weight', label: 'Weight', identifier: 'HKQuantityTypeIdentifierBodyMass', unit: 'lb', kind: 'quantity' },
  { key: 'bodyFat', label: 'Body fat', identifier: 'HKQuantityTypeIdentifierBodyFatPercentage', unit: '%', kind: 'quantity' },
  { key: 'leanMass', label: 'Lean body mass', identifier: 'HKQuantityTypeIdentifierLeanBodyMass', unit: 'lb', kind: 'quantity' },
  { key: 'water', label: 'Water', identifier: 'HKQuantityTypeIdentifierDietaryWater', unit: 'mL', kind: 'quantity' },
  { key: 'steps', label: 'Steps', identifier: 'HKQuantityTypeIdentifierStepCount', unit: 'count', kind: 'quantity', sinceDays: 120 },
  { key: 'restingHeartRate', label: 'Resting heart rate', identifier: 'HKQuantityTypeIdentifierRestingHeartRate', unit: 'count/min', kind: 'quantity', sinceDays: 365 },
  { key: 'hrv', label: 'Heart rate variability', identifier: 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', unit: 'ms', kind: 'quantity', sinceDays: 365 },
  { key: 'sleep', label: 'Sleep', identifier: 'HKCategoryTypeIdentifierSleepAnalysis', unit: 'min', kind: 'category', sinceDays: 120 },
];

// HKCategoryValueSleepAnalysis: 0 in bed, 1 asleep (unspecified), 2 awake, 3 core, 4 deep, 5 REM.
const ASLEEP = new Set([1, 3, 4, 5]);

function localDay(date) {
  const value = new Date(date);
  return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

// A HealthKit sample as stored here: original id, time, value, unit and where it came from.
function toRecord(type, sample) {
  let value = type.kind === 'category' ? sample.value : sample.quantity;
  // HealthKit reports percentages as fractions (0.234 for 23.4 %).
  if (type.unit === '%' && value <= 1) value = Math.round(value * 1000) / 10;
  const start = new Date(sample.startDate).toISOString();
  const end = new Date(sample.endDate).toISOString();
  return {
    id: sample.uuid, type: type.key, value, unit: type.unit, start, end,
    day: localDay(type.key === 'sleep' ? end : start),
    source: sample.sourceRevision?.source?.name ?? 'Unknown source',
    bundle: sample.sourceRevision?.source?.bundleIdentifier ?? '',
    ...(sample.device?.name ? { device: sample.device.name } : {}),
  };
}

const sources = (records) => [...new Set(records.map((record) => record.source))];

// One weight per day: the earliest reading, since morning weigh-ins are the most comparable.
// The trend is the average of the daily values in the trailing 7 days, skipping days without a reading.
// Scales write most weigh-ins; a few typed into diet apps shouldn't move the trend. Sources with at least 15 % of
// readings count as scales, and a day uses a scale reading whenever it has one.
function scaleSources(weights) {
  const counts = new Map();
  for (const record of weights) counts.set(record.source, (counts.get(record.source) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= weights.length * 0.15).map(([source]) => source));
}

function weightSeries(records) {
  const weights = records.filter((record) => record.type === 'weight');
  const scales = scaleSources(weights);
  const byDay = new Map();
  for (const record of weights) {
    const current = byDay.get(record.day);
    const better = !current
      || (scales.has(record.source) && !scales.has(current.source))
      || (scales.has(record.source) === scales.has(current.source) && record.start < current.start);
    if (better) byDay.set(record.day, record);
  }
  const days = [...byDay.keys()].sort();
  return days.map((day) => {
    const from = new Date(day + 'T12:00:00Z');
    from.setUTCDate(from.getUTCDate() - 6);
    const window = days.filter((other) => other <= day && other >= from.toISOString().slice(0, 10));
    const trend = window.reduce((sum, other) => sum + byDay.get(other).value, 0) / window.length;
    const reading = byDay.get(day);
    return { day, value: reading.value, trend: Math.round(trend * 10) / 10, readings: records.filter((record) =>
      record.type === 'weight' && record.day === day).length, source: reading.source, start: reading.start };
  });
}

// Cumulative types (steps) are often written by several apps for the same walk (iPhone, ring, watch).
// Without HealthKit's own merge we take the largest single-source total each day so walks are never counted twice.
function dailyTotals(records, type, { dedupeSources = false } = {}) {
  const byDay = new Map();
  for (const record of records) {
    if (record.type !== type) continue;
    const day = byDay.get(record.day) ?? new Map();
    day.set(record.source, (day.get(record.source) ?? 0) + record.value);
    byDay.set(record.day, day);
  }
  return new Map([...byDay].map(([day, perSource]) => {
    const totals = [...perSource.values()];
    return [day, { value: dedupeSources ? Math.max(...totals) : totals.reduce((a, b) => a + b, 0), sources: [...perSource.keys()] }];
  }));
}

// Minutes asleep per night (attributed to the morning it ends), counting only asleep stages from one source.
function sleepByNight(records) {
  const byDay = new Map();
  for (const record of records) {
    if (record.type !== 'sleep' || !ASLEEP.has(record.value)) continue;
    const minutes = (new Date(record.end) - new Date(record.start)) / 60_000;
    const day = byDay.get(record.day) ?? new Map();
    day.set(record.source, (day.get(record.source) ?? 0) + minutes);
    byDay.set(record.day, day);
  }
  return new Map([...byDay].map(([day, perSource]) => {
    const [source, minutes] = [...perSource].sort((a, b) => b[1] - a[1])[0];
    return [day, { minutes: Math.round(minutes), source }];
  }));
}

function latest(records, type) {
  return records.filter((record) => record.type === type).sort((a, b) => (a.start < b.start ? 1 : -1))[0] ?? null;
}

// Goal progress for weight. Goal values come from the user's settings, never from code.
function weightGoal(series, goal) {
  if (!series.length || !goal?.weight) return null;
  const last = series[series.length - 1];
  return { current: last.trend, remaining: Math.round((last.trend - goal.weight) * 10) / 10, target: goal.weight, by: goal.date ?? null };
}

module.exports = { scaleSources, healthTypes, toRecord, sources, weightSeries, dailyTotals, sleepByNight, latest, weightGoal, localDay };
