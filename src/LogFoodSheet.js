import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Button, Card, Chip, Empty, Field, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { filterFoods, mealOrder, reuseFood } from './foods';
import { numberOrNull } from './diary';
import { lookupBarcode, scaleProduct } from './barcode';
import { labels, longDay, number, units } from './format';

const meals = mealOrder.slice(0, 4);
const factors = [0.5, 1, 1.5, 2];
const blank = { name: '', amount: '', kcal: '', protein: '', carbs: '', fat: '', fiber: '' };
const factorLabel = (value) => ({ 0.5: '½', 1: '1', 1.5: '1½', 2: '2' }[value] ?? String(value));

function FoodRow({ food, onPress, favorite }) {
  return <Press onPress={() => onPress(food)} label={`${food.name}${food.brand ? ', ' + food.brand : ''}, ${food.kcal == null ? 'calories unknown' : number(food.kcal) + ' calories'}`}
    hint="Choose the serving" style={styles.food}>
    <View style={ui.grow}>
      <T weight="semibold" numberOfLines={2}>{food.name}</T>
      <T variant="caption" numberOfLines={1}>{[food.brand, food.amount].filter(Boolean).join(' · ') || 'No portion recorded'}</T>
    </View>
    {favorite ? <Ionicons name="star" size={16} color={colors.accent} accessibilityLabel="Favorite" /> : null}
    {food.kcal == null ? <T variant="caption">— kcal</T>
      : <T weight="semibold" style={styles.tabular}>{number(food.kcal)}<T variant="caption"> kcal</T></T>}
    <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
  </Press>;
}

// What will be saved, in one row. Unknown values read as "?" in the quiet caption style.
function Preview({ values }) {
  return <Card style={styles.preview}>
    {Object.keys(labels).map((key) => {
      const unknown = values[key] == null || values[key] === '';
      const value = unknown ? null : Number(values[key]);
      return <View key={key} style={styles.previewItem} accessible
        accessibilityLabel={`${labels[key]} ${unknown ? 'not recorded' : (key === 'kcal' ? number(value) + ' calories' : value + ' grams')}`}>
        {unknown ? <T variant="caption" color={colors.review}>?</T>
          : <T weight="semibold" style={styles.tabular} numberOfLines={1}>{key === 'kcal' ? number(value) : Math.round(value * 10) / 10}</T>}
        <T variant="caption" numberOfLines={1}>{key === 'kcal' ? 'kcal' : labels[key]}</T>
      </View>;
    })}
  </Card>;
}

export default function LogFoodSheet({ visible, day, initialMeal, initialMode, initialFood, editing, recents, favorites, makeId, onClose, onSave }) {
  const [mode, setMode] = useState('pick');
  const [meal, setMeal] = useState(initialMeal ?? 'Breakfast');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('recent');
  const [food, setFood] = useState(null);
  const [factor, setFactor] = useState(1);
  const [custom, setCustom] = useState('');
  const [barcode, setBarcode] = useState('');
  const [product, setProduct] = useState(null);
  const [grams, setGrams] = useState('100');
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [permission, askPermission] = useCameraPermissions();
  const scanned = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setMeal(editing?.meal ?? initialMeal ?? 'Breakfast');
    setMode(editing ? 'manual' : initialFood ? 'serving' : initialMode ?? 'pick');
    setForm(editing ? Object.fromEntries(Object.keys(blank).map((key) => [key, String(editing[key] ?? '')])) : blank);
    setQuery(''); setFood(initialFood ?? null); setFactor(1); setCustom(''); setBarcode(''); setProduct(null); setGrams('100');
    setError('');
    if (initialMode === 'scan' && !editing && !initialFood) openCamera();
  }, [visible, editing, initialMeal, initialMode, initialFood]);

  const favoriteKeys = useMemo(() => new Set(favorites.map((item) => item.key)), [favorites]);
  const list = filterFoods(tab === 'favorites' ? favorites : recents, query);

  async function run(task) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  const amount = custom.trim() ? (() => { try { return numberOrNull(custom); } catch { return null; } })() : factor;
  const servingEntry = food && amount > 0 ? reuseFood(food, { id: 'preview', day, meal, factor: amount }) : null;

  function lookup(code) {
    run(async () => {
      setProduct(null);
      const result = await lookupBarcode(code.trim());
      setProduct(result);
      setGrams('100');
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    });
  }

  async function openCamera() {
    const access = permission?.granted ? permission : await askPermission();
    if (!access.granted) {
      setError('Camera access is off. Type the barcode below, or allow the camera in Settings.');
      return;
    }
    scanned.current = false;
    setCamera(true);
  }

  const gramsValue = (() => { try { return numberOrNull(grams); } catch { return null; } })();
  const scaled = product && gramsValue > 0 ? scaleProduct(product, gramsValue) : null;

  function save() {
    run(async () => {
      let entry;
      if (mode === 'serving') {
        if (!servingEntry) throw new Error('Enter a serving amount above zero.');
        entry = { ...servingEntry, id: makeId() };
      } else if (mode === 'scan') {
        if (!product) throw new Error('Look up a barcode first, or enter the food manually.');
        if (!(gramsValue > 0)) throw new Error('Enter the serving weight in grams.');
        entry = { id: makeId(), day, meal, name: product.name, amount: gramsValue + ' g', time: '', source: 'manual',
          barcode: product.barcode, ...(product.brand ? { brand: product.brand } : {}),
          ...Object.fromEntries(Object.entries(scaled).map(([key, value]) => [key, value === '' ? null : Number(value)])) };
      } else {
        const name = form.name.trim();
        if (!name) throw new Error('Enter a food name.');
        const values = Object.fromEntries(Object.keys(labels).map((key) => [key, numberOrNull(form[key])]));
        entry = { ...(editing ?? {}), ...values, id: editing?.id ?? makeId(), day: editing?.day ?? day, meal, name,
          amount: form.amount.trim(), time: editing?.time ?? '', source: 'manual' };
        delete entry.hidden;
      }
      const saved = await onSave(entry, { editing: Boolean(editing) });
      if (saved) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    });
  }

  const title = editing ? 'Edit food' : mode === 'scan' ? 'Scan barcode' : mode === 'manual' ? 'Add food manually'
    : mode === 'serving' ? 'Choose serving' : 'Log food';
  const canSave = mode !== 'pick' && !(mode === 'scan' && !product);
  const back = !editing && mode !== 'pick'
    ? <Button kind="ghost" icon="chevron-back" onPress={() => { setMode('pick'); setError(''); }}>Back</Button> : null;

  return <Sheet visible={visible} onClose={onClose} title={title}
    subtitle={`${meal} · ${longDay(editing?.day ?? day)}`}
    footer={canSave ? <Row>
      {back}
      <View style={ui.grow}>
        <Button kind="primary" icon="checkmark" onPress={save} disabled={busy}>
          {editing ? 'Save changes' : 'Save to ' + meal}
        </Button>
      </View>
    </Row> : back}>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}
      style={styles.chipScroller} accessibilityRole="radiogroup" accessibilityLabel="Meal">
      {meals.map((value) => <Chip key={value} selected={value === meal} onPress={() => setMeal(value)}>{value}</Chip>)}
    </ScrollView>

    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}

    {mode === 'pick' && <>
      <Row style={styles.actions}>
        <View style={ui.grow}><Button icon="barcode-outline" onPress={() => { setMode('scan'); openCamera(); }}>Scan barcode</Button></View>
        <View style={ui.grow}><Button icon="create-outline" onPress={() => setMode('manual')}>Manual</Button></View>
      </Row>
      <Field label="Search your foods" value={query} onChangeText={setQuery} placeholder="Oats, yogurt…"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      <Segmented label="Food list" value={tab} onChange={setTab} options={[
        { value: 'recent', label: 'Recent' },
        { value: 'favorites', label: `Favorites${favorites.length ? ' · ' + favorites.length : ''}` },
      ]} />
      {list.length ? <Card padded={false} style={styles.list}>
        {list.map((item, index) => <View key={item.key}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <FoodRow food={item} favorite={favoriteKeys.has(item.key)} onPress={(picked) => {
            setFood(picked); setFactor(1); setCustom(''); setMode('serving');
          }} />
        </View>)}
      </Card> : <Empty icon={tab === 'favorites' ? 'star-outline' : 'time-outline'}
        title={query ? 'No matching foods' : tab === 'favorites' ? 'No favorites yet' : 'No recent foods yet'}
        body={query ? 'Search covers foods you have logged or saved. Scan or add it manually instead.'
          : tab === 'favorites' ? 'Open any logged food and tap Add to favorites.' : 'Foods you log appear here for one-tap repeats.'} />}
    </>}

    {mode === 'serving' && food && <>
      <View>
        <T variant="title">{food.name}</T>
        <T variant="caption">{[food.brand, food.amount ? 'Serving: ' + food.amount : 'Serving not recorded'].filter(Boolean).join(' · ')}</T>
      </View>
      <T variant="caption" weight="semibold">Servings</T>
      <Row>
        {factors.map((value) => <Chip key={value} selected={!custom.trim() && factor === value} label={`${value} servings`}
          onPress={() => { setFactor(value); setCustom(''); }}>{factorLabel(value)}</Chip>)}
      </Row>
      <Field label="Other amount" value={custom} onChangeText={setCustom} keyboardType="decimal-pad" placeholder="e.g. 0.75" />
      {servingEntry ? <>
        <T variant="caption">{servingEntry.amount ? 'Logs ' + servingEntry.amount : 'Logs ' + amount + ' servings'}</T>
        <Preview values={servingEntry} />
      </> : <Notice tone={colors.danger}>Enter an amount above zero.</Notice>}
    </>}

    {mode === 'scan' && <>
      <Button icon="camera-outline" onPress={openCamera} disabled={busy}>Open camera</Button>
      <Row style={styles.end}>
        <View style={ui.grow}><Field label="Or type the barcode" value={barcode} onChangeText={setBarcode} keyboardType="number-pad"
          placeholder="8–14 digits" returnKeyType="search" onSubmitEditing={() => barcode.trim() && lookup(barcode)} /></View>
        <Button onPress={() => lookup(barcode)} disabled={busy || !barcode.trim()}>Look up</Button>
      </Row>
      {busy && !product ? <T variant="caption">Looking up the product…</T> : null}
      {product && <>
        <View>
          <T variant="title">{product.name}</T>
          <T variant="caption">{[product.brand, product.quantity, product.servingSize && 'serving ' + product.servingSize]
            .filter(Boolean).join(' · ') || 'No brand or package size listed'}</T>
          {product.otherNames.length ? <T variant="caption">Also labeled: {product.otherNames.join(' / ')}</T> : null}
        </View>
        <Field label="Serving weight (g)" value={grams} onChangeText={setGrams} keyboardType="decimal-pad"
          helper="Open Food Facts lists values per 100 g. Check them against the label." />
        {scaled ? <Preview values={scaled} /> : null}
        {product.kcalFromKj ? <Notice icon="swap-horizontal">Calories converted from kilojoules on the label.</Notice> : null}
        {Object.keys(labels).some((key) => product.per100g[key] === undefined)
          ? <Notice>Not listed: {Object.keys(labels).filter((key) => product.per100g[key] === undefined)
            .map((key) => labels[key].toLowerCase()).join(', ')}. They will be saved as unknown.</Notice> : null}
      </>}
      {error && !product ? <Button icon="create-outline" onPress={() => { setForm({ ...blank }); setMode('manual'); setError(''); }}>
        Enter it manually
      </Button> : null}
    </>}

    {mode === 'manual' && <>
      <Field label="Food name" value={form.name} onChangeText={(name) => setForm((previous) => ({ ...previous, name }))} autoCapitalize="sentences" />
      <Field label="Amount" value={form.amount} onChangeText={(value) => setForm((previous) => ({ ...previous, amount: value }))} placeholder="150 g, 1 cup…" />
      <View style={styles.grid}>
        {Object.keys(labels).map((key) => <View key={key} style={styles.cell}>
          <Field label={`${labels[key]} (${units[key]})`} value={form[key]} keyboardType="decimal-pad"
            onChangeText={(value) => setForm((previous) => ({ ...previous, [key]: value }))} placeholder="Unknown" />
        </View>)}
      </View>
      <T variant="caption">Leave a value blank if you don't know it. 0 means a measured zero.</T>
    </>}

    <Modal visible={camera} onRequestClose={() => setCamera(false)} animationType="slide">
      <SafeAreaView style={styles.camera}>
        <CameraView style={ui.grow} barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'itf14'] }}
          onBarcodeScanned={({ data }) => {
            if (scanned.current) return;
            scanned.current = true;
            setCamera(false);
            setBarcode(data);
            lookup(data);
          }} />
        <View style={styles.cameraBar}>
          <T style={ui.grow}>Point at the barcode on the package.</T>
          <Button icon="close" onPress={() => setCamera(false)}>Close</Button>
        </View>
      </SafeAreaView>
    </Modal>
  </Sheet>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', gap: space.sm, paddingHorizontal: 20 },
  chipScroller: { marginHorizontal: -20 },
  actions: { gap: space.sm + 4 },
  list: { overflow: 'hidden' },
  food: { minHeight: 60, paddingHorizontal: space.md, paddingVertical: space.sm + 2, flexDirection: 'row', alignItems: 'center',
    gap: space.sm + 4 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: space.md },
  preview: { flexDirection: 'row', backgroundColor: colors.elevated, paddingVertical: space.md, paddingHorizontal: space.sm + 4 },
  previewItem: { flex: 1, alignItems: 'center', gap: 2 },
  end: { alignItems: 'flex-end' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm + 4 },
  cell: { flexBasis: '46%', flexGrow: 1 },
  camera: { flex: 1, backgroundColor: colors.background },
  cameraBar: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card, backgroundColor: colors.surface },
});
