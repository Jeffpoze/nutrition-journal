import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCameraPermissions } from 'expo-camera';
import Scanner from './Scanner';
import PackageLabelEditor from './PackageLabelEditor';
import { findPackage, savedPackage } from './packageLabels';
import { Sheet } from './components';
import { Button, Card, Chip, Field, Notice, Press, Row, Segmented, T, styles as ui } from './ui';
import { NutrientIcon } from './charts';
import { colors, space } from './theme';
import { labels, number, grams, units } from './format';
import { dayTotals, mealOrder } from './foods';
import { chatGptUrl } from './aiCoach';
import { nutritionState } from './recipeCooking';
import { recipeWithdrawals } from './pantry';
import { barcodeIngredient, buildRecipe, ingredientMatches, parseIngredients, recentIngredients, remainingTargets, suggestRecipes } from './recipes';

const choices = (options) => options.map((value) => ({ label: value, value }));
const modes = choices(['Snack', 'Meal', 'Meal prep']);
const methods = choices(['Any', 'Air fryer', 'Stovetop']);
const storageOptions = [{ label: 'Fresh / thawed', value: 'Fresh' }, { label: 'Frozen', value: 'Frozen' }];
const cookedOptions = [{ label: 'Uncooked / as sold', value: false }, { label: 'Already cooked', value: true }];

export default function RecipeSheet({ day, initialMeal, recents, totals, goals, summary, onClose, onLog, onSave, makeId, packageSettings, onRememberPackage, stocks = [] }) {
  const [input, setInput] = useState('');
  const [matched, setMatched] = useState([]);
  const [scanned, setScanned] = useState([]);
  const [pickedPantry, setPickedPantry] = useState([]);
  const [barcode, setBarcode] = useState(null);
  const [label, setLabel] = useState(null);
  const [camera, setCamera] = useState(false);
  const [scanError, setScanError] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [permission, askPermission] = useCameraPermissions();
  const barcodePending = useRef(false);
  const pantryIngredients = pickedPantry.flatMap((item) => {
    const stock = stocks.find((entry) => entry.id === item.pantryId);
    return stock?.quantity ? [{ ...item, available: stock.quantity }] : [];
  });
  const ingredients = [...pantryIngredients, ...scanned, ...matched];
  const [expanded, setExpanded] = useState(null);
  const [meal, setMeal] = useState(initialMeal);
  const [kind, setKind] = useState('Meal');
  const [method, setMethod] = useState('Air fryer');
  const [servingInput, setServingInput] = useState('4');
  const [results, setResults] = useState([]);
  const [draft, setDraft] = useState(null);
  const [batch, setBatch] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);
  const servingCount = kind === 'Meal prep' ? Number(servingInput) : 1;
  const remaining = remainingTargets(goals, totals);
  const recent = matched.length ? [] : recentIngredients(recents).filter((food) => !input.includes(food));

  const preview = useMemo(() => {
    if (!draft) return null;
    try {
      return { totals: dayTotals(buildRecipe(draft.items, { batch, servings: servingCount, day, meal, makeId: () => 'preview' })) };
    } catch (problem) {
      return { error: problem.message };
    }
  }, [draft, batch, servingCount, day, meal]);

  function changeInput(text) {
    setInput(text);
    setMatched([]);
    setResults([]);
    setError('');
  }

  function matchInput() {
    if (!input.trim()) return [];
    return parseIngredients(input).map((ingredient, index) => {
      const matches = ingredientMatches(ingredient.name, recents);
      return { ...ingredient, id: 'typed-' + index, matches, food: matches[0] ?? null };
    });
  }

  function findFoods() {
    Keyboard.dismiss();
    setError('');
    try {
      const items = matchInput();
      if (items.length + scanned.length > 10) throw new Error('Use up to 10 ingredients per recipe.');
      setMatched(items);
      setExpanded(null);
    } catch (problem) {
      setError(problem.message);
    }
  }

  function changeIngredient(ingredient, patch) {
    const update = (items) => items.map((item) => item.id === ingredient.id ? { ...item, ...patch } : item);
    if (ingredient.id.startsWith('barcode-')) setScanned(update);
    else if (ingredient.pantryId) setPickedPantry(update);
    else setMatched(update);
    setResults([]);
    setError('');
  }

  function togglePantry(stock) {
    const chosen = pickedPantry.some((item) => item.pantryId === stock.id);
    if (chosen) setPickedPantry((current) => current.filter((item) => item.pantryId !== stock.id));
    else {
      const product = (stock.barcode ? savedPackage(packageSettings, stock.barcode) : null) ?? stock.product;
      const exactMatches = product?.per100g && Object.keys(product.per100g).length
        ? [{ name: product.name, brand: product.brand, barcode: stock.barcode, reference: product.reference,
          amount: '100 g', ...product.per100g, directions: product.directions }] : [];
      const matches = [...exactMatches, ...ingredientMatches(stock.name, recents)];
      setPickedPantry((current) => [...current, {
        id: `pantry-${stock.id}`, pantryId: stock.id, name: stock.name,
        storage: stock.location === 'Freezer' ? 'Frozen' : 'Fresh', cooked: stock.cooked,
        food: matches[0], matches,
      }]);
    }
    setResults([]);
    setError('');
  }

  async function openCamera() {
    Keyboard.dismiss();
    setScanError('');
    try {
      const access = permission?.granted ? permission : await askPermission();
      if (!access.granted) throw new Error('Camera access is off. Type the barcode or enable the camera in Settings.');
      setCamera(true);
    } catch (problem) {
      setBarcode('');
      setScanError(problem.message);
    }
  }

  async function addBarcode(code) {
    if (barcodePending.current) return;
    barcodePending.current = true;
    setCamera(false);
    Keyboard.dismiss();
    setScanError('');
    setLookingUp(true);
    try {
      addIngredient(await barcodeIngredient(code, savedPackage(packageSettings, code) ? [] : recents,
        (digits) => findPackage(digits, packageSettings)));
    } catch (problem) {
      setBarcode(code);
      setScanError(problem.message);
    } finally {
      barcodePending.current = false;
      setLookingUp(false);
    }
  }

  function addIngredient(item) {
    const existing = scanned.some(({ id }) => id === item.id);
    if (!existing && ingredients.length >= 10) throw new Error('Use up to 10 ingredients per recipe.');
    setScanned((current) => existing ? current.map((previous) => previous.id === item.id ? item : previous) : [...current, item]);
    setBarcode(null);
    setError('');
    setScanError('');
    setResults([]);
  }

  async function useLabel(product) {
    if (!product.barcode) throw new Error('Enter the package barcode to use this label in recipes.');
    const item = await barcodeIngredient(product.barcode, [], async () => product);
    if (!scanned.some(({ id }) => id === item.id) && ingredients.length >= 10) throw new Error('Use up to 10 ingredients per recipe.');
    await onRememberPackage(product);
    addIngredient(item);
    setLabel(null);
  }

  function generate() {
    Keyboard.dismiss();
    setError('');
    if (!Number.isInteger(servingCount) || servingCount < 1 || servingCount > 12) {
      setError('Choose 1 to 12 servings.');
      return;
    }
    if (input.trim() && !matched.length) {
      setError('Tap Find typed ingredients to match the foods you entered.');
      return;
    }
    if (ingredients.length > 10) {
      setError('Choose up to 10 ingredients.');
      return;
    }
    const unconfirmed = scanned.find((item) => item.cooked == null);
    if (unconfirmed) {
      setError(`Confirm whether ${unconfirmed.name} is fully cooked before finding recipes.`);
      return;
    }
    const suggestions = suggestRecipes(ingredients, { goals, totals, meal, kind, method, servings: servingCount });
    setResults(suggestions);
    if (!suggestions.length) setError('No recipe fits these ingredients yet. Try adding a protein and a grain or vegetable, or yogurt and fruit.');
  }

  function selectRecipe(recipe) {
    setDraft(recipe);
    setBatch(recipe.batch.map(String));
    setSaved(false);
    setError('');
  }

  const usesPantry = draft?.items.some((item) => item.pantryId);

  async function submit(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const entries = buildRecipe(draft.items, { batch, servings: servingCount, day, meal, makeId });
      if (action === 'save') {
        await onSave(draft.name, entries, { steps: draft.steps, servings: servingCount, batch: batch.map((value) => Number(value.replace(',', '.'))) });
        setSaved(true);
      } else {
        const moves = recipeWithdrawals(draft.items, batch);
        await onLog(action === 'cook' ? [] : entries, draft.name, moves);
      }
    } catch (problem) {
      setError(problem.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function onlineIdeas() {
    try {
      const names = [...scanned, ...(matched.length ? matched : input.trim() ? parseIngredients(input) : [])]
        .map(({ name, available, storage, cooked }) =>
          `${available == null ? '' : available + ' g '}${name} (${storage.toLowerCase()}, ${cooked == null ? 'check if cooked' : cooked ? 'fully cooked' : 'as sold'})`);
      await Linking.openURL(chatGptUrl([
        'Suggest two recipes using only these ingredients. Verify whether amounts are raw or cooked and list ingredient weights in grams.',
        'Ingredients: ' + names.join(', '),
        'Meal: ' + meal + ' · ' + kind + (method === 'Any' ? '' : ' · ' + method),
        'Servings: ' + servingCount,
        'Remaining daily targets: ' + Object.entries(remaining).map(([key, value]) => `${labels[key]} ${value} ${units[key]}`).join(', '),
        'Give numbered prep and cooking steps, appliance mode, temperature, when to season or flip, and doneness checks. I will calculate nutrition in my food journal.',
      ].join('\n')));
    } catch (problem) {
      setError(problem.message);
    }
  }

  return <Sheet visible title={label ? 'Package label' : draft ? draft.name : 'What can I cook?'} onClose={() => { if (!busy && !lookingUp) onClose(); }}
    onCloseOverlay={() => setCamera(false)}
    overlay={camera ? <Scanner title="Scan an ingredient" onClose={() => setCamera(false)}
      onType={() => { setCamera(false); setBarcode(''); }}
      onError={() => { setCamera(false); setBarcode(''); setScanError('Could not start the camera. Type the barcode below.'); }}
      onScan={addBarcode} /> : null}
    footer={draft ? <View style={styles.actions}><Row>
      <Button style={ui.grow} icon={saved ? 'checkmark' : 'bookmark-outline'} disabled={busy || saved || Boolean(preview?.error)}
        onPress={() => submit('save')}>{saved ? 'Saved' : 'Save recipe'}</Button>
      <Button style={ui.grow} kind="primary" icon="add" disabled={busy || summary || Boolean(preview?.error)}
        onPress={() => submit('log')}>{usesPantry ? 'Cook & log 1 serving' : 'Log 1 serving'}</Button>
    </Row>
      {usesPantry ? <Button kind="ghost" icon="flame-outline" disabled={busy || Boolean(preview?.error)}
        onPress={() => submit('cook')}>Cook batch only</Button> : null}
    </View> : null}>
    {label ? <PackageLabelEditor barcode={label.barcode} product={label.product} onConfirm={useLabel} onCancel={() => setLabel(null)} /> : draft ? <>
      <Button kind="ghost" icon="arrow-back" onPress={() => setDraft(null)} disabled={busy}>Recipe options</Button>
      <T variant="caption">{servingCount === 1 ? 'Ingredient weights for one serving' : `Ingredient weights for the full ${servingCount}-serving batch`}</T>
      {usesPantry ? <Notice>Cooking deducts the full batch from your pantry. Cook & log also adds one serving to your diary.</Notice> : null}
      {draft.items.map(({ id, food, available }, index) => <Field key={id}
        label={`${food.name} (g)`} helper={available != null ? `${available} g available` : undefined}
        value={batch[index]} keyboardType="decimal-pad" selectTextOnFocus editable={!busy}
        onChangeText={(value) => { setBatch(batch.map((item, at) => at === index ? value : item)); setSaved(false); }} />)}
      <Card>
        <T weight="semibold">Cooking directions</T>
        {draft.steps.map((step, index) => <T key={index}>{index + 1}. {step}</T>)}
      </Card>
      {preview?.error ? <Notice>{preview.error}</Notice> : <NutritionRows totals={preview?.totals} goals={goals} eaten={totals} />}
      {summary ? <Notice>This date has a Cronometer daily total. You can still save the recipe or cook a pantry batch.</Notice> : null}
    </> : <>
      {stocks.some((item) => item.unit === 'g' && item.quantity > 0) ? <Card>
        <T weight="semibold">From your pantry</T>
        {stocks.filter((item) => item.unit === 'g' && item.quantity > 0).map((item) => {
          const selected = pickedPantry.some((picked) => picked.pantryId === item.id);
          return <Press key={item.id} style={ui.row} selected={selected} disabled={!selected && ingredients.length >= 10}
            onPress={() => togglePantry(item)}>
            <Ionicons name={selected ? 'checkmark-circle' : 'add-circle-outline'} size={22} color={selected ? colors.accent : colors.secondary} />
            <View style={ui.grow}><T>{item.name}</T><T variant="caption">{item.location} · {grams(item.quantity)} left</T></View>
          </Press>;
        })}
      </Card> : null}
      <Field label="Ingredients you have" value={input} onChangeText={changeInput}
        placeholder="Tilapia, 120 g cooked lentils, spinach" maxLength={450} multiline />
      {recent.length ? <View style={styles.chips}>
        {recent.map((food) => <Button key={food} compact icon="add" style={styles.recent} disabled={input.length + food.length + 2 > 450}
          onPress={() => changeInput([input.trim(), food].filter(Boolean).join(', '))}>{food}</Button>)}
      </View> : null}
      <Row>
        <Button style={ui.grow} icon="barcode-outline" disabled={lookingUp || ingredients.length >= 10} onPress={openCamera}>
          {lookingUp ? 'Looking up product…' : 'Scan ingredient'}
        </Button>
        <Button compact kind="ghost" disabled={lookingUp} onPress={() => setBarcode(barcode == null ? '' : null)}>Type barcode</Button>
      </Row>
      {barcode != null ? <Row>
        <Field style={ui.grow} label="Ingredient barcode" value={barcode} keyboardType="number-pad" onChangeText={setBarcode}
          editable={!lookingUp} onSubmitEditing={() => addBarcode(barcode)} />
        <Button compact disabled={!barcode.trim() || lookingUp} onPress={() => addBarcode(barcode)}>Look up</Button>
      </Row> : null}
      {scanError ? <Notice tone={colors.danger}>{scanError}</Notice> : null}
      {barcode != null ? <Button icon="document-text-outline" disabled={lookingUp} onPress={() => setLabel({ barcode })}>Scan package label</Button> : null}
      <T variant="caption" weight="semibold">Log to</T>
      <View style={styles.chips}>{mealOrder.slice(0, 4).map((choice) => <Chip key={choice} selected={meal === choice}
        onPress={() => { setMeal(choice); setResults([]); }}>{choice}</Chip>)}</View>
      <Segmented label="Recipe type" compact options={modes} value={kind} onChange={(value) => { setKind(value); setResults([]); }} />
      <Segmented label="Equipment" compact options={methods} value={method} onChange={(value) => { setMethod(value); setResults([]); }} />
      {kind === 'Meal prep' ? <Field label="Servings in the batch" value={servingInput}
        onChangeText={(value) => { setServingInput(value); setResults([]); }} keyboardType="number-pad" maxLength={2} selectTextOnFocus /> : null}
      {Object.keys(remaining).length ? <T variant="caption">Remaining today · {Object.entries(remaining)
        .map(([key, value]) => `${number(value)} ${units[key]}${key === 'kcal' ? '' : ' ' + labels[key].toLowerCase()}`).join(' · ')}</T> : null}
      {input.trim() && !matched.length ? <Button kind={scanned.length ? 'secondary' : 'primary'}
        icon="search-outline" disabled={lookingUp} onPress={findFoods}>Find typed ingredients</Button> : null}
      {ingredients.length ? <>
        <T variant="caption" weight="semibold">Match the nutrition entry and choose how each ingredient is stored</T>
        {ingredients.map((ingredient) => <Card key={ingredient.id}>
          <Press style={ui.row} label={`Choose a match for ${ingredient.name}`} onPress={() => setExpanded(expanded === ingredient.id ? null : ingredient.id)}>
            <View style={ui.grow}>
              <T weight="semibold">{ingredient.name}</T>
              <T variant="caption">{ingredient.food?.name ?? 'No food match. Try a simpler name.'}</T>
            </View>
            {ingredient.matches.length ? <Ionicons name="chevron-down" size={18} color={colors.secondary} /> : null}
          </Press>
          {ingredient.id.startsWith('barcode-') ? <Row>
            <T variant="caption" style={ui.grow}>{ingredient.food.kcal == null ? 'Barcode match · calories unavailable' : 'Barcode match'}</T>
            <Button compact kind="ghost" onPress={() => setLabel({
              barcode: ingredient.food.barcode,
              product: savedPackage(packageSettings, ingredient.food.barcode),
            })}>Label</Button>
            <Button compact kind="ghost" label={`Remove ${ingredient.name}`} onPress={() => {
              setScanned((current) => current.filter((item) => item.id !== ingredient.id));
              setResults([]);
            }}>Remove</Button>
          </Row> : null}
          {expanded === ingredient.id ? ingredient.matches.map((food, index) => <Press key={index} style={styles.match}
            selected={ingredient.food === food} onPress={() => {
              changeIngredient(ingredient, { food });
              setExpanded(null);
            }}>
            <T variant="caption" color={ingredient.food === food ? colors.accent : colors.text}>{[food.name, food.brand].filter(Boolean).join(' · ')}</T>
          </Press>) : null}
          {ingredient.food ? <>
            <Segmented label={`Storage for ${ingredient.name}`} compact options={storageOptions} value={ingredient.storage}
              onChange={(storage) => changeIngredient(ingredient, { storage })} />
            <Segmented label={`Preparation for ${ingredient.name}`} compact options={cookedOptions} value={ingredient.cooked}
              onChange={(cooked) => changeIngredient(ingredient, { cooked })} />
            {ingredient.cooked == null ? <T variant="caption" color={colors.review}>Check the package for raw or fully cooked.</T> : null}
            {ingredient.cooked != null && nutritionState(ingredient.food.name) &&
              nutritionState(ingredient.food.name) !== (ingredient.cooked ? 'cooked' : 'raw')
              ? <T variant="caption" color={colors.review}>Choose a nutrition match that reflects how you weighed this ingredient.</T> : null}
          </> : null}
        </Card>)}
        <Button kind="primary" icon="restaurant-outline" onPress={generate} disabled={lookingUp}>Suggest recipes</Button>
      </> : null}
      {results.map((recipe) => <Press key={recipe.id} style={styles.option} onPress={() => selectRecipe(recipe)}>
        <View style={ui.grow}><T weight="semibold">{recipe.name}</T>
          <T variant="caption">{recipe.items.map(({ name }) => name).join(' · ')}</T></View>
        <Ionicons name="chevron-forward" size={18} color={colors.secondary} />
      </Press>)}
      {input.trim() || scanned.length || pantryIngredients.length ? <Button kind="ghost" icon="open-outline" onPress={onlineIdeas}>More ideas in ChatGPT</Button> : null}
    </>}
    {error ? <Notice tone={colors.danger}>{error}</Notice> : null}
  </Sheet>;
}

function NutritionRows({ totals, goals, eaten }) {
  if (!totals) return null;
  return <Card>
    <T weight="semibold">Estimated nutrition per serving</T>
    {Object.entries(totals).map(([key, total]) => {
      const unitText = (value) => key === 'kcal' ? `${number(value)} kcal` : grams(value);
      const after = goals[key] > 0 && !eaten[key]?.missing && !total.missing
        ? goals[key] - (eaten[key]?.value ?? 0) - total.value : null;
      return <Row key={key}>
        <NutrientIcon name={key} />
        <View style={ui.grow}>
          <T variant="caption">{labels[key]}</T>
          {after != null ? <T variant="caption">{unitText(Math.abs(after))} {after < 0 ? 'over goal' : 'left after serving'}</T> : null}
        </View>
        <T variant="number">{total.value == null ? '—' : unitText(total.value)}
          {total.missing ? <T variant="caption"> · partial</T> : null}
        </T>
      </Row>;
    })}
  </Card>;
}

const styles = StyleSheet.create({
  actions: { gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  recent: { maxWidth: '100%' },
  match: { justifyContent: 'center', minHeight: 48, paddingVertical: space.xs, paddingHorizontal: space.sm },
  option: { ...ui.row, minHeight: 48, backgroundColor: colors.elevated, borderRadius: 12, padding: space.md },
});
