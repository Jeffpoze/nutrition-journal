const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRecipe, ingredientMatches, parseIngredients, remainingTargets, recipeBudget, suggestRecipes } = require('../src/recipes');
const { dayTotals, makeMeal, logMeal } = require('../src/foods');

test('ingredient input accepts stock weights and matches cook state and saved portions', () => {
  assert.deepEqual(parseIngredients('tilapia 300 g, 185,5 g cooked lentils\nspinach'), [
    { name: 'tilapia', available: 300, storage: 'Fresh', cooked: false },
    { name: 'cooked lentils', available: 185.5, storage: 'Fresh', cooked: true },
    { name: 'spinach', available: null, storage: 'Fresh', cooked: false },
  ]);
  assert.throws(() => parseIngredients('100 g tilapia, tilapia 200 g'), /one line/);
  const logged = { name: 'Grilled chipotle chicken', brand: 'Costco', amount: '150 g', kcal: 156, protein: 30 };
  assert.equal(ingredientMatches('Costco grilled chipotle chicken', [logged])[0], logged);
  assert.match(ingredientMatches('cooked lentils', [])[0].name, /cooked/i);
  assert.match(ingredientMatches('frozen chicken breast', [])[0].name, /\braw\b/i);
  assert.match(ingredientMatches('beef patties', [])[0].name, /\braw\b/i);
});

test('missing diary data is excluded from remaining targets and lunch leaves room for later meals', () => {
  const remaining = remainingTargets({ kcal: 1500, protein: 160, fiber: 30 },
    dayTotals([{ kcal: 700, protein: 65, fiber: null }]));
  assert.deepEqual(remaining, { kcal: 800, protein: 95 });
  assert.deepEqual(recipeBudget(remaining, 'Lunch', 'Meal'), { kcal: 400, protein: 47.5 });
});

test('recipe amounts stay within stock and one logged serving matches the preview and saved recipe', () => {
  const ingredients = parseIngredients('300 g tilapia, 160 g cooked lentils, 90 g spinach, 40 g guacamole')
    .map((item, id) => ({ ...item, id, food: ingredientMatches(item.name, [])[0] }));
  const options = { day: '2026-12-01', meal: 'Dinner', kind: 'Meal prep', method: 'Air fryer', servings: 2 };
  const recipes = suggestRecipes(ingredients, { ...options, totals: dayTotals([]), goals: { kcal: 550, protein: 50, fiber: 12 } });
  assert.ok(recipes.length >= 2);
  const recipe = recipes.find(({ items }) => items.some((item) => item.name === 'tilapia'));
  assert.ok(recipe);
  assert.ok(recipe.batch.every((grams, index) => grams <= recipe.items[index].available));
  let id = 0;
  const entries = buildRecipe(recipe.items, { ...options, batch: recipe.batch, makeId: () => String(++id) });
  assert.equal(entries[0].amount, `${recipe.batch[0] / 2} g`);
  const saved = makeMeal(recipe.name, entries, { id: 'saved', day: options.day });
  assert.deepEqual(dayTotals(logMeal(saved, { ...options, makeId: () => String(++id) })), dayTotals(entries));
  assert.throws(() => buildRecipe(recipe.items, { ...options, batch: [50_000, ...recipe.batch.slice(1)], makeId: () => '' }), /weight available/);
});

test('air fryer directions adapt to frozen, fresh, and fully cooked ingredients', () => {
  const { cookingSteps } = require('../src/recipeCooking');
  const chicken = { name: 'chicken breasts', food: { name: 'Chicken breast, raw' }, role: 'protein', cooked: false };
  const frozen = cookingSteps([{ ...chicken, storage: 'Frozen' }], 'Air fryer', 1).join('\n');
  assert.match(frozen, /360°F.*18-minute/);
  assert.match(frozen, /At 5 minutes, add/);
  assert.match(frozen, /At 9 minutes, flip/);
  assert.match(frozen, /74°C/);
  const fresh = cookingSteps([{ ...chicken, storage: 'Fresh' }], 'Air fryer', 1).join('\n');
  assert.match(fresh, /375°F.*10-minute/);
  assert.match(fresh, /Season both sides.*before cooking/);
  const reheating = cookingSteps([{ ...chicken, storage: 'Frozen', cooked: true }], 'Air fryer', 1).join('\n');
  assert.match(reheating, /Reheat/);
  assert.doesNotMatch(reheating, /18-minute/);
});

test('multiple supported ingredients keep separate air fryer settings and temps', () => {
  const { cookingSteps } = require('../src/recipeCooking');
  const items = [
    { name: 'frozen tilapia', food: { name: 'Tilapia, raw' }, role: 'protein' },
    { name: 'frozen broccoli', food: { name: 'Broccoli, frozen' }, role: 'vegetable' },
  ];
  const steps = cookingSteps(items, 'Air fryer', 3).join('\n');
  assert.match(steps, /single layer/);
  assert.match(steps, /Cook the air-fryer ingredients separately/);
  assert.match(steps, /tilapia · Air Fry · 400°F.*7-minute/);
  assert.match(steps, /70°C/);
  assert.match(steps, /broccoli · Air Fry · 400°F.*5 minutes/);
  assert.match(steps, /equal servings/);
  const breaded = cookingSteps([{ name: 'tilapia', food: { name: 'breaded tilapia' }, role: 'protein' }], 'Air fryer', 1);
  assert.doesNotMatch(breaded.join('\n'), /7-minute/);
});

test('a scanned Kirkland ingredient keeps its barcode and recipe nutrition', async () => {
  const { barcodeIngredient } = require('../src/recipes');
  const exact = { name: 'Boneless Skinless Chicken Breast, Raw, Frozen', brand: 'Kirkland Signature',
    barcode: '012345678905', amount: '150 g', kcal: 165, protein: 34 };
  const lookup = () => assert.fail('a saved exact UPC works offline');
  const ingredient = await barcodeIngredient('0 012345678905', [exact], lookup);
  assert.equal(ingredient.name, 'Kirkland Signature Boneless Skinless Chicken Breast, Raw, Frozen');
  assert.equal(ingredient.storage, 'Frozen');
  assert.equal(ingredient.cooked, false);
  const [recipe] = suggestRecipes([ingredient], {
    method: 'Air fryer', kind: 'Meal', meal: 'Dinner', servings: 1, goals: {}, totals: {},
  });
  assert.match(recipe.steps.join('\n'), /Air Fry.*360°F/);
  const [entry] = buildRecipe(recipe.items, {
    batch: [75], servings: 1, day: '2026-12-01', meal: 'Dinner', makeId: () => 'sample',
  });
  assert.deepEqual([entry.barcode, entry.brand, entry.kcal, entry.protein], [exact.barcode, exact.brand, 82.5, 17]);
});

test('a scanned ambiguous chicken product requires checking the label and preserves partial data', async () => {
  const { barcodeIngredient } = require('../src/recipes');
  const lookup = async (code) => {
    assert.equal(code, '012345678905');
    return { name: 'Grilled chipotle chicken breast strips', brand: 'Example', per100g: { protein: 22 } };
  };
  const ingredient = await barcodeIngredient('0-12345-67890-5', [], lookup);
  assert.equal(ingredient.cooked, null);
  assert.equal(ingredient.food.kcal, undefined);
  const [recipe] = suggestRecipes([{ ...ingredient, cooked: true }], {
    method: 'Air fryer', kind: 'Meal', meal: 'Dinner', servings: 1, goals: {}, totals: {},
  });
  assert.match(recipe.steps.join('\n'), /package reheating directions/);
  assert.doesNotMatch(recipe.steps.join('\n'), /18-minute|10-minute/);
  await assert.rejects(() => barcodeIngredient('abc', [], lookup), /8–14 digit/);
});
