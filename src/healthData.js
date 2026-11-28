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

// One weight per day: the first reading from 4 AM on, since morning weigh-ins are the most comparable. A reading
// in the small hours (after a late night) only counts when the day has nothing later.
// The trend is the average of the daily values in the trailing 7 days, skipping days without a reading.
// Scales write most weigh-ins; a few typed into diet apps shouldn't move the trend. Sources with at least 15 % of
// readings count as scales, and a day uses a scale reading whenever it has one.
function scaleSources(weights) {
  const counts = new Map();
  for (const record of weights) counts.set(record.source, (counts.get(record.source) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count >= weights.length * 0.15).map(([source]) => source));
}

function weightSeries(records) {
  return metricSeries(records, 'weight');
}

// One value per day for any body measurement (weight, body fat, lean mass) with a 7-day trend.
// Like weight, each day prefers the main measuring source, then the first reading from 4 AM on.
const MORNING = 4;
const beforeMorning = (record) => new Date(record.start).getHours() < MORNING;

function metricSeries(records, type) {
  const weights = records.filter((record) => record.type === type);
  const scales = scaleSources(weights);
  const byDay = new Map();
  const counts = new Map();
  for (const record of weights) {
    counts.set(record.day, (counts.get(record.day) ?? 0) + 1);
    const current = byDay.get(record.day);
    const sameSource = current && scales.has(record.source) === scales.has(current.source);
    const sameWindow = current && beforeMorning(record) === beforeMorning(current);
    const better = !current
      || (scales.has(record.source) && !scales.has(current.source))
      || (sameSource && beforeMorning(current) && !beforeMorning(record))
      || (sameSource && sameWindow && record.start < current.start);
    if (better) byDay.set(record.day, record);
  }
  const days = [...byDay.keys()].sort();
  // The 7-day window slides forward with the days, so each day is added and dropped once.
  let first = 0;
  let sum = 0;
  return days.map((day, index) => {
    const from = new Date(day + 'T12:00:00Z');
    from.setUTCDate(from.getUTCDate() - 6);
    const start = from.toISOString().slice(0, 10);
    sum += byDay.get(day).value;
    while (days[first] < start) { sum -= byDay.get(days[first]).value; first += 1; }
    const trend = sum / (index - first + 1);
    const reading = byDay.get(day);
    return { day, value: reading.value, trend: Math.round(trend * 10) / 10, readings: counts.get(day), source: reading.source, start: reading.start };
  });
}

// Fat mass isn't its own Apple Health type; it is weight × body fat from the same weigh-in (within 10 minutes).
function withFatMass(records) {
  const weights = records.filter((record) => record.type === 'weight');
  const fatMass = [];
  for (const fat of records) {
    if (fat.type !== 'bodyFat') continue;
    const at = new Date(fat.start).getTime();
    let best = null;
    for (const weight of weights) {
      const gap = Math.abs(new Date(weight.start).getTime() - at);
      if (gap <= 10 * 60_000 && (!best || gap < best.gap)) best = { weight, gap };
    }
    if (best) fatMass.push({ ...fat, id: fat.id + ':fatMass', type: 'fatMass', unit: 'lb',
      value: Math.round(best.weight.value * fat.value) / 100 });
  }
  return [...records, ...fatMass];
}

// Link only reviewed Arboleaf reports that agree with an Arboleaf Health sample from the same minute.
function weightHistoryRecords(records, scans) {
  const byMinute = new Map();
  for (const record of records) {
    if (record.type !== 'weight' || !/arboleaf/i.test(record.source + ' ' + (record.bundle ?? ''))) continue;
    const minute = record.start.slice(0, 16);
    if (!byMinute.has(minute)) byMinute.set(minute, []);
    byMinute.get(minute).push(record);
  }
  const linked = new Map();
  const reportOnly = [];
  for (const scan of scans) {
    if (!scan.reviewedReport || !Number.isFinite(scan.weight) || !scan.takenAt) continue;
    const matches = (byMinute.get(scan.takenAt.slice(0, 16)) ?? []).filter((record) => Math.abs(record.value - scan.weight) < 0.2);
    if (matches.length === 1) { linked.set(matches[0].id, scan); continue; }
    if (matches.length) continue;
    reportOnly.push({ id: `scan:${scan.id}`, start: scan.takenAt, day: scan.day, type: 'weight', value: scan.weight,
      source: 'Arboleaf report', importedAt: scan.importedAt, report: scan });
  }
  return [...records.map((record) => linked.has(record.id) ? { ...record, report: linked.get(record.id) } : record), ...reportOnly];
}

// Every weigh-in, newest first, with the body fat and lean mass recorded at the same time.
function weighIns(records, { from = '0000', to = '9999' } = {}) {
  // Only body fat and lean mass are searched, with their times worked out once.
  const timed = (type) => records.filter((record) => record.type === type).map((record) => ({ record, at: new Date(record.start).getTime() }));
  const nearby = { bodyFat: timed('bodyFat'), leanMass: timed('leanMass') };
  const near = (type, at) => nearby[type].find((item) => Math.abs(item.at - at) <= 10 * 60_000)?.record;
  return records.filter((record) => record.type === 'weight' && record.day >= from && record.day <= to)
    .sort((a, b) => (a.start < b.start ? 1 : -1))
    .map((record) => {
      const at = new Date(record.start).getTime();
      const fat = near('bodyFat', at);
      const lean = near('leanMass', at);
      return { ...record, bodyFat: record.report?.bodyFat ?? fat?.value ?? null,
        leanMass: record.report?.leanMass ?? lean?.value ?? null,
        fatMass: record.report?.fatMass ?? (fat ? Math.round(record.value * fat.value) / 100 : null) };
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

module.exports = { metricSeries, withFatMass, weighIns, weightHistoryRecords, scaleSources, healthTypes, toRecord, sources, weightSeries, dailyTotals, sleepByNight, latest, weightGoal, localDay };
