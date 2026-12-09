import React, { useEffect, useState } from 'react';
import { BackHandler, Image, Keyboard, StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, space } from './theme';
import { Button, Card, Chip, Field, IconButton, Notice, Press, Row, T, styles as ui } from './ui';
import { Screen } from './screens';
import { Sheet } from './components';
import { readGoals } from './foods';
import { labels, units } from './format';
import { scheduleText } from './training';
import { FoodScaleCard } from './FoodScaleCard';
import { scheduleText as doseScheduleText } from './doses';

function SettingRow({ icon, title, body, onPress, disabled }) {
  return <Press onPress={onPress} disabled={disabled} label={title} hint={body} style={styles.settingRow}>
    <Ionicons name={icon} size={22} color={colors.accent} />
    <View style={ui.grow}>
      <T weight="semibold">{title}</T>
      {body ? <T variant="caption">{body}</T> : null}
    </View>
    <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
  </Press>;
}

// Weight and water goals are personal settings, never part of the app's code.
function BodyGoals({ value, onSave }) {
  const [weight, setWeight] = useState('');
  const [date, setDate] = useState('');
  const [water, setWater] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setWeight(value?.weight ? String(value.weight) : '');
    setDate(value?.date ?? '');
    setWater(value?.water ? String(value.water) : '');
  }, [value]);
  const change = (setter) => (text) => { setter(text); setDirty(true); };
  function save() {
    const read = (text) => (text.trim() ? Number(text.replace(',', '.')) : null);
    const goal = { weight: read(weight), date: date.trim() || null, water: read(water) };
    if ([goal.weight, goal.water].some((item) => item !== null && !(item > 0))) return setError('Goals must be positive numbers or left blank.');
    if (goal.date && !/^\d{4}-\d{2}-\d{2}$/.test(goal.date)) return setError('Enter the goal date as YYYY-MM-DD.');
    setError('');
    setDirty(false);
    Keyboard.dismiss();
    onSave(goal);
  }
  return <Card>
    <T weight="semibold">Body goals</T>
    <View style={styles.grid}>
      <View style={styles.cell}><Field label="Goal weight (lb)" value={weight} onChangeText={change(setWeight)} keyboardType="decimal-pad" placeholder="No goal" /></View>
      <View style={styles.cell}><Field label="By date" value={date} onChangeText={change(setDate)} placeholder="YYYY-MM-DD" autoCapitalize="none" /></View>
      <View style={styles.cell}><Field label="Water per day (mL)" value={water} onChangeText={change(setWater)} keyboardType="number-pad" placeholder="No goal" /></View>
    </View>
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
    <Button kind={dirty ? 'primary' : 'secondary'} onPress={save} disabled={!dirty}>{dirty ? 'Save body goals' : 'Body goals saved'}</Button>
  </Card>;
}

// Reminders ring only on this phone, so you can pick which phone nags you.
export function RemindersCard({ choices, routine, doseSchedule, onChange }) {
  const rows = [
    { kind: 'workout', icon: 'barbell-outline', title: 'Workout reminders', body: `${routine.name}: ${scheduleText(routine)}` },
    { kind: 'dose', icon: 'medical-outline', title: 'Dose reminder', body: doseSchedule ? doseScheduleText(doseSchedule) : 'Set a weekly schedule in Progress → Body → Medication', disabled: !doseSchedule },
  ];
  return <Card padded={false}>
    {rows.map((row, index) => <View key={row.kind}>
      {index ? <View style={styles.divider} /> : null}
      <Row style={styles.reminder}>
        <Ionicons name={row.icon} size={22} color={colors.accent} />
        <View style={ui.grow}>
          <T weight="semibold">{row.title}</T>
          <T variant="caption">{row.body}</T>
        </View>
        <Switch value={Boolean(choices[row.kind])} disabled={row.disabled} onValueChange={(on) => onChange(row.kind, on)}
          trackColor={{ true: colors.accent, false: colors.border }} thumbColor="#FFFFFF" accessibilityLabel={row.title} />
      </Row>
    </View>)}
  </Card>;
}

export function SettingsScreen({ goals, onSaveGoals, onImport, onBackup, onRestore, busy, version, bodyGoals, onSaveBodyGoals, health, sync, aiCoach, reminders, imported = 0, initialPage, connectionStatus, savedProducts, glasses }) {
  const [page, setPage] = useState(initialPage ?? null);
  useEffect(() => {
    if (!page) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { setPage(null); return true; });
    return () => subscription.remove();
  }, [page]);
  const pages = [
    { id: 'goals', title: 'Goals', icon: 'flag-outline', body: 'Nutrition, hydration, and target weight' },
    { id: 'connections', title: 'Connections', icon: 'sync-outline', body: connectionStatus },
    { id: 'reminders', title: 'Reminders', icon: 'notifications-outline', body: 'Workouts and medication doses' },
    { id: 'products', title: 'Saved products', icon: 'pricetags-outline', body: 'Edit package nutrition and cooking directions' },
    { id: 'data', title: 'Data & Backup', icon: 'folder-outline', body: 'Cronometer imports, backups, and restore' },
  ];
  const [draft, setDraft] = useState({});
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    setDraft(Object.fromEntries(Object.keys(labels).map((key) => [key, goals[key] == null ? '' : String(goals[key])])));
  }, [goals]);
  function save() {
    try {
      onSaveGoals(readGoals(draft));
      Keyboard.dismiss();
      setError('');
      setSaved(true);
      setDirty(false);
    } catch (problem) {
      setError(problem.message);
    }
  }
  return <Screen key={page ?? 'settings'} title={pages.find((item) => item.id === page)?.title ?? 'Settings'}
    right={page ? <IconButton icon="chevron-back" label="Back to Settings" onPress={() => setPage(null)} /> : null}>
    {!page ? <>
      <Card padded={false}>{pages.map((item, index) => <View key={item.id}>
        {index ? <View style={styles.divider} /> : null}
        <SettingRow icon={item.icon} title={item.title} body={item.body} onPress={() => setPage(item.id)} />
      </View>)}</Card>
      <T variant="caption" style={ui.center}>NutriJournal {version}</T>
    </> : null}
    {page === 'goals' ? <>
    <Card>
      <T weight="semibold">Daily goals</T>
      <T variant="caption">Leave a goal blank to track without one. Goals stay on this phone and in your backups.</T>
      <View style={styles.grid}>
        {['kcal', 'protein', 'fiber', 'carbs', 'fat'].map((key) => <View key={key} style={styles.cell}>
          <Field label={`${labels[key]} (${units[key]})`} value={draft[key] ?? ''} keyboardType="decimal-pad" placeholder="No goal"
            onChangeText={(value) => { setDraft((previous) => ({ ...previous, [key]: value })); setSaved(false); setDirty(true); }} />
        </View>)}
      </View>
      {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
      <Button kind={dirty ? 'primary' : 'secondary'} icon={saved && !dirty ? 'checkmark' : undefined} onPress={save} disabled={!dirty}>
        {saved && !dirty ? 'Goals saved' : 'Save goals'}
      </Button>
    </Card>
    <BodyGoals value={bodyGoals} onSave={onSaveBodyGoals} />
    </> : null}
    {page === 'data' ? <>
    <Card padded={false}>
      {imported ? <View style={styles.moved}>
        <Notice icon="checkmark-circle-outline" tone={colors.accent}>
          {`${imported.toLocaleString()} entries came over from Cronometer. If your history looks complete, the move is done: log new food here, and you can cancel Cronometer whenever you like. Importing again never duplicates entries.`}
        </Notice>
      </View> : null}
      <SettingRow icon="cloud-download-outline" title={imported ? 'Import more from Cronometer' : 'Move from Cronometer'}
        body={imported ? 'Only for anything still missing. Overlaps are shown before saving.' : 'One-time move: export Servings or Daily Nutrition as CSV in Cronometer, then pick the file. Review overlaps before anything is saved.'}
        onPress={onImport} disabled={busy} />
      <View style={styles.divider} />
      <SettingRow icon="save-outline" title="Save backup"
        body="Phone backups don't include this diary. Save the file to Files or Drive." onPress={onBackup} disabled={busy} />
      <View style={styles.divider} />
      <SettingRow icon="refresh-outline" title="Restore backup"
        body="Merges a backup into this diary. Nothing here is deleted except entries removed in the backup." onPress={onRestore} disabled={busy} />
    </Card>
    <View style={styles.about}>
      <Image source={require('../assets/wordmark.png')} style={styles.wordmark} resizeMode="contain"
        accessibilityLabel="NutriJournal" />
      <T variant="caption" style={ui.center}>Version {version} · Your diary is stored on this phone. Barcode lookups and product searches send only the barcode or search words to Open Food Facts.</T>
      <T variant="caption" style={ui.center}>Food data: Canadian Nutrient File 2015, Health Canada (Open Government Licence – Canada) · USDA FoodData Central SR Legacy (public domain) · Open Food Facts (Open Database License).</T>
    </View>
    </> : null}
    {page === 'products' ? savedProducts : null}
    {page === 'reminders' ? reminders : null}
    {page === 'connections' ? <>{sync}{health}<FoodScaleCard />{glasses}{aiCoach}</> : null}
  </Screen>;
}

export function ImportReview({ visible, parsed, plan, selected, onToggle, onCancel, onConfirm, busy }) {
  if (!plan) return null;
  const days = parsed.items.map((item) => item.day).sort();
  const range = days.length ? (days[0] === days[days.length - 1] ? days[0] : `${days[0]} to ${days[days.length - 1]}`) : 'no valid dates';
  const stats = [['New', plan.additions.length], ['Updates', plan.updates.length], ['Already in', plan.unchanged],
    ['Review', plan.review.length], ['Invalid', parsed.skipped]];
  const chosen = plan.review.filter(({ item, canAdd }) => canAdd && selected[item.id]).length;
  const total = plan.additions.length + plan.updates.length + chosen;
  return <Sheet visible={visible} onClose={onCancel} title="Review import"
    subtitle={`${parsed.summary ? 'Daily Nutrition' : 'Servings'} export · ${range}`}
    footer={<Row>
      <Button onPress={onCancel}>Cancel</Button>
      <View style={ui.grow}><Button kind="primary" icon="checkmark" onPress={onConfirm} disabled={busy || !total}>
        {total ? `Save ${total} ${total === 1 ? 'entry' : 'entries'}` : 'Nothing to save'}
      </Button></View>
    </Row>}>
    <View style={styles.stats}>
      {stats.map(([label, value]) => <View key={label} style={styles.stat}>
        <T variant="title" style={styles.tabular} color={label === 'Review' && value ? colors.review : colors.text}>{value}</T>
        <T variant="caption">{label}</T>
      </View>)}
    </View>
    {parsed.summary ? <Notice icon="information-circle-outline" tone={colors.secondary}>
      A daily total covers a whole date, so it is never added on dates that already have foods.</Notice> : null}
    {plan.additions.some((item) => item.kcal == null)
      ? <Notice>Some servings have no calorie data in this export. They will count as missing, not zero.</Notice> : null}
    {plan.review.length ? <T weight="semibold">Possible duplicates</T> : null}
    {plan.review.map(({ item, reason, canAdd }) => <Card key={item.id} style={styles.review}>
      <T weight="semibold">{item.name}</T>
      <T variant="caption">{[item.day, item.meal, item.time, item.amount].filter(Boolean).join(' · ')}</T>
      <Notice>{reason}</Notice>
      {canAdd ? <Row>
        <Chip selected={!selected[item.id]} onPress={() => selected[item.id] && onToggle(item.id)}>Skip</Chip>
        <Chip selected={Boolean(selected[item.id])} onPress={() => !selected[item.id] && onToggle(item.id)}>Keep both</Chip>
      </Row> : <T variant="caption">Skipped to avoid counting this date twice.</T>}
    </Card>)}
  </Sheet>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm + 4 },
  cell: { flexBasis: '46%', flexGrow: 1 },
  settingRow: { minHeight: 64, paddingHorizontal: space.md, paddingVertical: space.sm + 4, flexDirection: 'row',
    alignItems: 'center', gap: space.md },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 54 },
  moved: { padding: space.md, paddingBottom: 0 },
  reminder: { paddingHorizontal: space.md, paddingVertical: space.sm + 4, minHeight: 64 },
  about: { alignItems: 'center', gap: space.sm, paddingVertical: space.md },
  wordmark: { width: 228, height: 60 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: { flexGrow: 1, minWidth: 64, padding: space.sm + 4, borderRadius: 14, backgroundColor: colors.elevated },
  review: { backgroundColor: colors.elevated, gap: space.sm },
});
