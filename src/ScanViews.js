// Progress: body scans from your scale's full report — latest values, a trend per measurement, and segments.
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Card, Field, Notice, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { WeightChart } from './charts';
import { DateField } from './DateField';
import { cleanScan, scanChange, scanFields, scanSeries, segments } from './scans';
import { shortDay } from './format';

const highlight = ['skeletalMuscle', 'bodyWater', 'protein', 'visceralFat', 'bmr', 'metabolicAge'];
const chartable = ['skeletalMuscle', 'bodyFat', 'fatMass', 'bodyWater', 'visceralFat', 'bmr'];
const fieldOf = (key) => scanFields.find((field) => field.key === key);
const show = (value, unit) => (value == null ? '—' : `${Number.isInteger(value) ? value : value.toFixed(1)}${unit ? ' ' + unit : ''}`);
const signed = (value, unit) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)}${unit ? ' ' + unit : ''}`;

export function BodyScansCard({ scans, range, onAdd }) {
  const [metric, setMetric] = useState('skeletalMuscle');
  const [segmentKind, setSegmentKind] = useState('segmentMuscle');
  const latest = [...scans].sort((a, b) => (a.takenAt < b.takenAt ? 1 : -1))[0];
  const options = chartable.filter((key) => scans.some((scan) => scan[key] != null))
    .map((key) => ({ value: key, label: fieldOf(key).label.replace('Skeletal muscle', 'Muscle').replace('Body water', 'Water').replace('Visceral fat', 'Visceral') }));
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
      {latest.segmentMuscle || latest.segmentFat ? <>
        <Segmented label="Segments" value={latest[segmentKind] ? segmentKind : (latest.segmentMuscle ? 'segmentMuscle' : 'segmentFat')}
          onChange={setSegmentKind} options={[{ value: 'segmentMuscle', label: 'Muscle by segment' }, { value: 'segmentFat', label: 'Fat by segment' }]} />
        <View style={styles.grid}>
          {segments.map((segment) => {
            const values = latest[latest[segmentKind] ? segmentKind : (latest.segmentMuscle ? 'segmentMuscle' : 'segmentFat')] ?? {};
            return values[segment.key] != null ? <View key={segment.key} style={styles.cell}>
              <T variant="caption">{segment.label}</T>
              <T weight="semibold" style={styles.tabular}>{show(values[segment.key], 'lb')}</T>
            </View> : null;
          })}
        </View>
      </> : null}
      <T variant="caption">Values come from your scale app's report, exactly as written. NutriJournal doesn't estimate them.</T>
    </> : <Notice icon="information-circle-outline" tone={colors.secondary}>
      In the Arboleaf app, open a weigh-in's report, then tap Add here and copy the numbers. Weight, body fat and lean mass still arrive through Apple Health on their own.
    </Notice>}
  </Card>;
}

export function ScanSheet({ visible, today, onClose, onSave }) {
  const [form, setForm] = useState({});
  const [day, setDay] = useState(today);
  const [error, setError] = useState('');
  useEffect(() => { if (visible) { setForm({}); setDay(today); setError(''); } }, [visible]);
  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));
  function save() {
    try {
      onSave(cleanScan(form, { id: 'scan-' + Date.now().toString(36), takenAt: new Date(day + 'T12:00:00').toISOString(), source: 'Entered from report' }));
    } catch (problem) { setError(problem.message); }
  }
  const groups = [...new Set(scanFields.map((field) => field.group))];
  return <Sheet visible={visible} onClose={onClose} title="Add body scan" subtitle="Copy the numbers from your scale app's report"
    footer={<Button kind="primary" icon="checkmark" onPress={save}>Save scan</Button>}>
    <DateField label="Scan date" value={day} max={today} onChange={setDay} />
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
  group: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
