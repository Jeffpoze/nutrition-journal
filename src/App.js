import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { getDocumentAsync } from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { randomUUID } from 'expo-crypto';
import { importPlan, localDay, numberOrNull, overlaps, parseCronometer, validDay } from './diary';
import { hideEntry, initialize, putEntry, readEntries, schemaVersion } from './storage';
import { buildBackup, readBackup, restorePlan } from './backup';
import { lookupBarcode, scaleProduct } from './barcode';

// Evergreen palette: see docs/DESIGN.md. Lime marks the main action and selection only.
const colors = {
  background: '#111B16', surface: '#192820', elevated: '#22352A', border: '#3B5245',
  text: '#F0F6EE', secondary: '#B9C8BE', placeholder: '#8D9C91', accent: '#C6F78C', review: '#F2C477',
};
const labels = { kcal: 'Calories', protein: 'Protein', carbs: 'Carbs', fat: 'Fat', fiber: 'Fiber' };
const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snacks', 'Uncategorized'];
const blank = { name: '', amount: '', kcal: '', protein: '', carbs: '', fat: '', fiber: '' };
const round = (number) => Math.round(number * 10) / 10;
const appVersion = require('../app.json').expo.version;
const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

function Action({ children, onPress, primary = false, disabled = false, label }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled, selected: primary }} disabled={disabled} onPress={onPress}
    style={[styles.action, primary && styles.primary, disabled && styles.disabled]}>
    <Text style={[styles.actionText, primary && styles.primaryText]}>{children}</Text>
  </Pressable>;
}

function Field({ label, ...props }) {
  return <View style={styles.field}>
    <Text style={styles.muted}>{label}</Text>
    <TextInput accessibilityLabel={label} placeholderTextColor={colors.placeholder}
      style={styles.input} {...props} />
  </View>;
}

function Journal() {
  const db = useSQLiteContext();
  const [page, setPage] = useState('journal');
  const [date, setDate] = useState(localDay);
  const [dayInput, setDayInput] = useState(date);
  const [entries, setEntries] = useState([]);
  const [form, setForm] = useState(blank);
  const [meal, setMeal] = useState(meals[0]);
  const [editing, setEditing] = useState(null);
  const [permission, askPermission] = useCameraPermissions();
  const [camera, setCamera] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [product, setProduct] = useState(null);
  const [grams, setGrams] = useState('100');
  const [parsed, setParsed] = useState(null);
  const [plan, setPlan] = useState(null);
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    let active = true;
    readEntries(db, date).then((items) => {
      if (active) setEntries(items.filter((item) => !item.hidden));
    }).catch(() => { if (active) Alert.alert('Could not read the journal'); });
    return () => { active = false; };
  }, [db, date]);

  async function run(operation) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await operation();
    } catch (error) {
      Alert.alert('Nutrition Journal', error.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function refresh() {
    setEntries((await readEntries(db, date)).filter((item) => !item.hidden));
  }

  function changeDay(day) {
    if (!validDay(day)) {
      setDayInput(date);
      Alert.alert('Enter a date in YYYY-MM-DD format.');
      return;
    }
    if (day !== date) setEntries([]);
    setDate(day);
    setDayInput(day);
  }

  function stepDay(delta) {
    const next = new Date(date + 'T12:00:00Z');
    next.setUTCDate(next.getUTCDate() + delta);
    changeDay(next.toISOString().slice(0, 10));
  }

  function openFood(item = null) {
    setEditing(item?.id ?? null);
    setForm(item ? Object.fromEntries(Object.keys(blank).map((key) => [key, String(item[key] ?? '')])) : blank);
    setMeal(item?.meal ?? meals[0]);
    setBarcode('');
    setProduct(null);
    setGrams('100');
    setPage('food');
  }

  function saveFood(allowSimilar = false) {
    run(async () => {
      if (product && !editing && !numberOrNull(grams)) throw new Error('Enter a positive serving weight.');
      const name = form.name.trim();
      if (!name) throw new Error('Enter a food name.');
      const nutrition = Object.fromEntries(Object.keys(labels).map((key) => [key, numberOrNull(form[key])]));
      const previous = editing ? entries.find((item) => item.id === editing) : null;
      const entry = { ...nutrition, id: editing ?? randomUUID(), name, day: date, meal,
        amount: form.amount.trim(), time: '', source: 'manual',
        ...(product ? { barcode: product.barcode, brand: product.brand } : {}),
        ...(previous?.barcode ? { barcode: previous.barcode, brand: previous.brand } : {}) };
      const current = (await readEntries(db, date)).filter((item) => !item.hidden && item.id !== editing);
      if (current.some((item) => item.source === 'summary')) {
        throw new Error('Remove the Cronometer daily total before logging foods for this date.');
      }
      if (!allowSimilar && current.some((item) => overlaps(item, entry))) {
        Alert.alert('Similar food already logged', 'Add this as a separate serving?', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Add serving', onPress: () => saveFood(true) },
        ]);
        return;
      }
      await putEntry(db, entry);
      await refresh();
      setPage('journal');
    });
  }

  function remove(item) {
    Alert.alert('Remove entry?', item.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run(async () => {
        await hideEntry(db, item.id);
        await refresh();
      }) },
    ]);
  }

  function findProduct(code) {
    setCamera(false);
    setBarcode(code);
    setProduct(null);
    run(async () => {
      const result = await lookupBarcode(code);
      setProduct(result);
      setGrams('100');
      setForm({ ...blank, name: result.name, amount: '100 g', ...scaleProduct(result, 100) });
    });
  }

  function updateGrams(value) {
    setGrams(value);
    try {
      const quantity = numberOrNull(value);
      if (!quantity) throw new Error();
      setForm((previous) => ({ ...previous, amount: quantity + ' g', ...scaleProduct(product, quantity) }));
    } catch {
      setForm((previous) => ({ ...previous, ...Object.fromEntries(Object.keys(labels).map((key) => [key, ''])), amount: '' }));
    }
  }

  // Reads a picked file, then deletes the app's cached copy. Returns null if canceled.
  async function pickText(kind) {
    const result = await getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled) return null;
    const asset = result.assets[0];
    const file = new File(asset.uri);
    try {
      if ((asset.size ?? file.size) > 15_000_000) throw new Error('Choose a ' + kind + ' smaller than 15 MB.');
      return await file.text();
    } finally {
      if (file.exists) file.delete();
    }
  }

  function chooseImport() {
    run(async () => {
      const source = await pickText('CSV');
      if (source === null) return;
      const data = parseCronometer(source);
      setParsed(data);
      setPlan(importPlan(data.items, await readEntries(db)));
      setSelected({});
      setPage('import');
    });
  }

  function exportBackup() {
    run(async () => {
      if (!(await isAvailableAsync())) throw new Error('Sharing is unavailable on this device.');
      const entries = await readEntries(db);
      const file = new File(Paths.cache, 'nutrition-journal-backup-' + localDay() + '.json');
      if (file.exists) file.delete();
      file.create();
      await file.write(buildBackup(entries, { appVersion, schemaVersion }));
      // The copy stays in the app's private cache until the next backup replaces it,
      // because some share targets read the file after the share sheet closes.
      await shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Save diary backup' });
    });
  }

  function chooseRestore() {
    run(async () => {
      const source = await pickText('backup');
      if (source === null) return;
      const backup = readBackup(source);
      const preview = restorePlan(backup, await readEntries(db));
      const lines = [
        plural(preview.add.filter((entry) => !entry.hidden).length, 'entry') + ' to add',
        plural(preview.hide.length, 'entry') + ' removed in the backup',
        plural(preview.unchanged, 'entry') + ' already on this phone (kept as is)',
      ];
      if (preview.conflicts.length) lines.push(plural(preview.conflicts.length, 'entry') + ' skipped: daily total and foods on the same date');
      Alert.alert('Restore backup from ' + (backup.exportedAt ?? '').slice(0, 10) + '?', lines.join('\n') +
        '\n\nNothing on this phone is deleted except entries removed in the backup.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', onPress: () => run(async () => {
          let result;
          await db.withExclusiveTransactionAsync(async (transaction) => {
            result = restorePlan(backup, await readEntries(transaction));
            for (const entry of result.add) await putEntry(transaction, entry);
            for (const entry of result.hide) await hideEntry(transaction, entry.id);
          });
          await refresh();
          Alert.alert('Restore complete', plural(result.add.filter((entry) => !entry.hidden).length, 'entry') + ' added, '
            + plural(result.hide.length, 'entry') + ' removed.');
        }) },
      ]);
    });
  }

  function finishImport() {
    run(async () => {
      let saved = 0;
      await db.withExclusiveTransactionAsync(async (transaction) => {
        const latest = importPlan(parsed.items, await readEntries(transaction));
        const items = [...latest.additions, ...latest.updates,
          ...latest.review.filter(({ item, canAdd }) => canAdd && selected[item.id]).map(({ item }) => item)];
        for (const item of items) await putEntry(transaction, item);
        saved = items.length;
      });
      await refresh();
      setPage('journal');
      Alert.alert('Import complete', saved + ' entries saved or updated.');
    });
  }

  const totals = Object.keys(labels).map((key) => {
    const values = entries.map((item) => item[key]).filter((value) => value != null);
    return [key, values.length ? round(values.reduce((total, value) => total + value, 0)) : '—'];
  });
  const missing = Object.keys(labels)
    .map((key) => [key, entries.filter((item) => item[key] == null).length])
    .filter(([, count]) => count > 0);
  return <SafeAreaView style={styles.safe}>
    <StatusBar barStyle="light-content" />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.screen}>
      <Text style={styles.title}>{page === 'journal' ? 'Nutrition Journal' : page === 'food' ? 'Log food' : 'Review import'}</Text>
      {busy && <ActivityIndicator color={colors.accent} accessibilityLabel="Working" />}
      {page === 'journal' && <>
        <View style={styles.row}>
          <Action label="Previous day" onPress={() => stepDay(-1)} disabled={busy}>‹</Action>
          <View style={styles.grow}><Field label="Diary date" value={dayInput} onChangeText={setDayInput}
            onSubmitEditing={() => changeDay(dayInput)} editable={!busy} /></View>
          <Action label="Next day" onPress={() => stepDay(1)} disabled={busy}>›</Action>
        </View>
        <View style={styles.card}>
          <Text style={styles.muted}>Calories logged</Text>
          <Text style={styles.total}>{totals[0][1]} <Text style={styles.muted}>kcal</Text></Text>
          <View style={styles.metrics}>
            {totals.slice(1).map(([key, value]) => <View key={key}>
              <Text style={styles.entry}>{value}{value !== '—' && ' g'}</Text>
              <Text style={styles.muted}>{labels[key]}</Text>
            </View>)}
          </View>
          {missing.length > 0 && <Text style={styles.warn}>
            Partial totals. Missing {missing.map(([key, count]) => labels[key].toLowerCase() + ' in '
              + count + ' of ' + plural(entries.length, 'entry')).join(', ')}.
          </Text>}
        </View>
        <View style={styles.row}>
          <Action primary onPress={() => openFood()} disabled={busy}>Log food</Action>
          <Action onPress={chooseImport} disabled={busy}>Import Cronometer</Action>
        </View>
        {!entries.length && <Text style={styles.muted}>No food logged for this date.</Text>}
        {entries.map((item) => <View key={item.id} style={styles.card}>
          <Text style={styles.entry}>{item.name}</Text>
          <Text style={styles.muted}>{[item.brand, item.meal, item.time, item.amount,
            item.kcal == null ? null : round(item.kcal) + ' kcal',
            item.source === 'manual' ? null : 'Cronometer'].filter(Boolean).join(' · ')}</Text>
          <View style={styles.row}>
            {item.source === 'manual' && <Action disabled={busy} onPress={() => openFood(item)}>Edit</Action>}
            <Action disabled={busy} onPress={() => remove(item)}>Remove</Action>
          </View>
        </View>)}
        <View style={styles.card}>
          <Text style={styles.entry}>Backup</Text>
          <Text style={styles.muted}>Phone backups don't include this diary. Save a backup file somewhere you trust, such as Files or Drive. It contains your food entries.</Text>
          <View style={styles.row}>
            <Action disabled={busy} onPress={exportBackup}>Save backup</Action>
            <Action disabled={busy} onPress={chooseRestore}>Restore backup</Action>
          </View>
          <Text style={styles.muted}>Version {appVersion}</Text>
        </View>
      </>}
      {page === 'food' && <>
        <Text style={styles.muted}>{date}</Text>
        {!editing && <View style={styles.card}>
          <Field label="Barcode" value={barcode} onChangeText={setBarcode} keyboardType="number-pad" />
          <View style={styles.row}>
            <Action disabled={busy} onPress={() => run(async () => {
              const access = permission?.granted ? permission : await askPermission();
              if (!access.granted) throw new Error('Enable camera permission or enter the barcode manually.');
              setCamera(true);
            })}>Scan barcode</Action>
            <Action disabled={busy || !barcode.trim()} onPress={() => findProduct(barcode.trim())}>Look up</Action>
          </View>
          {product && <><Text style={styles.entry}>{product.name}</Text>
            <Text style={styles.muted}>{[product.brand, product.quantity,
              product.servingSize && 'serving ' + product.servingSize].filter(Boolean).join(' · ') || 'No brand or package size listed'}</Text>
            {product.otherNames.length > 0 && <Text style={styles.muted}>Also labeled: {product.otherNames.join(' / ')}</Text>}
            <Text style={styles.muted}>Open Food Facts · Values per 100 g · Check the package label</Text>
            {product.kcalFromKj && <Text style={styles.warn}>Calories converted from kilojoules on the label.</Text>}
            {Object.keys(labels).some((key) => product.per100g[key] === undefined) &&
              <Text style={styles.warn}>Missing: {Object.keys(labels).filter((key) => product.per100g[key] === undefined)
                .map((key) => labels[key].toLowerCase()).join(', ')}. Add them from the label or leave blank.</Text>}
            <Field label="Serving weight (g)" keyboardType="decimal-pad" value={grams} onChangeText={updateGrams} /></>}
        </View>}
        <Text style={styles.muted}>Meal</Text>
        <View style={styles.wrap}>
          {meals.map((value) => <Action key={value} primary={value === meal} onPress={() => setMeal(value)}>{value}</Action>)}
        </View>
        <Field label="Food name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} />
        <Field label="Amount" value={form.amount} onChangeText={(amount) => setForm({ ...form, amount })} />
        <View style={styles.wrap}>
          {Object.entries(labels).map(([key, label]) => <View key={key} style={styles.nutrient}>
            <Field label={label + (key === 'kcal' ? ' (kcal)' : ' (g)')} value={form[key]}
              onChangeText={(value) => setForm({ ...form, [key]: value })} keyboardType="decimal-pad" />
          </View>)}
        </View>
        <View style={styles.row}>
          <Action primary disabled={busy} onPress={() => saveFood()}>Save food</Action>
          <Action disabled={busy} onPress={() => setPage('journal')}>Cancel</Action>
        </View>
      </>}
      {page === 'import' && <>
        <Text style={styles.muted}>{plan.additions.length} new · {plan.updates.length} updates · {plan.unchanged} already imported · {parsed.skipped} invalid rows</Text>
        {parsed.summary && <Text style={styles.muted}>Daily totals cover the entire date. Dates with existing entries are skipped.</Text>}
        {plan.additions.some((item) => item.kcal == null) &&
          <Text style={styles.muted}>Some servings have no calorie data in this export.</Text>}
        {plan.review.map(({ item, reason, canAdd }) => <View key={item.id} style={styles.card}>
          <Text style={styles.entry}>{item.name}</Text>
          <Text style={styles.muted}>{[item.day, item.meal, item.time, item.amount, reason].filter(Boolean).join(' · ')}</Text>
          {canAdd && <Action primary={Boolean(selected[item.id])} onPress={() =>
            setSelected({ ...selected, [item.id]: !selected[item.id] })}>
            {selected[item.id] ? 'Separate serving selected' : 'Include as separate serving'}
          </Action>}
        </View>)}
        <View style={styles.row}>
          <Action primary disabled={busy} onPress={finishImport}>Confirm import</Action>
          <Action disabled={busy} onPress={() => setPage('journal')}>Cancel</Action>
        </View>
      </>}
    </ScrollView>
    <Modal visible={camera} onRequestClose={() => setCamera(false)} animationType="slide">
      <SafeAreaView style={styles.safe}>
        {camera && <CameraView style={styles.grow} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'itf14'] }}
          onBarcodeScanned={lock.current ? undefined : ({ data }) => findProduct(data)} />}
        <Action onPress={() => setCamera(false)}>Close scanner</Action>
      </SafeAreaView>
    </Modal>
  </SafeAreaView>;
}

export default function App() {
  return <SafeAreaProvider>
    <SQLiteProvider databaseName="nutrition-journal.db" onInit={initialize}
      onError={(error) => Alert.alert('Could not open the journal', error.message)}>
      <Journal />
    </SQLiteProvider>
  </SafeAreaProvider>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  screen: { padding: 20, gap: 16, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1.2 },
  total: { color: colors.text, fontSize: 46, fontWeight: '800', fontVariant: ['tabular-nums'] },
  card: { padding: 16, gap: 10, borderRadius: 18, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
  entry: { color: colors.text, fontWeight: '700', fontSize: 16 },
  muted: { color: colors.secondary, fontSize: 14 },
  warn: { color: colors.review, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  metrics: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 },
  grow: { flex: 1 },
  nutrient: { flexBasis: '47%', flexGrow: 1 },
  action: { minHeight: 48, minWidth: 48, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 13,
    backgroundColor: colors.elevated },
  primary: { backgroundColor: colors.accent },
  actionText: { color: colors.text, fontWeight: '700', textAlign: 'center' },
  primaryText: { color: colors.background },
  disabled: { opacity: 0.45 },
  field: { gap: 5 },
  input: { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, borderRadius: 12,
    padding: 12, minHeight: 48, color: colors.text, fontSize: 16 },
});
