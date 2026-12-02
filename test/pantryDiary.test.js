const test = require('node:test');
const assert = require('node:assert/strict');
const { diaryPantryUsage, pantryStocks } = require('../src/pantry');
const { reuseFood } = require('../src/foods');

const pantry = [
  { id: 'eggs', name: 'Large eggs', unit: 'item', threshold: 2 },
  { id: 'broccoli', name: 'Frozen broccoli florets', unit: 'g', threshold: 150 },
];
const moves = [{ pantryId: 'eggs', delta: 12 }, { pantryId: 'broccoli', delta: 280 }];
const eggLog = { name: 'Egg, chicken, whole, cooked, boiled in shell, hard-cooked',
  amount: '2 large eggs (100 g)', source: 'manual' };
const broccoliLog = { name: 'Broccoli, boiled, drained', amount: '3.9 oz', source: 'manual' };

test('logging counted eggs and weighed broccoli deducts each from pantry', () => {
  const stocks = pantryStocks(pantry, moves);
  const eggs = diaryPantryUsage(eggLog, stocks);
  const broccoli = diaryPantryUsage(broccoliLog, stocks);
  assert.deepEqual(eggs, { pantryId: 'eggs', quantity: 2 });
  assert.deepEqual(broccoli, { pantryId: 'broccoli', quantity: 110.6 });
  const diary = [{ ...eggLog, pantryUsage: eggs }, { ...broccoliLog, pantryUsage: broccoli }];
  assert.deepEqual(pantryStocks(pantry, moves, diary).map((item) => item.quantity), [10, 169.4]);
  assert.deepEqual(pantryStocks(pantry, moves, [{ ...diary[0], hidden: true }, diary[1]]).map((item) => item.quantity), [12, 169.4]);
  const edited = { ...eggLog, amount: '3 × 1 large egg (50 g) (150 g)' };
  assert.deepEqual(diaryPantryUsage(edited, stocks, eggs), { pantryId: 'eggs', quantity: 3 });
  assert.deepEqual(pantryStocks(pantry, moves, [{ ...edited, pantryUsage: diaryPantryUsage(edited, stocks, eggs) }, diary[1]])
    .map((item) => item.quantity), [9, 169.4]);
});

test('barcode matches precede name matches and recipe or imported entries cannot deduct again', () => {
  const code = '012345678905';
  const stocks = [
    { ...pantry[1], id: 'exact', barcode: code, quantity: 500 },
    { ...pantry[1], id: 'other', barcode: '098765432109', quantity: 500 },
    { ...pantry[1], quantity: 500 },
  ];
  const entry = { ...broccoliLog, barcode: '00012345678905', amount: '2 × 1 serving (85 g) (170 g)' };
  assert.deepEqual(diaryPantryUsage(entry, stocks), { pantryId: 'exact', quantity: 170 });
  assert.equal(diaryPantryUsage({ ...entry, pantryHandledByRecipe: true }, stocks), null);
  assert.equal(diaryPantryUsage({ ...entry, source: 'cronometer' }, stocks), null);
  assert.equal(diaryPantryUsage(broccoliLog, stocks), null);
  assert.equal(diaryPantryUsage({ ...eggLog, amount: '100 g' }, [{ ...pantry[0], quantity: 12 }]), null);
  assert.equal(diaryPantryUsage({ ...eggLog, name: 'Egg, chicken, white, cooked' }, [{ ...pantry[0], quantity: 12 }]), null);
});

test('larger portions update the weight inside a serving label before deducting stock', () => {
  const entry = reuseFood({ ...broccoliLog, amount: '1 serving (85 g)' }, {
    id: 'diary', day: '2026-12-01', meal: 'Lunch', factor: 2,
  });
  assert.equal(entry.amount, '2 serving (170 g)');
  assert.deepEqual(diaryPantryUsage(entry, pantryStocks(pantry, moves)), { pantryId: 'broccoli', quantity: 170 });
});

test('packaged counts use nested serving labels and a barcode-specific gram conversion', () => {
  const barcode = '196633886453';
  const stocks = [{ ...pantry[0], barcode, quantity: 24, product: { servingSize: '2 eggs (105 g)' } }];
  const entry = { ...eggLog, name: 'Free Run Large Size Eggs', barcode, amount: '1 serving (2 eggs (105 g)) (105 g)' };
  const expected = { pantryId: 'eggs', quantity: 2 };
  assert.deepEqual(diaryPantryUsage(entry, stocks), expected);
  assert.deepEqual(diaryPantryUsage({ ...entry, amount: '105 g' }, stocks), expected);
  const repeated = reuseFood(entry, { id: 'diary', day: '2026-12-01', meal: 'Lunch', factor: 2 });
  assert.deepEqual(diaryPantryUsage(repeated, stocks), { ...expected, quantity: 4 });
  assert.deepEqual(diaryPantryUsage({ ...entry, amount: '0.5 × 1 serving (2 eggs (105 g)) (52.5 g)' }, stocks),
    { ...expected, quantity: 1 });
});

test('a recipe batch and its diary serving count as a single pantry withdrawal', () => {
  const inventoryMoves = [...moves, { pantryId: 'broccoli', delta: -150 }];
  const serving = { ...broccoliLog, pantryHandledByRecipe: true };
  const stocks = pantryStocks(pantry, inventoryMoves);
  const usage = diaryPantryUsage(serving, stocks);
  assert.equal(usage, null);
  assert.equal(pantryStocks(pantry, inventoryMoves, [{ ...serving, pantryUsage: usage }])[1].quantity, 130);
});

test('chicken breasts and tilapia loins deduct by count', () => {
  const stocks = [
    { id: 'chicken', name: 'Seasoned Chicken Breast', unit: 'item', quantity: 1 },
    { id: 'tilapia', name: 'Tilapia Loins', unit: 'item', quantity: 7 },
  ];
  assert.deepEqual(diaryPantryUsage({ name: stocks[0].name, amount: '1 breast', source: 'manual' }, stocks),
    { pantryId: 'chicken', quantity: 1 });
  assert.deepEqual(diaryPantryUsage({ name: stocks[1].name, amount: '2 loins', source: 'manual' }, stocks),
    { pantryId: 'tilapia', quantity: 2 });
});

test('a volume log deducts cans from a matched variety pack', () => {
  const stocks = [{
    id: 'variety', name: 'Energy Drink Variety Pack', unit: 'item', quantity: 20,
    shoppingAliases: ['Zero Ultra'], product: { servingSize: '1 can (473 mL)' },
  }];
  const entry = { name: 'Zero Ultra', amount: '473 mL', source: 'manual' };
  assert.deepEqual(diaryPantryUsage(entry, stocks), { pantryId: 'variety', quantity: 1 });
  assert.deepEqual(diaryPantryUsage({ ...entry, amount: '2 serving (473mL) (946 g)' }, stocks),
    { pantryId: 'variety', quantity: 2 });
  assert.equal(diaryPantryUsage({ ...entry, name: 'Other Energy Drink' }, stocks), null);
});
