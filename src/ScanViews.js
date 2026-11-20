// Progress: body scans from your scale's full report — latest values, a trend per measurement, and segments.
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Card, Field, Notice, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { WeightChart } from './charts';
import { BodyMap } from './BodyMap';
import { DateField } from './DateField';
import { cleanScan, scanChange, scanFields, scanSeries, segments } from './scans';
import { shortDay } from './format';
import { canReadReports, pickAndReadReport, pickAndReadScreenshots } from './reportReader';

const localDayOf = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

// Tab labels short enough for four tabs on a phone.
const shortLabels = { skeletalMuscle: 'Muscle', bodyFat: 'Fat %', fatMass: 'Fat lb', bodyWater: 'Water', visceralFat: 'Visceral', bmr: 'BMR' };
const highlight = ['skeletalMuscle', 'bodyWater', 'protein', 'visceralFat', 'bmr', 'metabolicAge'];
const chartable = ['skeletalMuscle', 'bodyFat', 'fatMass', 'bodyWater', 'visceralFat', 'bmr'];
const fieldOf = (key) => scanFields.find((field) => field.key === key);
const show = (value, unit) => (value == null ? '—' : `${Number.isInteger(value) ? value : value.toFixed(1)}${unit ? ' ' + unit : ''}`);
const signed = (value, unit) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)}${unit ? ' ' + unit : ''}`;

export function BodyScansCard({ scans, range, onAdd }) {
  const [metric, setMetric] = useState('skeletalMuscle');
  const latest = [...scans].sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1))[0];
  const options = chartable.filter((key) => scans.some((scan) => scan[key] != null))
    .map((key) => ({ value: key, label: shortLabels[key] ?? fieldOf(key).label }));
  // The body map uses the newest scan that has segments, compared with the one before it that has them too.
  const withSegments = [...scans].sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1)).filter((scan) => scan.segmentMuscle || scan.segmentFat);
  const current = options.find((option) => option.value === metric)?.value ?? options[0]?.value;
  const points = current ? scanSeries(scans, current).filter((point) => point.day >= range.from && point.day <= range.to) : [];
  return <Card>
    <Row>
      <Ionicons name="body-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Body scans</T>
        <T variant="caption">{latest ? `${scans.length} ${scans.length === 1 ? 'scan' : 'scans'} · latest ${shortDay(latest.day)} · ${latest.source}`
          : 'The full report from your scale app: muscle, water, visceral fat and more'}</T>
      </View>
      <Button compact icon="add" onPress={onAdd}>Add</Button>
    </Row>
    {latest ? <>
      <View style={styles.grid}>
        {highlight.filter((key) => latest[key] != null).map((key) => {
          const field = fieldOf(key);
          const change = scanChange(scans, key);
          return <View key={key} style={styles.cell}>
            <T variant="caption">{field.label}</T>
            <T weight="semibold" style={styles.tabular}>{show(latest[key], field.unit)}</T>
            {change != null ? <T variant="caption">{signed(change, field.unit)} since first</T> : null}
          </View>;
        })}
      </View>
      {options.length ? <>
        <Segmented label="Measurement" value={current} onChange={setMetric} options={options.slice(0, 4)} />
        <WeightChart points={points} unit={fieldOf(current).unit} reading="scan" what={fieldOf(current).label} />
      </> : null}
      {withSegments.length ? <>
        <T variant="caption" weight="semibold">{`BY BODY PART · ${shortDay(withSegments[0].day).toUpperCase()}`}</T>
        <BodyMap latest={withSegments[0]} previous={withSegments[1]} />
      </> : null}
      <T variant="caption">Values come from your scale app's report, exactly as written. NutriJournal doesn't estimate them.</T>
    </> : <Notice icon="information-circle-outline" tone={colors.secondary}>
      In the Arboleaf app, screenshot a weigh-in's In-depth Report (or save it as a PDF), then tap Add and pick the screenshots. Weight, body fat and lean mass still arrive through Apple Health on their own.
    </Notice>}
  </Card>;
}

export function ScanSheet({ visible, today, onClose, onSave }) {
  const [form, setForm] = useState({});
  const [day, setDay] = useState(today);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(null); // null · 'busy' · { file, checks }
  const [takenAt, setTakenAt] = useState(null);
  const [details, setDetails] = useState({});
  useEffect(() => { if (visible) { setForm({}); setDay(today); setError(''); setReading(null); setTakenAt(null); setDetails({}); } }, [visible]);
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));
  function save() {
    try {
      const when = takenAt && takenAt.slice(0, 10) <= today ? takenAt : new Date(day + 'T12:00:00').toISOString();
      onSave(cleanScan(form, { id: 'scan-' + Date.now().toString(36), takenAt: when,
        source: reading?.file ? 'Arboleaf report' : 'Entered from report', details }));
    } catch (problem) { setError(problem.message); }
  }

  // Fills the form from a report; every value stays editable and nothing is saved until Save.
  async function readReport(pick = pickAndReadReport) {
    setError('');
    setReading('busy');
    try {
      const result = await pick();
      if (!result) { setReading(null); return; }
      if (!result.ok) { setReading({ file: result.file, checks: result.checks }); return; }
      const next = {};
      for (const [key, value] of Object.entries(result.values)) {
        if (key === 'segmentMuscleInfo' || key === 'segmentFatInfo') continue;
        if (key === 'segmentMuscle' || key === 'segmentFat') {
          for (const [segment, amount] of Object.entries(value)) if (amount != null) next[`${key === 'segmentMuscle' ? 'muscle' : 'fat'}.${segment}`] = String(amount);
        } else if (value != null) next[key] = String(value);
      }
      setForm(next);
      setDetails({ segmentMuscleInfo: result.values.segmentMuscleInfo, segmentFatInfo: result.values.segmentFatInfo });
      if (result.takenAt) { setTakenAt(result.takenAt); setDay(localDayOf(result.takenAt)); }
      setReading({ file: result.file, checks: result.checks, count: Object.keys(next).length });
    } catch (problem) {
      setReading(null);
      setError(`Couldn't read that file: ${problem.message}`);
    }
  }
  const groups = [...new Set(scanFields.map((field) => field.group))];
  return <Sheet visible={visible} onClose={onClose} title="Add body scan" subtitle="Read your scale app's report, or copy the numbers in"
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save scan</Button>}>
    {canReadReports ? (reading === 'busy' ? <Notice icon="hourglass-outline" tone={colors.accent}>Reading the report…</Notice>
      : <View style={styles.readRow}>
        <View style={ui.grow}><Button icon="images-outline" onPress={() => readReport(pickAndReadScreenshots)}>Screenshots</Button></View>
        <View style={ui.grow}><Button icon="document-text-outline" onPress={() => readReport(pickAndReadReport)}>PDF report</Button></View>
      </View>) : null}
    {canReadReports && !reading ? <T variant="caption">Read the Arboleaf report: pick its In-depth Report screenshots from Photos (up to 6), or its PDF from Files.</T> : null}
    {reading && reading !== 'busy' ? <Notice icon={reading.count ? 'checkmark-circle-outline' : 'alert-circle-outline'}
      tone={reading.count ? colors.accent : colors.review}>
      {[reading.count ? `Filled in ${reading.count} values from ${reading.file}. Check them against the report before saving.` : null,
        ...reading.checks].filter(Boolean).join('\n')}
    </Notice> : null}
    <DateField label="Scan date" value={day} max={today} onChange={(value) => { setDay(value); setTakenAt(null); }} />
    {groups.map((group) => <View key={group} style={styles.group}>
      <T variant="caption" weight="semibold">{group.toUpperCase()}</T>
      <View style={styles.grid}>
        {scanFields.filter((field) => field.group === group).map((field) => <View key={field.key} style={styles.cell}>
          <Field label={`${field.label}${field.unit ? ` (${field.unit})` : ''}`} value={form[field.key] ?? ''} onChangeText={set(field.key)}
            keyboardType="decimal-pad" placeholder="—" />
        </View>)}
      </View>
    </View>)}
    {['muscle', 'fat'].map((kind) => <View key={kind} style={styles.group}>
      <T variant="caption" weight="semibold">{kind === 'muscle' ? 'MUSCLE BY SEGMENT (LB, OPTIONAL)' : 'FAT BY SEGMENT (LB, OPTIONAL)'}</T>
      <View style={styles.grid}>
        {segments.map((segment) => <View key={segment.key} style={styles.cell}>
          <Field label={segment.label} value={form[`${kind}.${segment.key}`] ?? ''} onChangeText={set(`${kind}.${segment.key}`)} keyboardType="decimal-pad" placeholder="—" />
        </View>)}
      </View>
    </View>)}
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </Sheet>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm },
  cell: { width: '50%', paddingRight: space.sm, gap: 2 },
  readRow: { flexDirection: 'row', gap: space.sm },
  group: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
