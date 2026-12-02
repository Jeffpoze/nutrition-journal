const test = require('node:test');
const assert = require('node:assert/strict');
const { pantryStocks } = require('../src/pantry');
const { makePlan, sameProduct, shoppingList } = require('../src/shopping');

const today = '2026-12-01';
const tomorrow = '2026-12-02';
const chicken = { id: 'chicken', name: 'Chipotle chicken', unit: 'g', location: 'Freezer', threshold: 150, barcode: '012345678905' };
const broccoli = { id: 'broccoli', name: 'Kirkland Broccoli Florets', shoppingAliases: ['Broccoli'], unit: 'g',
  location: 'Freezer', threshold: 0, barcode: '098765432109' };
const dish = { name: 'Chicken bowls', items: [{ name: chicken.name, barcode: chicken.barcode, amount: '150 g' }, { name: 'Broccoli', amount: '80 g' }] };
const purchase = (item, id, delta, at) => ({ id, pantryId: item.id, delta, day: today, at, purchase: item });
const list = (items, state) => shoppingList({
  today, plans: [], records: [], ...state, stocks: pantryStocks(items, state.movements),
});

test('shopping combines low stock and planned meals, then checks off confirmed purchases', () => {
  const plans = [makePlan(dish, today, 1, 'meal-1'), makePlan(dish, tomorrow, 1, 'meal-2')];
  const movements = [{ id: 'initial', pantryId: chicken.id, delta: 100 }];
  const records = [
    { ...chicken, id: 'store', type: 'store', store: 'Costco' },
    { id: 'manual', name: 'Broccoli', type: 'manual', store: 'Costco', since: 10 },
  ];
  const state = { plans, movements, records };
  const initial = list([chicken], state);
  const toBuy = (snapshot, name) => snapshot.needed.find((row) => row.name === name);
  assert.equal(toBuy(initial, 'Chipotle chicken').quantity, 200);
  assert.equal(toBuy(initial, 'Chipotle chicken').store, 'Costco');
  assert.deepEqual(toBuy(initial, 'Broccoli').manualIds, ['manual']);
  assert.equal(toBuy(initial, 'Broccoli').store, 'Costco');
  assert.equal(toBuy(initial, 'Broccoli').quantity, 160);

  movements.push(purchase(chicken, 'partial', 50, 11), purchase(broccoli, 'greens', 160, 12));
  const partial = list([chicken, broccoli], state);
  assert.equal(toBuy(partial, 'Chipotle chicken').quantity, 150);
  assert.equal(partial.needed.length, 1);
  assert.equal(partial.checked[0].name, 'Broccoli');

  movements.push(purchase(chicken, 'full', 150, 13));
  assert.equal(list([chicken, broccoli], state).needed.length, 0);
  assert.equal(list([chicken, broccoli], state).checked.length, 2);
  movements.push({ id: 'undo', undoOf: 'greens', pantryId: broccoli.id, delta: -160 });
  const undone = list([chicken, broccoli], state);
  assert.deepEqual(undone.needed.map((row) => row.quantity), [160]);
  assert.equal(undone.checked.some((item) => sameProduct(item, broccoli)), false);
});

test('a generic ingredient shares compatible stock across products without double reserving an exact item', () => {
  const otherStock = { ...broccoli, id: 'other', barcode: '123456789012', name: 'Other Broccoli' };
  const stock = [
    { id: 'a', pantryId: broccoli.id, delta: 100 }, { id: 'b', pantryId: otherStock.id, delta: 75 },
  ];
  const exact = { name: 'Specific', items: [{ name: broccoli.name, barcode: broccoli.barcode, amount: '100 g' }] };
  const generic = { name: 'Flexible', items: [{ name: 'Broccoli', amount: '100 g' }] };
  const state = { plans: [makePlan(generic, today, 1, '1'), makePlan(exact, today, 1, '2')], movements: stock };
  const result = list([broccoli, otherStock], state);
  assert.deepEqual(result.needed.map(({ name, quantity }) => [name, quantity]), [['Broccoli', 25]]);
  assert.equal(sameProduct(broccoli, otherStock), false);
  assert.equal(list([broccoli, otherStock], { ...state, plans: state.plans.map((plan) => ({ ...plan, done: true })) }).needed.length, 0);
});

test('a list entry added after a purchase still needs to be picked up and incompatible units remain on the list', () => {
  const milk = { id: 'milk', name: 'Milk', unit: 'item', threshold: 0, location: 'Fridge' };
  const recipe = { name: 'Smoothie', items: [{ name: 'Milk', amount: '200 mL' }] };
  const state = {
    plans: [makePlan(recipe, today, 1, 'm')],
    records: [{ id: 'milk-list', name: 'Milk', type: 'manual', store: 'Grocery store', since: 12 }],
    movements: [purchase(milk, 'old', 1, 10)],
  };
  const result = list([milk], state);
  assert.deepEqual(result.needed.map(({ quantity, unit, manualIds }) => [quantity, unit, manualIds]), [[200, 'mL', ['milk-list']]]);
  assert.equal(result.checked.length, 0);
});
