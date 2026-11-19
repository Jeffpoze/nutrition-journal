// Weight, water, sleep, steps and medication views. Values come from Apple Health or the dose log.
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import { colors, space } from './theme';
import { Button, Card, Chip, Field, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { dailyTotals, latest, scaleSources, sleepByNight, weightGoal, weightSeries } from './healthData';
import { number, shortDay } from './format';

const hours = (minutes) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
const daysAgo = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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
export function BodyCard({ day, records, doses, connected, supported, onConnect, onLogDose }) {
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
  const series = weightSeries(records);
  const last = series[series.length - 1];
  const weekAgo = last && series.filter((item) => item.day <= shiftBack(last.day, 7)).pop();
  const water = dailyTotals(records, 'water').get(day);
  const steps = dailyTotals(records, 'steps', { dedupeSources: true }).get(day);
  const sleep = sleepByNight(records).get(day);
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

function WeightChart({ points, goal }) {
  const [width, setWidth] = useState(0);
  const height = 150;
  if (points.length < 2) return <T variant="caption">The chart appears after two days of weigh-ins.</T>;
  const values = points.flatMap((point) => [point.value, point.trend]).concat(goal ? [goal] : []);
  const min = Math.floor(Math.min(...values) - 1);
  const max = Math.ceil(Math.max(...values) + 1);
  const first = new Date(points[0].day).getTime();
  const span = Math.max(1, new Date(points[points.length - 1].day).getTime() - first);
  const x = (day) => 8 + ((new Date(day).getTime() - first) / span) * (width - 16);
  const y = (value) => 8 + (1 - (value - min) / (max - min)) * (height - 16);
  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityRole="image"
    accessibilityLabel={`Weight from ${points[0].value} to ${points[points.length - 1].value} pounds; trend ${points[points.length - 1].trend}`}>
    {width ? <Svg width={width} height={height}>
      {goal ? <Line x1={0} x2={width} y1={y(goal)} y2={y(goal)} stroke={colors.secondary} strokeOpacity={0.5} strokeDasharray="4 4" /> : null}
      {points.map((point) => <Circle key={point.day} cx={x(point.day)} cy={y(point.value)} r={3} fill={colors.secondary} fillOpacity={0.6} />)}
      <Polyline points={points.map((point) => `${x(point.day)},${y(point.trend)}`).join(' ')} fill="none" stroke={colors.accent} strokeWidth={3}
        strokeLinejoin="round" strokeLinecap="round" />
    </Svg> : <View style={{ height }} />}
    <Row style={styles.axis}>
      <T variant="caption">{shortDay(points[0].day)}</T>
      <T variant="caption" style={ui.grow} />
      <T variant="caption">{min}–{max} lb</T>
      <T variant="caption" style={ui.grow} />
      <T variant="caption">{shortDay(points[points.length - 1].day)}</T>
    </Row>
  </View>;
}

// Progress: weight trend with the selection rule visible, goal distance, and recent raw weigh-ins.
export function WeightCard({ records, goal, range, today }) {
  const series = weightSeries(records);
  const from = shiftBack(today, range - 1);
  const points = series.filter((point) => point.day >= from);
  const last = series[series.length - 1];
  const start = points[0];
  const progress = weightGoal(series, goal);
  const scaleNames = [...scaleSources(records.filter((record) => record.type === 'weight'))].join(', ');
  return <Card>
    <Row>
      <Ionicons name="scale-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Weight</T>
        <T variant="caption">{last ? `Latest ${last.value.toFixed(1)} lb · ${shortDay(last.day)} · ${last.source}` : 'No weigh-ins yet'}</T>
      </View>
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
        <View style={styles.dot} /><T variant="caption">Daily weigh-in</T>
        <View style={styles.line} /><T variant="caption">7-day trend</T>
      </Row>
      <Notice icon="information-circle-outline" tone={colors.secondary}>
        Each day uses its earliest weigh-in from your scale{scaleNames ? ` (${scaleNames})` : ''}, since morning readings are the most comparable. Weights typed into other apps count only on days without a scale reading. The trend averages the last 7 days that have one.
      </Notice>
      {points.slice(-5).reverse().map((point) => <Row key={point.day} style={styles.reading}>
        <T style={ui.grow}>{shortDay(point.day)}</T>
        <T variant="caption">{point.readings > 1 ? `${point.readings} readings · ` : ''}{point.source}</T>
        <T weight="semibold" style={styles.tabular}>{point.value.toFixed(1)} lb</T>
      </Row>)}
    </> : <T variant="caption">Connect Apple Health in Settings to bring in weigh-ins from your scale.</T>}
  </Card>;
}

export function DosesCard({ doses, onLogDose }) {
  return <Card>
    <Row>
      <Ionicons name="medical-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Medication</T>
        <T variant="caption">{doses[0] ? `Last dose ${relative(doses[0].takenAt)}` : 'Log GLP-1 or other doses here or in the Health app'}</T>
      </View>
      <Button compact icon="add" onPress={onLogDose}>Log dose</Button>
    </Row>
    {doses.slice(0, 6).map((dose) => <Row key={dose.id} style={styles.reading}>
      <View style={ui.grow}>
        <T>{dose.medication}{dose.dose ? ' · ' + dose.dose : ''}</T>
        <T variant="caption">{when(dose.takenAt)}{dose.site ? ' · ' + dose.site : ''} · {dose.origin === 'health' ? 'Apple Health' : 'Logged in app'}</T>
      </View>
    </Row>)}
  </Card>;
}

const sites = ['Abdomen', 'Thigh', 'Upper arm', 'Other'];

// A simple dose log. It records what was taken; it never suggests doses or timing.
export function DoseSheet({ visible, last, onClose, onSave }) {
  const [medication, setMedication] = useState('');
  const [dose, setDose] = useState('');
  const [site, setSite] = useState('');
  const [notes, setNotes] = useState('');
  const [takenAt, setTakenAt] = useState(new Date());
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  React.useEffect(() => {
    if (!visible) return;
    setMedication(last?.medication ?? ''); setDose(last?.dose ?? ''); setSite(''); setNotes(''); setTakenAt(new Date()); setError('');
  }, [visible]);
  function save() {
    if (!medication.trim()) return setError('Enter the medication name.');
    if (takenAt > new Date(Date.now() + 5 * 60_000)) return setError('The dose time is in the future.');
    onSave({ medication: medication.trim(), dose: dose.trim(), site, notes: notes.trim(), takenAt: takenAt.toISOString() });
  }
  return <Sheet visible={visible} onClose={onClose} title="Log a dose" subtitle={when(takenAt.toISOString())}
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save dose</Button>}>
    <Field label="Medication" value={medication} onChangeText={setMedication} placeholder="Name on the pen or box" autoCapitalize="words" />
    <Field label="Dose" value={dose} onChangeText={setDose} placeholder="As prescribed, e.g. 2.5 mg" />
    <T variant="caption" weight="semibold">Injection site (optional)</T>
    <Row style={styles.wrap}>{sites.map((value) => <Chip key={value} selected={site === value} onPress={() => setSite(site === value ? '' : value)}>{value}</Chip>)}</Row>
    <Row>
      <T variant="caption" weight="semibold" style={ui.grow}>Taken</T>
      {Platform.OS === 'ios' ? <DateTimePicker value={takenAt} mode="datetime" display="compact" themeVariant="dark" maximumDate={new Date()}
        accentColor={colors.accent} onChange={(_, date) => date && setTakenAt(date)} />
        : <Button compact icon="calendar-outline" onPress={() => setPicking(true)}>{when(takenAt.toISOString())}</Button>}
    </Row>
    {picking ? <DateTimePicker value={takenAt} mode="date" maximumDate={new Date()} onChange={(event, date) => {
      setPicking(false);
      if (event.type === 'set' && date) setTakenAt(new Date(date.setHours(takenAt.getHours(), takenAt.getMinutes())));
    }} /> : null}
    <Field label="Notes (optional)" value={notes} onChangeText={setNotes} placeholder="How you felt, appetite, anything to remember" multiline />
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <T variant="caption">This log records what you took. It doesn't give dosing advice. Follow your prescriber's instructions.</T>
  </Sheet>;
}

// Settings: connection state, last sync, and what each type brought in, with its sources.
export function HealthSettings({ supported, connected, lastSync, records, errors, busy, onConnect, onSync, onDisconnect }) {
  if (!supported) return <Card><Row>
    <Ionicons name="heart-outline" size={22} color={colors.secondary} />
    <View style={ui.grow}>
      <T weight="semibold">Apple Health</T>
      <T variant="caption">Available on iPhone. Health data from your iPhone will reach this phone once sync between phones is added.</T>
    </View>
  </Row></Card>;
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
    {connected ? summary.map((item) => <Row key={item.type} style={styles.reading}>
      <View style={ui.grow}>
        <T>{item.label}</T>
        <T variant="caption" numberOfLines={1}>{item.count ? `${item.sources.join(', ')} · last ${shortDay(item.newest.day)}` : errors?.[item.type] ? 'Could not read' : 'Nothing shared yet'}</T>
      </View>
      <T variant="caption" style={styles.tabular}>{item.count ? `${number(item.count)} ${item.count === 1 ? 'sample' : 'samples'}` : '—'}</T>
    </Row>) : <T variant="caption">Reads weight, body fat and lean mass (Arboleaf), water (LARQ), sleep, steps and heart data (Oura) and Health app medications. Nothing is written back.</T>}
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
  doseRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.sm + 4 },
  connect: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md + 4, borderRadius: 20, backgroundColor: colors.surface },
  axis: { marginTop: 4 },
  legend: { flexWrap: 'wrap' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.secondary, opacity: 0.7 },
  line: { width: 16, height: 3, borderRadius: 2, backgroundColor: colors.accent },
  reading: { minHeight: 40 },
  wrap: { flexWrap: 'wrap' },
});
