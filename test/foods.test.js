const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../src/foods');
const { supplementEntry } = require('../src/supplements');

const entry = (id, extra = {}) => ({ id, day: '2026-11-19', meal: 'Lunch', name: 'Soup', amount: '300 g', time: '',
  source: 'manual', kcal: 200, protein: 10, carbs: 20, fat: 5, fiber: null, ...extra });

test('totals report how many entries lack each nutrient', () => {
  const totals = f.dayTotals([entry('a'), entry('b', { kcal: null, fiber: 0 })]);
  assert.deepEqual(totals.kcal, { value: 200, missing: 1, count: 2 });
  assert.deepEqual(totals.fiber, { value: 0, missing: 1, count: 2 });
  assert.equal(f.dayTotals([]).kcal.value, null);
});

test('meals are grouped in breakfast-to-snacks order', () => {
  const groups = f.groupByMeal([entry('a', { meal: 'Snacks' }), entry('b', { meal: 'Breakfast' }), entry('c', { meal: '' })]);
  assert.deepEqual(groups.map((group) => group.meal), ['Breakfast', 'Snacks', 'Uncategorized']);
});

test('recent foods are distinct, newest first, and skip removed entries and daily totals', () => {
  const recents = f.recentFoods([
    entry('new', { name: 'Oats', amount: '40 g' }),
    entry('removed', { name: 'Cake', hidden: true }),
    entry('total', { source: 'summary', name: 'Cronometer daily total' }),
    entry('dup', { name: ' oats ', amount: '40 G' }),
    entry('old'),
  ]);
  assert.deepEqual(recents.map((food) => food.name), ['Oats', 'Soup']);
});

test('reusing a food creates a new entry with scaled, copied values', () => {
  const food = f.toFood(entry('a', { brand: 'Example', barcode: '0123456789012' }));
  const again = f.reuseFood(food, { id: 'new', day: '2026-11-20', meal: 'Dinner', factor: 1.5 });
  assert.equal(again.id, 'new');
  assert.equal(again.amount, '450 g');
  assert.equal(again.kcal, 300);
  assert.equal(again.fiber, null);
  assert.equal(again.brand, 'Example');
  assert.equal(again.source, 'manual');
  food.kcal = 999;
  assert.equal(again.kcal, 300, 'later changes to the food do not rewrite the entry');
  assert.throws(() => f.reuseFood(food, { id: 'x', day: '2026-11-20', meal: 'Lunch', factor: 0 }));
});

test('portions scale when they start with a number', () => {
  assert.equal(f.scaleAmount('150 g', 2), '300 g');
  assert.equal(f.scaleAmount('1,5 cup', 2), '3 cup');
  assert.equal(f.scaleAmount('1 bowl', 0.5), '0.5 bowl');
  assert.equal(f.scaleAmount('large', 2), '2 × large');
  assert.equal(f.scaleAmount('', 1.5), '1.5 × serving');
  assert.equal(f.scaleAmount('anything', 1), 'anything');
});

test('changing a logged weight scales every known nutrient and keeps the original food', () => {
  const broccoli = entry('a', { name: 'Broccoli', amount: '100 g', kcal: 34, protein: 2.8 });
  const options = { id: 'new', day: '2026-11-20', meal: 'Lunch', weightGrams: 150 };
  const logged = f.reuseFood(broccoli, options);
  assert.deepEqual([logged.amount, logged.kcal, logged.protein, logged.fiber], ['150 g', 51, 4.2, null]);
  assert.equal(broccoli.amount, '100 g');
  assert.equal(f.reuseFood({ ...broccoli, amount: '3.9 oz' }, options).kcal, 46.1);
  assert.throws(() => f.reuseFood({ ...broccoli, amount: '3.9 fl oz' }, options), /known gram portion/);
});

test('supplement logs do not add foods, eating times or missing nutrients', () => {
  const supplement = supplementEntry({ name: 'Vitamin D3', strength: '1000', unit: 'IU', servings: '1' },
    { id: 'd', day: '2026-11-19', time: '07:00' });
  assert.deepEqual(f.dayTotals([entry('a'), supplement]).kcal, { value: 200, missing: 0, count: 1 });
  assert.equal(f.rangeSummary([supplement], [supplement.day]).logged, 0);
  assert.equal(f.groupByMeal([supplement]).length, 0);
  assert.equal(f.eatingWindow([supplement]), null);
  assert.equal(f.recentFoods([supplement]).length, 0);
});

test('copying a day makes new entries and leaves daily totals behind', () => {
  let n = 0;
  const copies = f.copyDay([entry('a'), entry('b', { hidden: true }), entry('t', { source: 'summary' })],
    { day: '2026-11-21', makeId: () => 'copy-' + ++n });
  assert.deepEqual(copies.map((item) => [item.id, item.day, item.meal]), [['copy-1', '2026-11-21', 'Lunch']]);
});

test('search matches every word in the name or brand', () => {
  const foods = [{ name: 'Greek yogurt', brand: 'Example Dairy' }, { name: 'Oats' }];
  assert.equal(f.filterFoods(foods, 'yog dairy').length, 1);
  assert.equal(f.filterFoods(foods, '  ').length, 2);
});

test('averages only use days where the nutrient is complete', () => {
  const days = f.lastDays('2026-11-19', 3);
  assert.deepEqual(days, ['2026-11-17', '2026-11-18', '2026-11-19']);
  const summary = f.rangeSummary([
    entry('a', { day: '2026-11-17', kcal: 1800 }),
    entry('b', { day: '2026-11-19', kcal: 2200 }),
    entry('c', { day: '2026-11-19', kcal: null }),
  ], days);
  assert.equal(summary.logged, 2);
  assert.deepEqual(summary.averages.kcal, { value: 1800, days: 1 });
  assert.equal(summary.perDay[1].count, 0);
});

test('weeks start on Monday and dates cross months and DST safely', () => {
  assert.deepEqual(f.weekOf('2026-11-19'), ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19',
    '2026-11-20', '2026-11-21', '2026-11-22']);
  assert.equal(f.shiftDay('2026-11-01', -1), '2026-10-31');
  assert.equal(f.shiftDay('2026-03-08', 1), '2026-03-09');
});

test('goals are optional positive numbers', () => {
  assert.deepEqual(f.readGoals({ kcal: '2200', protein: ' ', fiber: '30,5' }),
    { kcal: 2200, protein: null, carbs: null, fat: null, fiber: 30.5 });
  assert.throws(() => f.readGoals({ kcal: '0' }));
});

test('a saved meal logs each food as a new entry and keeps its own copy of the values', () => {
  const lunch = [entry('r', { name: 'Rice', amount: '0.5 cup', kcal: 90 }), entry('c', { name: 'Chicken', amount: '200 g', kcal: 260 }),
    entry('t', { source: 'summary', name: 'Cronometer daily total' })];
  const saved = f.makeMeal(' Rice and chicken ', lunch, { id: 'm1', day: '2026-11-19' });
  assert.equal(saved.name, 'Rice and chicken');
  assert.deepEqual(saved.items.map((item) => item.name), ['Rice', 'Chicken']);
  assert.equal(f.mealTotals(saved).kcal.value, 350);
  lunch[0].kcal = 999;
  assert.equal(saved.items[0].kcal, 90);
  let n = 0;
  const logged = f.logMeal(saved, { day: '2026-11-20', meal: 'Dinner', factor: 1.5, makeId: () => 'e' + ++n });
  assert.deepEqual(logged.map((item) => [item.id, item.day, item.meal, item.amount, item.kcal]),
    [['e1', '2026-11-20', 'Dinner', '0.8 cup', 135], ['e2', '2026-11-20', 'Dinner', '300 g', 390]]);
  assert.throws(() => f.makeMeal('', lunch, { id: 'x', day: '2026-11-19' }), /name/);
  assert.throws(() => f.makeMeal('Empty', [], { id: 'x', day: '2026-11-19' }), /at least one/);
});
