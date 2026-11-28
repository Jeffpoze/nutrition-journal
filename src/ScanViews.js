// Progress: body scans from your scale's full report — latest values, a trend per measurement, and segments.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, space } from './theme';
import { Button, Card, Chip, Field, IconButton, Notice, Row, T, styles as ui } from './ui';
import { Sheet } from './components';
import { WeightChart } from './charts';
import { BodyMap } from './BodyMap';
import { DateField } from './DateField';
import { cleanScan, scanFields, scanSeries, segments, suspectMuscle } from './scans';
import { clockTime, shortDay } from './format';
import { canReadReports, pickAndReadReport, pickAndReadScreenshots } from './reportReader';

const localDayOf = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

// Tab labels short enough for four tabs on a phone.
const chartable = ['skeletalMuscle', 'bodyFat', 'fatMass', 'bodyWater', 'visceralFat', 'bmr'];
const fieldOf = (key) => scanFields.find((field) => field.key === key);
const show = (value, unit) => (value == null ? '—' : `${Number.isInteger(value) ? value : value.toFixed(1)}${unit ? ' ' + unit : ''}`);
const signed = (value, unit) => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(1)}${unit ? ' ' + unit : ''}`;

export function BodyScansCard({ scans, range, onAdd, onEdit }) {
  const [metric, setMetric] = useState('skeletalMuscle');
  const [selectedId, setSelectedId] = useState(null);
  const [drilldown, setDrilldown] = useState(null);
  const [pendingEdit, setPendingEdit] = useState(null);
  useEffect(() => {
    if (!pendingEdit) return;
    const timer = setTimeout(() => { onEdit(pendingEdit); setPendingEdit(null); }, 400);
    return () => clearTimeout(timer);
  }, [pendingEdit]);

  const { from, to } = range;
  const inRange = useMemo(() => scans.filter((scan) => scan.day >= from && scan.day <= to)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt)), [scans, from, to]);
  const selected = inRange.find((scan) => scan.id === selectedId) ?? inRange.at(-1);
  const index = inRange.indexOf(selected);
  const previous = inRange[index - 1];
  const hasMap = (scan) => scan?.segmentMuscle || scan?.segmentFat;
  const mapScan = hasMap(selected) ? selected : inRange.findLast(hasMap);
  const mapPrevious = mapScan ? inRange.slice(0, inRange.indexOf(mapScan)).findLast(hasMap) : null;
  const options = chartable.filter((key) => inRange.some((scan) => scan[key] != null));
  const current = options.includes(metric) ? metric : options[0];
  // Keep all scans in the date navigator. The trend represents the last reading for each day.
  const points = useMemo(() => {
    if (!current) return [];
    const chartScans = current === 'skeletalMuscle' ? inRange.filter((scan) => !suspectMuscle(scan)) : inRange;
    return [...new Map(scanSeries(chartScans, current).map((point) => [point.day, point])).values()];
  }, [inRange, current]);
  const detailScan = drilldown === 'regions' ? mapScan : selected;
  return <Card>
    <Row>
      <Ionicons name="body-outline" size={22} color={colors.accent} />
      <View style={ui.grow}>
        <T weight="semibold">Body scans</T>
        <T variant="caption">{inRange.length ? `${inRange.length} in this date range` : 'Arboleaf reports'}</T>
      </View>
      <Button compact icon="add" onPress={onAdd}>Import</Button>
    </Row>
    {selected ? <>
      {current ? <>
        <Row>
          <T variant="number" style={ui.grow}>{fieldOf(current).label}</T>
          {options.length > 1 ? <Button compact icon="options-outline" onPress={() => setDrilldown('metric')}>Metric</Button> : null}
        </Row>
        <WeightChart key={current + range.from + range.to} points={points} unit={fieldOf(current).unit} raw
          reading="scan" what={fieldOf(current).label} onSelect={(point) =>
            setSelectedId(inRange.findLast((scan) => scan.takenAt === point.start && scan[current] != null)?.id ?? null)} />
      </> : null}
      <Row>
        <IconButton icon="chevron-back" label="Previous scan" disabled={index <= 0} onPress={() => setSelectedId(previous.id)} />
        <View style={ui.grow} accessibilityLiveRegion="polite">
          <T variant="number">{shortDay(selected.day)} · {clockTime(selected.takenAt)}</T>
          <T variant="caption">{selected.source} · {index + 1} of {inRange.length}</T>
        </View>
        <IconButton icon="chevron-forward" label="Next scan" disabled={index >= inRange.length - 1}
          onPress={() => setSelectedId(inRange[index + 1].id)} />
      </Row>
      <View style={styles.grid}>
        {[...new Set([current, 'skeletalMuscle', 'bodyFat', 'bodyWater'])].filter((key) => selected[key] != null && (key !== 'skeletalMuscle' || !suspectMuscle(selected))).slice(0, 3).map((key) => {
          const field = fieldOf(key);
          return <View key={key} style={styles.cell}>
            <T variant="caption">{field.label}</T>
            <T weight="semibold" style={styles.tabular}>{show(selected[key], field.unit)}</T>
          </View>;
        })}
      </View>
      {suspectMuscle(selected) ? <>
        <Notice>This scan’s skeletal muscle reading needs review and is excluded from the chart.</Notice>
        {onEdit ? <Button icon="create-outline" onPress={() => onEdit(selected)}>Review scan</Button> : null}
      </> : null}
      <Button icon="list-outline" onPress={() => setDrilldown('measurements')}>All scan measurements</Button>
      {mapScan ? <Button icon="body-outline" onPress={() => setDrilldown('regions')}>Explore body map</Button>
        : <T variant="caption">The body map appears when a scan includes fat or muscle by region.</T>}
      <Sheet visible={Boolean(drilldown)} title={drilldown === 'metric' ? 'Choose a metric' : drilldown === 'regions' ? 'Body map' : 'Scan measurements'}
        subtitle={drilldown !== 'metric' && detailScan ? shortDay(detailScan.day) + ' · ' + detailScan.source : undefined}
        onClose={() => setDrilldown(null)}>
        {drilldown === 'metric' ? <View style={styles.metrics}>
          {options.map((key) => <Chip key={key} selected={key === current}
            onPress={() => { setMetric(key); setDrilldown(null); }}>{fieldOf(key).label}</Chip>)}
        </View> : null}
        {drilldown === 'regions' && mapScan ? <BodyMap key={mapScan.id} latest={mapScan} previous={mapPrevious} /> : null}
        {drilldown === 'measurements' ? <>
          {selected.importedAt ? <T variant="caption">Added {shortDay(localDayOf(selected.importedAt))} at {clockTime(selected.importedAt)}</T> : null}
          {scanFields.filter(({ key }) => selected[key] != null).map(({ key, label, unit }) => <Row key={key}>
            <T style={ui.grow}>{label}</T>
            <View>
              <T variant="number">{key === 'skeletalMuscle' && suspectMuscle(selected) ? 'Needs review' : show(selected[key], unit)}</T>
              {previous?.[key] != null && (key !== 'skeletalMuscle' || (!suspectMuscle(selected) && !suspectMuscle(previous))) ? <T variant="caption">{signed(selected[key] - previous[key], unit === '%' ? 'pp' : unit)} vs previous</T> : null}
            </View>
          </Row>)}
          {onEdit ? <Button icon="create-outline" onPress={() => { setDrilldown(null); setPendingEdit(selected); }}>Edit scan</Button> : null}
        </> : null}
      </Sheet>
    </> : <T variant="caption">{scans.length ? 'No scans in this date range.' : 'Import an Arboleaf PDF or In-depth Report screenshots to see your measurements.'}</T>}
  </Card>;
}

export function ScanSheet({ visible, today, onClose, onSave, incoming, editing }) {
  const [form, setForm] = useState({});
  const [day, setDay] = useState(today);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(null); // null · 'busy' · { file, checks }
  const [takenAt, setTakenAt] = useState(null);
  const [details, setDetails] = useState({});
  const [reviewed, setReviewed] = useState(false);
  const request = useRef(null);
  useEffect(() => {
    request.current = null;
    if (!visible) return;
    setForm({});
    setDay(today);
    setError('');
    setReading(null);
    setTakenAt(null);
    setDetails({});
    setReviewed(false);
    if (editing) {
      applyReport({ ok: true, values: editing, takenAt: editing.takenAt, checks: [] });
      setReading(null);
    } else if (incoming) applyReport(incoming);
  }, [visible, incoming, editing]);

  const set = (key) => (value) => {
    setForm((current) => ({ ...current, [key]: value }));
    setReviewed(false);
  };
  const imported = Boolean(reading && reading !== 'busy');
  const reviewingMuscle = editing && suspectMuscle(editing) && String(form.skeletalMuscle ?? '').trim() !== '';
  const ready = reading !== 'busy' && (!imported || (reading.count > 0 && reviewed)) && (!reviewingMuscle || reviewed);
  function save() {
    try {
      if (!ready) return;
      if (day > today) throw new Error('Choose a scan date that is today or earlier.');
      const when = takenAt && localDayOf(takenAt) <= today ? takenAt : new Date(day + 'T12:00:00').toISOString();
      const scan = cleanScan(form, { id: editing?.id ?? 'scan-' + Date.now().toString(36), takenAt: when,
        source: imported ? 'Arboleaf report' : editing?.source ?? 'Entered from report', details });
      if ((imported && takenAt && reviewed) || (editing?.reviewedReport && takenAt)) scan.reviewedReport = true;
      if (scan.skeletalMuscle != null && ((reviewed && (imported || reviewingMuscle)) || editing?.muscleReviewed)) scan.muscleReviewed = true;
      scan.importedAt = editing?.importedAt ?? new Date().toISOString();
      onSave(scan);
    } catch (problem) { setError(problem.message); }
  }

  // Fills the form from a report; every value stays editable and nothing is saved until Save.
  async function readReport(pick = pickAndReadReport) {
    setError('');
    const previousReading = reading;
    const attempt = {};
    request.current = attempt;
    setReading('busy');
    try {
      const result = await pick();
      if (request.current !== attempt) return;
      if (!result) { setReading(previousReading); return; }
      if (editing && !result.ok) throw new Error(result.checks.join(' '));
      if (editing && result.takenAt &&
          (localDayOf(result.takenAt) !== day || (editing.reviewedReport && takenAt &&
            Math.abs(Date.parse(result.takenAt) - Date.parse(takenAt)) >= 60_000))) {
        throw new Error('This report has a different scan date or time. Open that scan or import it as a new one.');
      }
      applyReport(result, Boolean(editing));
    } catch (problem) {
      if (request.current !== attempt) return;
      setReading(previousReading);
      setError(`Couldn't read that file: ${problem.message}`);
    }
  }
  function applyReport(result, replacing = false) {
    setReviewed(false);
    if (!result.ok) {
      setForm({});
      setDay(today);
      setTakenAt(null);
      setDetails({});
      setReading({ file: result.file, checks: result.checks });
      return;
    }
    const next = {};
    for (const [key, value] of Object.entries(result.values)) {
      if (key === 'segmentMuscleInfo' || key === 'segmentFatInfo') continue;
      if (key === 'segmentMuscle' || key === 'segmentFat') {
        for (const [segment, amount] of Object.entries(value)) {
          if (amount != null) next[`${key === 'segmentMuscle' ? 'muscle' : 'fat'}.${segment}`] = String(amount);
        }
      } else if (value != null && fieldOf(key)) next[key] = String(value);
    }
    setForm((current) => replacing ? { ...current, ...next } : next);
    setDetails((current) => Object.fromEntries(['Muscle', 'Fat'].map((kind) => {
      const field = 'segment' + kind + 'Info';
      const info = replacing ? { ...current[field] } : {};
      for (const key of Object.keys(result.values['segment' + kind] ?? {})) delete info[key];
      return [field, { ...info, ...result.values[field] }];
    })));
    if (result.takenAt || !replacing) setTakenAt(result.takenAt);
    if (!replacing) setDay(result.takenAt ? localDayOf(result.takenAt) : today);
    const checks = result.takenAt ? result.checks : [...result.checks, 'Check the scan date. The report reader did not find a timestamp.'];
    setReading({ file: result.file, checks, count: Object.keys(next).length });
  }

  const groups = [...new Set(scanFields.map((field) => field.group))];
  return <Sheet visible={visible} onClose={onClose} title={editing ? 'Edit body scan' : 'Add body scan'} subtitle="Review values against the original report"
    footer={<Button kind="primary" icon="checkmark" onPress={save} disabled={!ready}>Save scan</Button>}>
    {canReadReports ? (reading === 'busy' ? <Notice icon="hourglass-outline" tone={colors.accent}>Reading the report…</Notice>
      : <View style={styles.readRow}>
        <View style={ui.grow}><Button icon="images-outline" onPress={() => readReport(pickAndReadScreenshots)}>Screenshots</Button></View>
        <View style={ui.grow}><Button icon="document-text-outline" onPress={() => readReport(pickAndReadReport)}>{editing ? 'Read PDF again' : 'PDF report'}</Button></View>
      </View>) : null}
    {canReadReports && !reading && !editing ? <T variant="caption">Read the Arboleaf report: pick its In-depth Report screenshots from Photos (up to 6), or its PDF from Files.</T> : null}
    {reading && reading !== 'busy' ? <Notice icon={reading.count ? 'checkmark-circle-outline' : 'alert-circle-outline'}
      tone={colors.review}>
      {[reading.count ? `Filled in ${reading.count} values from ${reading.file}. Check them against the report before saving.` : null,
        ...reading.checks].filter(Boolean).join('\n')}
    </Notice> : null}
    <DateField label="Scan date" value={day} max={today} onChange={(value) => { setDay(value); setTakenAt(null); setReviewed(false); }} />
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
    {(imported && reading.count > 0) || reviewingMuscle ? <Row>
      <T style={ui.grow}>I checked the date and values against the report</T>
      <Switch accessibilityLabel="I checked the date and values against the report" value={reviewed} onValueChange={setReviewed}
        trackColor={{ true: colors.accent, false: colors.border }} />
    </Row> : null}
    {imported && !reading.count ? <Button onPress={() => setReading(null)}>Enter values manually</Button> : null}
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </Sheet>;
}

const styles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.sm },
  cell: { width: '50%', paddingRight: space.sm, gap: 2 },
  readRow: { flexDirection: 'row', gap: space.sm },
  group: { gap: space.sm, padding: space.sm + 4, borderRadius: radius.control, backgroundColor: colors.elevated },
  tabular: { fontVariant: ['tabular-nums'] },
});
