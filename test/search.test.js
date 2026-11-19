const test = require('node:test');
const assert = require('node:assert/strict');
const { searchGeneric, searchPackaged } = require('../src/foodSearch');

// Synthetic foods in the bundled-data shape: [id, name, nameFr, kcal, protein, carbs, fat, fibre, servings].
const empty = { test: true, foods: [] };
const data = { test: true, foods: [
  [1, 'Pie, banana cream, homemade', 'Tarte à la crème aux bananes, maison', 268, 4.4, 33, 13, 0.6, []],
  [2, 'Banana, raw', 'Banane, crue', 89, 1.09, 22.84, 0.33, 1.7, [['1 medium (18cm to 20cm long)', '1 moyen', 118]]],
  [3, 'Egg, chicken, whole, raw', 'Œuf, poulet, entier, cru', 143, 12.6, 0.72, 9.5, null, [['1 large', '1 gros', 50]]],
] };

test('common foods match English or French words, with simple names first', () => {
  const results = searchGeneric('banana', { cnf: data, usda: empty });
  assert.deepEqual(results.map((food) => food.name), ['Banana, raw', 'Pie, banana cream, homemade']);
  assert.deepEqual(results[0].servings, [{ label: '1 medium (18cm to 20cm long)', grams: 118 }]);
  assert.equal(results[0].per100g.kcal, 89);
  assert.equal(searchGeneric('oeuf', { cnf: data, usda: empty })[0].name, 'Egg, chicken, whole, raw');
  assert.equal(searchGeneric('ban', { cnf: data, usda: empty }).length, 2);
  assert.equal(searchGeneric('anana', { cnf: data, usda: empty }).length, 0, 'words must match from their start');
  assert.equal(searchGeneric('egg', { cnf: data, usda: empty })[0].per100g.fiber, undefined, 'missing values stay missing');
});

test('USDA fills gaps without repeating Canadian foods', () => {
  const usda = { test: true, foods: [
    [10, 'Bananas, raw', '', 89, 1.09, 22.84, 0.33, 2.6, []],
    [11, 'Quinoa, cooked', '', 120, 4.4, 21.3, 1.92, 2.8, [['1 cup', '', 185]]],
  ] };
  assert.deepEqual(searchGeneric('banana', { cnf: data, usda }).map((food) => food.key), ['cnf:2', 'cnf:1']);
  const [quinoa] = searchGeneric('quinoa', { cnf: data, usda });
  assert.equal(quinoa.origin, 'usda');
  assert.deepEqual(quinoa.reference, { db: 'usda', id: 11 });
});

test('the bundled Canadian Nutrient File finds everyday foods', () => {
  const [banana] = searchGeneric('banana raw');
  assert.equal(banana.name, 'Banana, raw');
  assert.ok(banana.servings.some((serving) => serving.label.startsWith('1 medium')));
});

test('product search asks for Canadian products and skips ones without nutrition', async () => {
  let requested;
  const fetchImpl = async (url) => {
    requested = decodeURIComponent(url);
    return { ok: true, json: async () => ({ hits: [
      { code: '0065684005109', product_name: 'Greek Yogurt', brands: ['Example Dairy'], serving_quantity: 175, serving_size: '175 g',
        nutriments: { 'energy-kcal_100g': 57, proteins_100g: 10 } },
      { code: '0000000000000', product_name: 'No data', nutriments: {} },
    ] }) };
  };
  const results = await searchPackaged('greek yogurt', { fetchImpl });
  assert.match(requested, /countries_tags:"en:canada"/);
  assert.equal(results.length, 1);
  assert.deepEqual(results[0].servings, [{ label: '1 serving (175 g)', grams: 175 }]);
  assert.equal(results[0].reference.db, 'off');
  assert.equal(results[0].brand, 'Example Dairy');
  assert.deepEqual(await searchPackaged('gy', { fetchImpl }), []);
  await assert.rejects(searchPackaged('yogurt', { fetchImpl: async () => { throw new TypeError('offline'); } }), /connection/);
});
