const test = require('node:test');
const assert = require('node:assert/strict');
const { readNutritionLabel, makeLabelProduct, productForm, savedPackage, packageKey, findPackage, listSavedPackages,
  readSupplementRows, confirmedSupplementRows } = require('../src/packageLabels');
const { readProduct, scaleProduct, productUnit } = require('../src/barcode');
const { supplementEntry, supplementAmount, dailySupplementIngredients, supplementServing } = require('../src/supplements');
const { cookingSteps } = require('../src/recipeCooking');
const { mealSuggestions } = require('../src/mealPhoto');

test('package OCR reads bilingual rows without using percentages or saturated fat as totals', () => {
  const read = readNutritionLabel([
    'Nutrition Facts / Valeur nutritive\nPer 3 pieces (85 g) / pour 3 morceaux (85 g)',
    'Calories 120', 'Lipides / Fat 2,5 g 3 %', 'Saturated / saturés 0.5 g + Trans 0 g 3 %',
    'Glucides 4 g', 'Fibres 0 g', 'Protéines 21 g', 'Sodium 340 mg 15 %',
  ]);
  assert.deepEqual(read, { grams: '85', kcal: '120', fat: '2,5', carbs: '4', fiber: '0', protein: '21', sodium: '340' });
  assert.deepEqual(readNutritionLabel(['Energy 510 kJ', 'Sodium 7%']), {});
});

test('a confirmed barcode label is reused offline and scales to the correct portion', async () => {
  const form = { name: 'Chicken breast', brand: 'Example', grams: '85', kcal: '120', protein: '21', sodium: '340', directions: 'Follow these steps.' };
  const product = makeLabelProduct(form, '012345678905');
  const settings = { [packageKey(product.barcode)]: product };
  assert.equal(savedPackage(settings, '0 012345678905'), product);
  assert.equal(await findPackage(product.barcode, settings), product);
  assert.equal(productForm(product).sodium, '340');
  assert.equal(scaleProduct(product, 85).protein, '21');
  assert.equal(product.per100g.fiber, undefined);
  assert.throws(() => makeLabelProduct({ ...form, grams: '1' }, product.barcode), /calories and the serving/);
  assert.throws(() => makeLabelProduct(form, 'abc'), /barcode/);
  const steps = cookingSteps([{ name: product.name, food: product, role: 'protein', storage: 'Frozen' }], 'Air fryer', 1);
  assert.match(steps.join('\n'), /Confirmed package directions.*\nFollow these steps/);
  assert.doesNotMatch(steps.join('\n'), /18-minute/);
  assert.equal(readProduct({ product_name: 'Chicken', nutriments: { sodium_100g: 0.24 } }, '1234').per100g.sodium, 240);
});

test('saved products are searchable by accent-insensitive name, brand or barcode', () => {
  const barcode = '012345678905';
  const product = { barcode, name: 'Poulet grillé', brand: 'Kirkland' };
  const settings = { goals: { name: 'Goals', barcode }, [packageKey(barcode)]: product };
  assert.deepEqual(listSavedPackages(settings, 'kirkland grille'), [product]);
  assert.deepEqual(listSavedPackages(settings, '0 012345678905'), [product]);
  assert.deepEqual(listSavedPackages(settings, 'broccoli'), []);
});

test('supplement OCR can save and list several per-serving values on one log', () => {
  const draft = readSupplementRows(['Vitamin C 100 mg', 'Vitamin D3 25 µg (1000 IU)', 'Zinc 10 mg']);
  const ingredients = confirmedSupplementRows(draft);
  assert.deepEqual(ingredients.map(({ strength, unit }) => [strength, unit]), [[100, 'mg'], [25, 'mcg'], [10, 'mg']]);
  const form = { name: 'Sample blend', strength: '', unit: 'mg', servings: '2', ingredients };
  assert.throws(() => supplementEntry(form, { id: 'test', day: '2026-12-01' }), /serving shown/);
  const entry = supplementEntry({ ...form, labelServing: '1 capsule' }, { id: 'test', day: '2026-12-01' });
  assert.match(supplementAmount(entry), /Vitamin C 200 mg/);
  assert.equal(dailySupplementIngredients([entry]).at(-1).strength, 20);
  assert.throws(() => confirmedSupplementRows('Zinc | 10 mg\nZinc | 20 mg'), /one amount/);
});

test('photo suggestions keep specific foods and discard scene labels and generic duplicates', () => {
  assert.deepEqual(mealSuggestions(['Food', 'chicken_meat', 'Grilled chicken', 'Broccoli', 'table', 'rice']),
    ['grilled chicken', 'broccoli', 'rice']);
});

test('a 473 mL can and a one-bar label use their actual serving units', () => {
  const drinkValues = readNutritionLabel(['Serving size 1 can (473 mL)', 'Calories 10']);
  assert.equal(drinkValues.basisUnit, 'mL');
  const label = { brand: '', directions: '', barcode: '', name: 'Example drink', ...drinkValues };
  const drink = makeLabelProduct(label);
  assert.equal(productUnit(drink), 'mL');
  assert.equal(scaleProduct(drink, 236.5).kcal, '5');
  assert.equal(productForm(drink).grams, '473');
  const bar = makeLabelProduct({ ...label, name: 'Example bar', kcal: '200', basisUnit: 'serving', servingLabel: '1 bar' });
  assert.equal(productUnit(bar), 'serving');
  assert.equal(scaleProduct(bar, 0.5).kcal, '100');
  assert.equal(bar.per100g, undefined);
});

test('two capsules per label serving scale each supplement ingredient', () => {
  const labelServing = '2 capsules';
  const serving = supplementServing(labelServing);
  const entry = supplementEntry({ name: 'Example supplement', strength: '', servings: 1 / serving.count, labelServing,
    ingredients: [{ name: 'Zinc', strength: 20, unit: 'mg' }, { name: 'Vitamin C', strength: 100, unit: 'mg' }] },
  { id: 'example', day: '2026-11-19' });
  assert.equal(entry.servings, 0.5);
  assert.match(supplementAmount(entry), /1 capsules? · Zinc 10 mg.*Vitamin C 50 mg/);
});
