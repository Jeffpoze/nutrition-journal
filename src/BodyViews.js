// Weight, water, sleep, steps and medication views. Values come from Apple Health or the dose log.
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, space } from './theme';
import { Button, Card, Chip, Field, IconButton, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { WeightChart } from './charts';
import { DateField } from './DateField';
import { localDay } from './diary';
import { TimeField } from './TrainingViews';
import { doseStatus, scheduleText } from './doses';
import { dailyTotals, latest, metricSeries, scaleSources, sleepByNight, weighIns, weightGoal, weightHistoryRecords, weightSeries, withFatMass } from './healthData';
import { clockTime, formatDate, number, shortDay } from './format';

const hours = (minutes) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const when = formatDate({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function Metric({ icon, tone = colors.accent, label, value, unit, detail }) {
  return <View style={styles.metric}>
    <Row>
      <Ionicons name={icon} size={16} color={tone} />
      <T variant="caption" weight="semibold">{label}</T>
    </Row>
    {value == null ? <T variant="caption">No data yet</T>
      : <T weight="semibold" style={styles.tabular}>{value}<T variant="caption">{unit ? ' ' + unit : ''}</T></T>}
    {detail ? <T variant="caption" numberOfLines={1}>{detail}</T> : null}
  </View>;
}

// Today: the latest weight with its trend, today's water and steps, last night's sleep, and the last dose.
export function BodyCard({ day, records, doses, connected, supported, copied, onConnect, onLogDose }) {
  // Worked out once per data change: these walk every Health sample.
  const { series, water, steps, sleep } = useMemo(() => ({
    series: weightSeries(records),
    water: dailyTotals(records, 'water').get(day),
    steps: dailyTotals(records, 'steps', { dedupeSources: true }).get(day),
    sleep: sleepByNight(records).get(day),
  }), [records, day]);
  if (supported && !connected) {
    return <Press onPress={onConnect} label="Connect Apple Health" style={styles.connect}>
      <Ionicons name="heart-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Connect Apple Health</T>
        <T variant="caption">Bring in weight from your scale, water from LARQ, and Oura sleep and steps.</T>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
    </Press>;
  }
  const last = series[series.length - 1];
  const weekAgo = last && series.filter((item) => item.day <= shiftBack(last.day, 7)).pop();
  const dose = doses[0];
  if (!records.length && !dose && !supported) return null;
  return <Card>
    <View style={styles.metrics}>
      <Metric icon="scale-outline" label="Weight" value={last ? last.value.toFixed(1) : null} unit="lb"
        detail={last ? `${shortDay(last.day)} · trend ${last.trend.toFixed(1)}${weekAgo ? ` · ${signed(last.trend - weekAgo.trend)} in 7 days` : ''}` : null} />
      <Metric icon="water-outline" tone={colors.water} label="Water" value={water ? (water.value / 1000).toFixed(2) : null} unit="L"
        detail={water ? water.sources.join(', ') : null} />
      <Metric icon="moon-outline" tone={colors.secondary} label="Sleep" value={sleep ? hours(sleep.minutes) : null}
        detail={sleep ? sleep.source : null} />
      <Metric icon="walk-outline" tone={colors.secondary} label="Steps" value={steps ? number(steps.value) : null}
        detail={steps ? steps.sources.join(', ') : null} />
    </View>
    {copied ? <T variant="caption">From your iPhone backup · copied {when(copied.exportedAt)}{daysAgo(copied.exportedAt) >= 2 ? ' · restore a newer backup to update' : ''}</T> : null}
    <Row style={styles.doseRow}>
      <Ionicons name="medical-outline" size={18} color={colors.secondary} />
      <T variant="caption" style={ui.grow}>{dose ? `Last dose: ${dose.medication}${dose.dose ? ' ' + dose.dose : ''} · ${relative(dose.takenAt)}` : 'No medication doses logged'}</T>
      <Button compact icon="add" onPress={onLogDose} label="Log a dose">Dose</Button>
    </Row>
  </Card>;
}

const signed = (value) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)} lb`;
function relative(iso) {
  const days = daysAgo(iso);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}
function shiftBack(day, count) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() - count);
  return date.toISOString().slice(0, 10);
}

// Progress: weight trend with the selection rule visible, goal distance, and recent raw weigh-ins.
export function WeightCard({ records, scans, goal, range }) {
  const [listing, setListing] = useState(false);
  const [about, setAbout] = useState(false);
  const history = useMemo(() => weightHistoryRecords(records, scans), [records, scans]);
  const weights = useMemo(() => history.filter((record) => record.type === 'weight'), [history]);
  const series = useMemo(() => weightSeries(weights), [weights]);
  const scaleNames = useMemo(() => [...scaleSources(weights)].join(', '), [weights]);
  const points = series.filter((point) => point.day >= range.from && point.day <= range.to);
  const inRange = weights.filter((record) => record.day >= range.from && record.day <= range.to).length;
  const last = points.at(-1);
  const start = points[0];
  const latestReading = weights.reduce((newest, record) =>
    record.day >= range.from && record.day <= range.to && (!newest || record.start > newest.start) ? record : newest, null);
  const progress = weightGoal(points, goal);
  return <Card>
    <Row>
      <Ionicons name="scale-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Weight</T>
        {latestReading ? <T variant="caption">{`Last weigh-in ${latestReading.value.toFixed(1)} lb · ${shortDay(latestReading.day)}`}</T> : null}
      </View>
      <IconButton icon="information-circle-outline" label="How the weight trend works" onPress={() => setAbout(true)} />
    </Row>
    {last ? <>
      <Row style={styles.baseline}>
        <T variant="hero">{last.trend.toFixed(1)}</T>
        <T variant="caption">lb trend{start && start.day !== last.day ? ` · ${signed(last.trend - start.trend)} since ${shortDay(start.day)}` : ''}</T>
      </Row>
      {progress ? <T variant="caption">{progress.remaining > 0 ? `${progress.remaining.toFixed(1)} lb to your ${progress.target} lb goal` : `At or below your ${progress.target} lb goal`}
        {progress.by ? ` · target ${shortDay(progress.by)}` : ''}</T> : <T variant="caption">Set a weight goal in Settings to see the distance to it.</T>}
      <WeightChart points={points} goal={goal?.weight} />
      <Row style={styles.legend}>
        <View style={styles.line} /><T variant="caption">7-day trend</T>
      </Row>
      <Button icon="list-outline" onPress={() => setListing(true)}>{`Weigh-in history (${number(inRange)})`}</Button>
    </> : <T variant="caption">{weights.length ? 'No weigh-ins in this date range.' : 'Connect Apple Health or sync your journal to see weigh-ins here.'}</T>}
    <Sheet visible={about} title="How the weight trend works" onClose={() => setAbout(false)}>
      <T>Each day uses the first weigh-in from 4 AM on, preferring scale readings{scaleNames ? ` (${scaleNames})` : ''}. Earlier readings count on days without a later one.</T>
      <T>The trend averages daily readings across the trailing seven calendar days. Weigh-in history includes all readings in the selected range.</T>
    </Sheet>
    <WeighInsSheet visible={listing} records={history} range={range} onClose={() => setListing(false)} />
  </Card>;
}

const clock = clockTime;

// Every reading, morning and evening, grouped by day, with body fat and lean mass from the same weigh-in.
function WeighInsSheet({ visible, records, range, onClose }) {
  const [shown, setShown] = useState(60);
  if (!visible) return null;
  const all = weighIns(records, range);
  const chosen = new Set(weightSeries(records).map((point) => point.start));
  const days = [];
  for (const reading of all.slice(0, shown)) {
    if (days[days.length - 1]?.day !== reading.day) days.push({ day: reading.day, readings: [] });
    days[days.length - 1].readings.push(reading);
  }
  return <Sheet visible onClose={onClose} title="Every weigh-in" subtitle={`${shortDay(range.from)} – ${shortDay(range.to)} · ${number(all.length)} readings`}
    footer={<Button kind="primary" onPress={onClose}>Done</Button>}>
    {days.map(({ day, readings }) => <View key={day} style={styles.weighDay}>
      <T variant="caption" weight="semibold">{shortDay(day)}</T>
      {readings.map((reading) => <Row key={reading.id} style={styles.reading}>
        <View style={ui.grow}>
          <T>{clock(reading.start)}{readings.length > 1 && chosen.has(reading.start) ? ' · used for the day' : ''}</T>
          <T variant="caption">{[reading.source, reading.report && reading.source !== 'Arboleaf report' ? 'Arboleaf report matched' : null, reading.bodyFat != null ? `${reading.bodyFat.toFixed(1)} % fat` : null,
            reading.fatMass != null ? `${reading.fatMass.toFixed(1)} lb fat` : null,
            reading.leanMass != null ? `${reading.leanMass.toFixed(1)} lb lean` : null].filter(Boolean).join(' · ')}</T>
          {reading.importedAt ? <T variant="caption">Imported {when(reading.importedAt)}</T> : null}
        </View>
        <T weight="semibold" style={styles.tabular}>{reading.value.toFixed(1)} lb</T>
      </Row>)}
    </View>)}
    {all.length > shown ? <Button onPress={() => setShown(shown + 60)}>Show more</Button> : null}
  </Sheet>;
}

const compositionTypes = [
  { value: 'bodyFat', label: 'Body fat', unit: '%' },
  { value: 'fatMass', label: 'Fat mass', unit: 'lb' },
  { value: 'leanMass', label: 'Lean mass', unit: 'lb' },
];

// Body fat %, fat mass (weight × body fat) and lean mass over the selected range.
export function BodyCompositionCard({ records, range }) {
  const [type, setType] = useState('bodyFat');
  const all = useMemo(() => withFatMass(records), [records]);
  const available = compositionTypes.filter((option) => all.some((record) => record.type === option.value));
  if (!available.length) return null;
  const current = available.find((option) => option.value === type) ?? available[0];
  const series = metricSeries(all, current.value);
  const points = series.filter((point) => point.day >= range.from && point.day <= range.to);
  const last = points.at(-1);
  const first = points[0];
  return <Card>
    <Row>
      <Ionicons name="body-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Body composition</T>
        <T variant="caption">{last ? `Latest ${current.label.toLowerCase()} ${last.value.toFixed(1)} ${current.unit} · ${shortDay(last.day)}` : 'No readings yet'}</T>
      </View>
    </Row>
    <Segmented label="Measurement" value={current.value} onChange={setType} options={available} />
    {last ? <Row style={styles.baseline}>
      <T variant="hero">{last.trend.toFixed(1)}</T>
      <T variant="caption">{current.unit} trend{first && first.day !== last.day ? ` · ${signedUnit(last.trend - first.trend, current.unit === '%' ? 'pp' : current.unit)} since ${shortDay(first.day)}` : ''}</T>
    </Row> : null}
    <WeightChart points={points} unit={current.unit} reading="reading" what={current.label} />
    <T variant="caption">From your scale through Apple Health. Fat mass is weight × body fat from the same weigh-in. Skeletal muscle, water, visceral fat and more come from body scans below.</T>
  </Card>;
}

const signedUnit = (value, unit) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)} ${unit}`;

export function DosesCard({ doses, schedule, onLogDose, onEditDose, onTaken, onSchedule }) {
  const status = doseStatus(schedule, doses);
  return <Card>
    <Row>
      <Ionicons name="medical-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Medication</T>
        <T variant="caption">{doses[0] ? `Last dose ${relative(doses[0].takenAt)}` : 'Log GLP-1 or other doses here or in the Health app'}</T>
      </View>
      <Button compact icon="add" onPress={onLogDose}>Log dose</Button>
    </Row>
    {schedule ? <Press onPress={onSchedule} label="Edit the dose schedule" style={styles.schedule}>
      <Ionicons name="calendar-outline" size={18} color={colors.secondary} />
      <View style={ui.grow}>
        <T>{scheduleText(schedule)}</T>
        <T variant="caption">{status.needsLog ? `Due ${when(status.due.toISOString())} · not logged yet` : status.logged || status.upcomingDone
          ? `This week's is logged · next ${when((status.upcomingDone ? new Date(status.next.getTime() + 7 * 86_400_000) : status.next).toISOString())}`
          : `Next ${when(status.next.toISOString())}`}</T>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
    </Press> : <Button kind="ghost" icon="calendar-outline" onPress={onSchedule}>Set a weekly schedule</Button>}
    {status?.needsLog ? <Button kind="primary" icon="checkmark" onPress={() => onTaken(schedule)}>{`Taken now · ${schedule.medication}${schedule.dose ? ' ' + schedule.dose : ''}`}</Button> : null}
    {doses.slice(0, 6).map((dose) => {
      const detail = <>
        <View style={ui.grow}>
          <T>{dose.medication}{dose.dose ? ' · ' + dose.dose : ''}</T>
          <T variant="caption">{when(dose.takenAt)}{dose.site ? ' · ' + dose.site : ''} · {dose.origin === 'health' ? 'Apple Health' : 'Logged in app'}</T>
        </View>
      </>;
      return dose.origin === 'health' ? <Row key={dose.id} style={styles.reading}>{detail}</Row>
        : <Press key={dose.id} label={`Edit ${dose.medication} dose from ${when(dose.takenAt)}`}
          style={[ui.row, styles.reading]} onPress={() => onEditDose(dose)}>
          {detail}<Ionicons name="create-outline" size={18} color={colors.secondary} />
        </Press>;
    })}
  </Card>;
}

const sites = ['Abdomen', 'Thigh', 'Upper arm', 'Other'];

// The schedule you follow with your prescriber, so the app can remind you and log it in one tap.
export function DoseScheduleSheet({ visible, schedule, last, onClose, onSave, onRemove }) {
  const [medication, setMedication] = useState('');
  const [dose, setDose] = useState('');
  const [weekday, setWeekday] = useState(4);
  const [time, setTime] = useState('18:00');
  const [error, setError] = useState('');
  React.useEffect(() => {
    if (!visible) return;
    setMedication(schedule?.medication ?? last?.medication ?? '');
    setDose(schedule?.dose ?? last?.dose ?? '');
    setWeekday(schedule?.weekday ?? (last ? new Date(last.takenAt).getDay() : 4));
    setTime(schedule?.time ?? '18:00');
    setError('');
  }, [visible]);
  function save() {
    if (!medication.trim()) return setError('Enter the medication name.');
    onSave({ medication: medication.trim(), dose: dose.trim(), weekday, time });
  }
  return <Sheet visible={visible} onClose={onClose} title="Weekly schedule" subtitle="The schedule from your prescriber"
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save schedule</Button>}>
    <Field label="Medication" value={medication} onChangeText={setMedication} autoCapitalize="words" />
    <Field label="Dose" value={dose} onChangeText={setDose} placeholder="As prescribed" />
    <T variant="caption" weight="semibold">Day</T>
    <Row style={styles.wrap}>{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name, day) =>
      <Chip key={name} selected={weekday === day} onPress={() => setWeekday(day)}>{name}</Chip>)}</Row>
    <TimeField label="Time" value={time} onChange={setTime} />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">Used for the reminder and the one-tap "Taken" button. Change it only as your prescriber directs.</T>
    {schedule ? <Button kind="ghost" icon="trash-outline" onPress={onRemove}>Remove schedule</Button> : null}
  </Sheet>;
}

// A simple dose log. It records what was taken; it never suggests doses or timing.
export function DoseSheet({ visible, last, editing, onClose, onSave }) {
  const [medication, setMedication] = useState('');
  const [dose, setDose] = useState('');
  const [site, setSite] = useState('');
  const [notes, setNotes] = useState('');
  const [takenAt, setTakenAt] = useState(new Date());
  const [error, setError] = useState('');
  React.useEffect(() => {
    if (!visible) return;
    setMedication(editing?.medication ?? last?.medication ?? '');
    setDose(editing?.dose ?? last?.dose ?? '');
    setSite(editing?.site ?? ''); setNotes(editing?.notes ?? '');
    setTakenAt(editing ? new Date(editing.takenAt) : new Date()); setError('');
  }, [visible, editing]);
  function save() {
    if (!medication.trim()) return setError('Enter the medication name.');
    if (takenAt > new Date(Date.now() + 5 * 60_000)) return setError('The dose time is in the future.');
    onSave({ medication: medication.trim(), dose: dose.trim(), site, notes: notes.trim(), takenAt: takenAt.toISOString() }, editing);
  }
  return <Sheet visible={visible} onClose={onClose} title={editing ? 'Edit dose' : 'Log a dose'} subtitle={when(takenAt.toISOString())}
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save dose</Button>}>
    <Field label="Medication" value={medication} onChangeText={setMedication} placeholder="Name on the pen or box" autoCapitalize="words" />
    <Field label="Dose" value={dose} onChangeText={setDose} placeholder="As prescribed, e.g. 2.5 mg" />
    <T variant="caption" weight="semibold">Injection site (optional)</T>
    <Row style={styles.wrap}>{sites.map((value) => <Chip key={value} selected={site === value} onPress={() => setSite(site === value ? '' : value)}>{value}</Chip>)}</Row>
    <DateField label="Date taken" value={localDay(takenAt)} max={localDay()} onChange={(day) => {
      const date = new Date(day + 'T12:00:00');
      date.setHours(takenAt.getHours(), takenAt.getMinutes(), 0, 0);
      setTakenAt(date);
    }} />
    <TimeField label="Time taken" value={takenAt.toTimeString().slice(0, 5)} onChange={(time) => {
      const [hour, minute] = time.split(':').map(Number);
      const date = new Date(takenAt);
      date.setHours(hour, minute, 0, 0);
      setTakenAt(date);
    }} />
    <Field label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="How you felt, appetite, anything to remember" multiline />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">This log records what you took. It doesn't give dosing advice. Follow your prescriber's instructions.</T>
  </Sheet>;
}

// Settings: connection state, last sync, and what each type brought in, with its sources.
export function HealthSettings({ supported, connected, lastSync, records, errors, busy, onConnect, onSync, onDisconnect, copied }) {
  const [details, setDetails] = useState(false);
  // On the Pixel, the newest synced sample shows how fresh the iPhone's Apple Health data is.
  const freshest = useMemo(() => (supported ? null
    : records.reduce((max, record) => ((record.end ?? record.start ?? '') > max ? (record.end ?? record.start) : max), '')), [records, supported]);
  const stale = freshest && Date.now() - new Date(freshest).getTime() > 2 * 86_400_000;
  if (!supported) return <Card>
    <Row>
      <Ionicons name="heart-outline" size={22} color={copied ? colors.accent : colors.secondary} />
      <View style={ui.grow}>
        <T weight="semibold">Apple Health from your iPhone</T>
        <T variant="caption">{records.length ? `${number(records.length)} samples from your iPhone${copied ? ' · copied ' + when(copied.exportedAt) : ' · kept up to date by sync'}`
          : 'Nothing from your iPhone yet'}</T>
      </View>
    </Row>
    {freshest ? <Notice tone={stale ? colors.review : colors.accent}>
      {`Newest reading from your iPhone: ${when(freshest)} (${relative(freshest)}).`}{stale ? ' Open Nutrition Journal on your iPhone to bring in newer Apple Health data.' : ''}
    </Notice> : null}
    <T variant="caption">With sync on, new Apple Health data from your iPhone arrives here automatically. Without sync, save a backup on the iPhone and restore it here.</T>
  </Card>;
  const summary = [
    ['weight', 'Weight'], ['bodyFat', 'Body fat'], ['leanMass', 'Lean mass'], ['water', 'Water'], ['sleep', 'Sleep'],
    ['steps', 'Steps'], ['restingHeartRate', 'Resting heart rate'], ['hrv', 'HRV'],
  ].map(([type, label]) => {
    const items = records.filter((record) => record.type === type);
    const newest = latest(records, type);
    return { type, label, count: items.length, newest, sources: [...new Set(items.map((item) => item.source))] };
  });
  return <Card>
    <Row>
      <Ionicons name="heart" size={22} color={connected ? colors.accent : colors.secondary} />
      <View style={ui.grow}>
        <T weight="semibold">Apple Health</T>
        <T variant="caption">{connected ? (lastSync ? `Last synced ${when(lastSync)}` : 'Connected · not synced yet') : 'Not connected · read-only access'}</T>
      </View>
      {connected ? <Button compact icon="refresh" onPress={onSync} disabled={busy}>Sync</Button> : null}
    </Row>
    {connected ? <Button icon="list-outline" onPress={() => setDetails(!details)}>{details ? 'Hide source details' : 'View source details'}</Button> : null}
    {connected && details ? summary.map((item) => <Row key={item.type} style={styles.reading}>
      <View style={ui.grow}>
        <T>{item.label}</T>
        <T variant="caption" numberOfLines={1}>{item.count ? `${item.sources.join(', ')} · last ${shortDay(item.newest.day)}` : errors?.[item.type] ? 'Could not read' : 'Nothing shared yet'}</T>
      </View>
      <T variant="caption" style={styles.tabular}>{item.count ? `${number(item.count)} ${item.count === 1 ? 'sample' : 'samples'}` : '—'}</T>
    </Row>) : null}
    {!connected ? <T variant="caption">Reads weight, body fat and lean mass (Arboleaf), water (LARQ), sleep, steps and heart data (Oura) and Health app medications. Nothing is written back.</T> : null}
    {connected ? <>
      <T variant="caption">Missing something? Choose what's shared in the Health app under Profile › Apps › Nutrition Journal.</T>
      <Button kind="ghost" icon="unlink-outline" onPress={onDisconnect}>Disconnect and remove Health data from this app</Button>
    </> : <Button kind="primary" icon="heart-outline" onPress={onConnect} disabled={busy}>Connect Apple Health</Button>}
  </Card>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  baseline: { alignItems: 'baseline' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  metric: { width: '50%', gap: 2, paddingRight: space.sm },
  weighDay: { gap: 2 },
  schedule: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 52 },
  doseRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm + 4 },
  connect: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md + 4, borderRadius: 20, backgroundColor: colors.surface },
  axis: { marginTop: 4 },
  legend: { flexWrap: 'wrap' },
  line: { width: 16, height: 3, borderRadius: 2, backgroundColor: colors.accent },
  reading: { minHeight: 40 },
  wrap: { flexWrap: 'wrap' },
});
