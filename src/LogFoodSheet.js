import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { colors, radius, space } from './theme';
import { Button, Card, Chip, Empty, Field, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { Sheet } from './components';
import { ScaleWeigh } from './ScaleWeigh';
import { gramsIn } from './kitchenScale';
import { filterFoods, logMeal, mealOrder, mealTotals, reuseFood } from './foods';
import { numberOrNull } from './diary';
import { scaleProduct, productUnit, productValues, servingQuantity, measure } from './barcode';
import { findPackage } from './packageLabels';
import PackageLabelEditor from './PackageLabelEditor';
import Scanner from './Scanner';
import { FoodIcon } from './ItemIcons';
import { searchGeneric, searchPackaged } from './foodSearch';
import { labels, longDay, number, units } from './format';

const meals = mealOrder.slice(0, 4);
const factors = [0.5, 1, 1.5, 2];
const blank = { name: '', amount: '', kcal: '', protein: '', carbs: '', fat: '', fiber: '' };
const factorLabel = (value) => ({ 0.5: '½', 1: '1', 1.5: '1½', 2: '2' }[value] ?? String(value));
const gramInput = (food) => {
  const weight = gramsIn(food?.amount);
  return weight > 0 ? String(Number(weight.toFixed(2))) : '';
};

// A scale button beside a food: opens it and connects to the food scale straight away.
function WeighButton({ name, onPress }) {
  if (!onPress) return null;
  return <Press onPress={onPress} label={`Weigh ${name} on the food scale`} style={styles.weigh}>
    <Ionicons name="scale-outline" size={20} color={colors.accent} />
  </Press>;
}

function FoodRow({ food, onPress, favorite, onWeigh }) {
  return <View style={styles.rowWrap}><Press onPress={() => onPress(food)} label={`${food.name}${food.brand ? ', ' + food.brand : ''}, ${food.kcal == null ? 'calories unknown' : number(food.kcal) + ' calories'}`}
    hint="Choose the serving" style={styles.food}>
    <FoodIcon name={food.name} brand={food.brand} />
    <View style={ui.grow}>
      <T weight="semibold" numberOfLines={2}>{food.name}</T>
      <T variant="caption" numberOfLines={1}>{[food.brand, food.amount].filter(Boolean).join(' · ') || 'No portion recorded'}</T>
    </View>
    {favorite ? <Ionicons name="star" size={16} color={colors.accent} accessibilityLabel="Favorite" /> : null}
    {food.kcal == null ? <T variant="caption">— kcal</T>
      : <T weight="semibold" style={styles.tabular}>{number(food.kcal)}<T variant="caption"> kcal</T></T>}
    <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
  </Press>
  <WeighButton name={food.name} onPress={onWeigh && gramsIn(food.amount) ? () => onWeigh(food) : null} /></View>;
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

function Section({ title, note, children }) {
  return <View style={styles.section}>
    <Row>
      <T variant="caption" weight="semibold" style={styles.sectionTitle}>{title.toUpperCase()}</T>
      {note ? <T variant="caption" style={ui.grow} numberOfLines={1}>{note}</T> : null}
    </Row>
    <Card padded={false} style={styles.list}>{children}</Card>
  </View>;
}

// A search result before any portion is chosen: calories per 100 g, and the brand or package size.
function ResultRow({ item, onPress, onWeigh }) {
  const kcal = item.per100g.kcal;
  return <View style={styles.rowWrap}><Press onPress={() => onPress(item)} label={`${item.name}${item.brand ? ', ' + item.brand : ''}`} hint="Choose the serving" style={styles.food}>
    <FoodIcon name={item.name} brand={item.brand} />
    <View style={ui.grow}>
      <T weight="semibold" numberOfLines={2}>{item.name}</T>
      <T variant="caption" numberOfLines={1}>{[item.brand, item.quantity, item.servings?.[0]?.label].filter(Boolean).join(' · ') || `Per 100 ${productUnit(item)}`}</T>
    </View>
    {kcal == null ? <T variant="caption">— kcal</T>
      : <T style={styles.tabular} weight="semibold">{number(kcal)}<T variant="caption">{' kcal/100 g'}</T></T>}
  </Press>
  <WeighButton name={item.name} onPress={onWeigh ? () => onWeigh(item) : null} /></View>;
}

// A saved meal in the list: its name, what's in it and its calories.
function MealRow({ saved, onPress }) {
  const kcal = mealTotals(saved).kcal;
  return <Press onPress={() => onPress(saved)} label={`${saved.name}, ${saved.items.length} foods`} hint="Choose the serving" style={styles.food}>
    <View style={styles.mealBadge}><Ionicons name="restaurant-outline" size={18} color={colors.accent} /></View>
    <View style={ui.grow}>
      <T weight="semibold" numberOfLines={1}>{saved.name}</T>
      <T variant="caption" numberOfLines={2}>{saved.items.map((item) => item.name).join(' · ')}</T>
    </View>
    {kcal.value == null ? <T variant="caption">— kcal</T>
      : <T weight="semibold" style={styles.tabular}>{number(kcal.value)}<T variant="caption">{kcal.missing ? ' kcal+' : ' kcal'}</T></T>}
    <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
  </Press>;
}

export default function LogFoodSheet({ visible, day, today, initialMeal, initialMode, initialFood, editing, recents, favorites, savedMeals = [],
  makeId, onClose, onSave, onSaveMany, onDeleteMeal, packageSettings, onRememberPackage }) {
  const [mode, setMode] = useState('pick');
  const [meal, setMeal] = useState(initialMeal ?? 'Breakfast');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('recent');
  const [food, setFood] = useState(null);
  const [saved, setSaved] = useState(null);
  // Set when a food was opened from its scale button, so the scale connects right away.
  const [weighNow, setWeighNow] = useState(false);
  const [factor, setFactor] = useState(1);
  const [repeatWeight, setRepeatWeight] = useState('');
  const [custom, setCustom] = useState('');
  const [barcode, setBarcode] = useState('');
  const [product, setProduct] = useState(null);
  const [grams, setGrams] = useState('100');
  const [portion, setPortion] = useState(null);
  const [count, setCount] = useState(1);
  const [packaged, setPackaged] = useState({ query: '', items: [], loading: false, error: '' });
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [usePantry, setUsePantry] = useState(false);
  const [camera, setCamera] = useState(false);
  const [permission, askPermission] = useCameraPermissions();
  const scanned = useRef(false);
  const pending = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setMeal(editing?.meal ?? initialMeal ?? 'Breakfast');
    setUsePantry(editing ? Boolean(editing.pantryUsage) : true);
    setMode(editing ? 'manual' : initialFood ? 'serving' : initialMode ?? 'pick');
    setForm(editing ? Object.fromEntries(Object.keys(blank).map((key) => [key, String(editing[key] ?? '')])) : blank);
    setWeighNow(false); setQuery(''); setFood(initialFood ?? null); setRepeatWeight(gramInput(initialFood)); setFactor(1); setCustom(''); setBarcode(''); setProduct(null); setGrams('100');
    setPortion(null); setCount(1); setPackaged({ query: '', items: [], loading: false, error: '' });
    setError('');
  }, [visible, editing, initialMeal, initialMode, initialFood, day, today]);

  const favoriteKeys = useMemo(() => new Set(favorites.map((item) => item.key)), [favorites]);
  const list = filterFoods(tab === 'favorites' ? favorites : recents, query);
  const searching = mode === 'pick' && query.trim().length > 0;
  // Your own foods first, then common foods (offline), then packaged products (online).
  const mine = useMemo(() => {
    if (!searching) return [];
    const seen = new Set();
    return filterFoods([...favorites, ...recents], query).filter((item) => !seen.has(item.key) && seen.add(item.key)).slice(0, 4);
  }, [searching, query, favorites, recents]);
  const generic = useMemo(() => (searching ? searchGeneric(query) : []), [searching, query]);

  // Product search waits for a pause in typing and cancels stale requests.
  useEffect(() => {
    const text = query.trim();
    if (!searching || text.length < 3) {
      setPackaged({ query: text, items: [], loading: false, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setPackaged((previous) => ({ ...previous, loading: true, error: '' }));
    const timer = setTimeout(() => {
      searchPackaged(text, { signal: controller.signal })
        .then((items) => setPackaged({ query: text, items, loading: false, error: '' }))
        .catch((problem) => {
          if (problem?.name !== 'AbortError') setPackaged({ query: text, items: [], loading: false, error: problem.message });
        });
    }, 650);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [searching, query]);

  function pickProduct(candidate, weigh = false) {
    setWeighNow(weigh);
    setProduct(candidate);
    setPortion(candidate.servings?.length ? 0 : null);
    setCount(1);
    setGrams('100');
    setError('');
    setMode('product');
  }

  function openFood(picked, weigh = false) {
    setWeighNow(weigh); setFood(picked); setRepeatWeight(gramInput(picked)); setFactor(1); setCustom(''); setMode('serving');
  }

  async function run(task) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const amount = custom.trim() ? (() => { try { return numberOrNull(custom); } catch { return null; } })() : factor;
  const baseWeight = gramsIn(food?.amount);
  const repeatGrams = (() => { try { return numberOrNull(repeatWeight); } catch { return null; } })();
  const servingEntry = food && (baseWeight ? repeatGrams > 0 : amount > 0)
    ? reuseFood(food, { id: 'preview', day, meal, factor: baseWeight ? 1 : amount, weightGrams: baseWeight && repeatGrams !== baseWeight ? repeatGrams : undefined })
    : null;

  function applyProduct(next) {
    setProduct(next);
    setPortion(next.servings.length ? 0 : null);
    setCount(1);
    setGrams('100');
  }

  function lookup(code) {
    run(async () => {
      setProduct(null);
      applyProduct(await findPackage(code, packageSettings));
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

  const typedGrams = (() => { try { return numberOrNull(grams); } catch { return null; } })();
  const serving = product && portion != null ? product.servings[portion] : null;
  const servingUnit = productUnit(product);
  const quantityValue = serving ? Math.round(servingQuantity(serving) * count * 1000) / 1000 : typedGrams;
  const scaled = product && quantityValue > 0 ? scaleProduct(product, quantityValue) : null;
  const quantityText = measure(quantityValue, servingUnit);
  const portionText = serving && servingUnit === 'g'
    ? `${count === 1 ? '' : factorLabel(count) + ' × '}${serving.label} (${quantityText})` : quantityText;

  function save() {
    run(async () => {
      let entry;
      if (mode === 'meal') {
        if (!(amount > 0)) throw new Error('Enter a serving amount above zero.');
        const done = await onSaveMany(logMeal(saved, { day, meal, factor: amount, makeId }), saved.name, usePantry);
        if (done) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        return;
      }
      if (mode === 'serving') {
        if (!servingEntry) throw new Error('Enter a serving amount above zero.');
        entry = { ...servingEntry, id: makeId() };
      } else if (mode === 'scan' || mode === 'product') {
        if (!product) throw new Error('Look up a barcode first, or enter the food manually.');
        if (!(quantityValue > 0)) throw new Error('Enter a serving amount above zero.');
        // The entry keeps the values used now and where they came from; a later database change never rewrites it.
        entry = { id: makeId(), day, meal, name: product.name, amount: portionText, time: '', source: 'manual',
          ...(product.barcode ? { barcode: product.barcode } : {}), ...(product.reference ? { reference: product.reference } : {}),
          ...(product.brand ? { brand: product.brand } : {}),
          ...Object.fromEntries(Object.entries(scaled).map(([key, value]) => [key, value === '' ? null : Number(value)])) };
      } else {
        const name = form.name.trim();
        if (!name) throw new Error('Enter a food name.');
        const values = Object.fromEntries(Object.keys(labels).map((key) => [key, numberOrNull(form[key])]));
        entry = { ...(editing ?? {}), ...values, id: editing?.id ?? makeId(), day: editing?.day ?? day, meal, name,
          amount: form.amount.trim(), time: editing?.time ?? '', source: 'manual' };
        delete entry.hidden;
      }
      const stored = await onSave(entry, { editing: Boolean(editing), usePantry });
      if (stored) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    });
  }

  const title = mode === 'label' ? 'Package label' : editing ? 'Edit food' : mode === 'scan' ? 'Scan barcode' : mode === 'manual' ? 'Add food manually'
    : mode === 'serving' || mode === 'product' ? 'Choose serving' : mode === 'meal' ? 'Log saved meal' : 'Log food';
  const canSave = mode !== 'label' && mode !== 'pick' && !(mode === 'scan' && !product) && !(mode === 'serving' && !servingEntry);
  const back = !editing && mode !== 'label' && mode !== 'pick'
    ? <Button kind="ghost" icon="chevron-back" onPress={() => { setMode('pick'); setError(''); setProduct(null); }}>Back</Button> : null;

  // Shared by barcode results and search results: name, source, serving choice and what will be saved.
  const productPortion = product ? <>
    <View>
      <Row><FoodIcon name={product.name} brand={product.brand} /><T variant="title" style={ui.grow}>{product.name}</T></Row>
      <T variant="caption">{[product.brand, product.quantity].filter(Boolean).join(' · ')
        || (product.origin === 'cnf' ? 'Generic food' : 'No brand or package size listed')}</T>
      {product.otherNames?.length ? <T variant="caption">Also labeled: {product.otherNames.join(' / ')}</T> : null}
    </View>
    <T variant="caption" weight="semibold">Serving</T>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipScroller}>
      {product.servings?.map((option, index) => <Chip key={option.label} selected={portion === index}
        onPress={() => { setPortion(index); setCount(1); }}>{option.label}</Chip>)}
      <Chip selected={portion == null} onPress={() => setPortion(null)}>{servingUnit === 'g' ? 'Grams' : servingUnit === 'mL' ? 'Millilitres' : 'Custom servings'}</Chip>
    </ScrollView>
    {serving ? <Row>
      {factors.map((value) => <Chip key={value} selected={count === value} label={`${value} servings`}
        onPress={() => setCount(value)}>{factorLabel(value)}</Chip>)}
    </Row> : <Field label={servingUnit === 'g' ? 'Weight (g)' : servingUnit === 'mL' ? 'Volume (mL)' : 'Servings'} value={grams} onChangeText={setGrams} keyboardType="decimal-pad" />}
    {servingUnit === 'g' ? <ScaleWeigh key={product.key} autoStart={weighNow} onUse={(weighed) => { setPortion(null); setGrams(String(weighed)); }} /> : null}
    {quantityValue > 0 ? <T variant="caption">Logs {portionText}</T> : null}
    {scaled ? <Preview values={scaled} /> : null}
    {product.kcalFromKj ? <Notice icon="swap-horizontal">Calories converted from kilojoules on the label.</Notice> : null}
    {Object.keys(labels).some((key) => productValues(product)[key] === undefined)
      ? <Notice>Not listed: {Object.keys(labels).filter((key) => productValues(product)[key] === undefined)
        .map((key) => labels[key].toLowerCase()).join(', ')}. They will be saved as unknown.</Notice> : null}
    <T variant="caption">{product.origin === 'cnf' ? 'Canadian Nutrient File, Health Canada · values per 100 g'
      : product.origin === 'usda' ? 'USDA FoodData Central · values per 100 g'
        : product.origin === 'label' ? 'From your confirmed package label'
          : `Open Food Facts · values per 100 ${servingUnit} · check them against the label`}</T>
  </> : null;

  return <Sheet visible={visible} onClose={onClose} title={title}
    onShow={() => { if (initialMode === 'scan' && !editing && !initialFood) openCamera(); }}
    subtitle={`${meal} · ${longDay(editing?.day ?? day)}`}
    onCloseOverlay={() => setCamera(false)} overlay={camera ? <Scanner onClose={() => setCamera(false)} onType={() => setCamera(false)}
      onError={() => { setCamera(false); setError('Could not start the camera. You can type the code below.'); }}
      onScan={(data) => { setCamera(false); setBarcode(data); lookup(data); }} /> : null}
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

    {canSave && !editing?.pantryHandledByRecipe ? <Row>
      <View style={ui.grow}>
        <T weight="semibold">Use pantry stock</T>
        <T variant="caption">Deducts a matching food and amount from your inventory.</T>
      </View>
      <Switch accessibilityLabel="Use pantry stock" value={usePantry} onValueChange={setUsePantry} disabled={busy} />
    </Row> : null}

    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}

    {mode === 'pick' && <>
      {!searching ? <Row style={styles.actions}>
        <View style={ui.grow}><Button icon="barcode-outline" onPress={() => { setMode('scan'); openCamera(); }}>Scan barcode</Button></View>
        <View style={ui.grow}><Button icon="create-outline" onPress={() => setMode('manual')}>Manual</Button></View>
      </Row> : null}
      <Field label="Search foods" value={query} onChangeText={setQuery} placeholder="Banana, Greek yogurt, Liberté…"
        returnKeyType="search" autoCorrect={false} clearButtonMode="while-editing" />
      {searching ? <>
        {mine.length ? <Section title="Your foods">
          {mine.map((item, index) => <View key={item.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <FoodRow food={item} favorite={favoriteKeys.has(item.key)} onPress={(picked) => openFood(picked)}
              onWeigh={(picked) => openFood(picked, true)} />
          </View>)}
        </Section> : null}
        <Section title="Common foods" note="Health Canada · works offline">
          {generic.length ? generic.map((item, index) => <View key={item.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <ResultRow item={item} onPress={pickProduct} onWeigh={(picked) => pickProduct(picked, true)} />
          </View>) : <T variant="caption" style={styles.sectionEmpty}>No common foods match. Try a simpler word, like "rice".</T>}
        </Section>
        <Section title="Packaged products" note="Open Food Facts · Canada">
          {packaged.items.map((item, index) => <View key={item.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <ResultRow item={item} onPress={pickProduct} onWeigh={(picked) => pickProduct(picked, true)} />
          </View>)}
          {packaged.loading ? <T variant="caption" style={styles.sectionEmpty}>Searching products…</T>
            : packaged.error ? <T variant="caption" style={styles.sectionEmpty}>{packaged.error}</T>
              : query.trim().length < 3 ? <T variant="caption" style={styles.sectionEmpty}>Type 3 or more letters to search products.</T>
                : !packaged.items.length ? <T variant="caption" style={styles.sectionEmpty}>No products found. Try the brand name or scan the barcode.</T> : null}
        </Section>
      </> : <>
      <Segmented label="Food list" value={tab} onChange={setTab} options={[
        { value: 'recent', label: 'Recent' },
        { value: 'favorites', label: 'Favorites' },
        { value: 'meals', label: `Meals${savedMeals.length ? ' · ' + savedMeals.length : ''}` },
      ]} />
      {tab === 'meals' ? (savedMeals.length ? <Card padded={false} style={styles.list}>
        {savedMeals.map((item, index) => <View key={item.id}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <MealRow saved={item} onPress={(picked) => { setSaved(picked); setFactor(1); setCustom(''); setMode('meal'); }} />
        </View>)}
      </Card> : <Empty icon="restaurant-outline" title="No saved meals yet"
        body="In the Diary, tap the bookmark on any meal to save its foods as a meal you can log in one tap." />)
      : list.length ? <Card padded={false} style={styles.list}>
        {list.map((item, index) => <View key={item.key}>
          {index > 0 ? <View style={styles.divider} /> : null}
          <FoodRow food={item} favorite={favoriteKeys.has(item.key)} onPress={(picked) => openFood(picked)}
            onWeigh={(picked) => openFood(picked, true)} />
        </View>)}
      </Card> : <Empty icon={tab === 'favorites' ? 'star-outline' : 'time-outline'}
        title={query ? 'No matching foods' : tab === 'favorites' ? 'No favorites yet' : 'No recent foods yet'}
        body={query ? 'Search covers foods you have logged or saved. Scan or add it manually instead.'
          : tab === 'favorites' ? 'Open any logged food and tap Add to favorites.' : 'Foods you log appear here for one-tap repeats. Search above to find any food.'} />}
      </>}
    </>}

    {mode === 'product' && productPortion}

    {mode === 'meal' && saved && <>
      <View>
        <T variant="title">{saved.name}</T>
        <T variant="caption">{saved.items.length} foods, each saved as its own entry</T>
      </View>
      <T variant="caption" weight="semibold">Servings</T>
      <Row>
        {factors.map((value) => <Chip key={value} selected={!custom.trim() && factor === value} label={`${value} servings`}
          onPress={() => { setFactor(value); setCustom(''); }}>{factorLabel(value)}</Chip>)}
      </Row>
      <Field label="Other amount" value={custom} onChangeText={setCustom} keyboardType="decimal-pad" placeholder="e.g. 0.75" />
      {amount > 0 ? <>
        <Card padded={false} style={styles.list}>
          {logMeal(saved, { day, meal, factor: amount, makeId: () => 'preview' }).map((item, index) => <View key={index}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <Row style={styles.food}>
              <FoodIcon name={item.name} brand={item.brand} />
              <View style={ui.grow}>
                <T weight="semibold" numberOfLines={1}>{item.name}</T>
                <T variant="caption">{item.amount || 'Serving not recorded'}</T>
              </View>
              <T style={styles.tabular}>{item.kcal == null ? '—' : number(item.kcal)}<T variant="caption"> kcal</T></T>
            </Row>
          </View>)}
        </Card>
        <Preview values={Object.fromEntries(Object.entries(mealTotals({ items: logMeal(saved, { day, meal, factor: amount, makeId: () => 'p' }) }))
          .map(([key, total]) => [key, total.missing ? null : total.value]))} />
      </> : <Notice tone={colors.danger}>Enter an amount above zero.</Notice>}
      {Array.isArray(saved.recipe?.steps) ? <Card>
        <T weight="semibold">Recipe directions</T>
        {saved.recipe.servings > 1 ? <View>
          <T variant="caption">Original batch · {saved.recipe.servings} servings</T>
          {Array.isArray(saved.recipe.batch) ? saved.items.map((item, index) =>
            <T key={index} variant="caption">{saved.recipe.batch[index]} g · {item.name}</T>) : null}
        </View> : null}
        {saved.recipe.steps.filter((step) => typeof step === 'string').map((step, index) => (
          <T key={index}>{index + 1}. {step}</T>
        ))}
      </Card> : null}
      <Button kind="ghost" icon="trash-outline" onPress={() => onDeleteMeal(saved)}>Delete this saved meal</Button>
    </>}

    {mode === 'serving' && food && <>
      <View>
        <Row><FoodIcon name={food.name} brand={food.brand} /><T variant="title" style={ui.grow}>{food.name}</T></Row>
        <T variant="caption">{[food.brand, food.amount ? 'Serving: ' + food.amount : 'Serving not recorded'].filter(Boolean).join(' · ')}</T>
      </View>
      {baseWeight ? <>
        <Field label="Weight (g)" value={repeatWeight} onChangeText={setRepeatWeight} keyboardType="decimal-pad" selectTextOnFocus />
        <ScaleWeigh key={food.key} autoStart={weighNow} onUse={(weighed) => setRepeatWeight(String(weighed))} />
      </> : <>
        <T variant="caption" weight="semibold">Servings</T>
        <Row>
          {factors.map((value) => <Chip key={value} selected={!custom.trim() && factor === value} label={`${value} servings`}
            onPress={() => { setFactor(value); setCustom(''); }}>{factorLabel(value)}</Chip>)}
        </Row>
        <Field label="Other amount" value={custom} onChangeText={setCustom} keyboardType="decimal-pad" placeholder="e.g. 0.75" />
      </>}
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
      {productPortion}
      <Button icon="document-text-outline" disabled={busy} onPress={() => { setError(''); setMode('label'); }}>
        {product ? 'Review package label' : 'Scan label instead'}
      </Button>
      {error && !product ? <Button icon="create-outline" onPress={() => { setForm({ ...blank }); setMode('manual'); setError(''); }}>
        Enter it manually
      </Button> : null}
    </>}

    {mode === 'label' && <PackageLabelEditor barcode={barcode} product={product}
      onCancel={() => setMode('scan')} onConfirm={async (next) => {
        await onRememberPackage(next);
        applyProduct(next);
        setBarcode(next.barcode ?? '');
        setMode('scan');
      }} />}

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


  </Sheet>;
}

const styles = StyleSheet.create({
  tabular: { fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', gap: space.sm, paddingHorizontal: 20 },
  section: { gap: space.sm },
  mealBadge: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { letterSpacing: 0.6 },
  sectionEmpty: { padding: space.md },
  chipScroller: { marginHorizontal: -20 },
  actions: { gap: space.sm + 4 },
  list: { overflow: 'hidden' },
  rowWrap: { flexDirection: 'row', alignItems: 'stretch' },
  weigh: { width: 52, flexGrow: 0, alignItems: 'center', justifyContent: 'center', borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  food: { flex: 1, minHeight: 60, paddingHorizontal: space.md, paddingVertical: space.sm + 2, flexDirection: 'row', alignItems: 'center',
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
