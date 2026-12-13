const test = require('node:test');
const assert = require('node:assert/strict');
const { hudCard } = require('../src/glassesHud');

const total = (value, missing = 0) => ({ value, missing, count: 3 });
const totals = { kcal: total(1420), protein: total(112), fiber: total(18), carbs: total(140), fat: total(50.4) };
const goals = { kcal: 2200, protein: 160, fiber: 30, carbs: 220, fat: 70 };

test('the card shows calories, protein and water against their goals', () => {
  const card = hudCard({ totals, goals, water: 1800, waterGoal: 3000, time: '3:42 PM' });
  assert.equal(card.subtitle, '3:42 PM');
  assert.equal(card.hero.value, '1,420 kcal');
  assert.equal(card.hero.detail, '780 left of 2,200');
  const row = (label) => card.rows.find((item) => item.label === label);
  assert.deepEqual(row('Protein'), { label: 'Protein', value: '112 / 160 g', detail: '48 left' });
  assert.deepEqual(row('Water'), { label: 'Water', value: '1.8 / 3 L', detail: '1.2 L left' });
  assert.equal(row('Fat').value, '50 / 70 g');
  assert.deepEqual(card.rows.map((item) => item.label), ['Protein', 'Water', 'Fiber', 'Carbs', 'Fat']);
  assert.deepEqual(card.buttons.map((button) => button.id), ['water', 'refresh']);
});

test('going over and reaching goals read plainly', () => {
  const card = hudCard({ totals: { ...totals, kcal: total(2320), protein: total(160) }, goals, water: 3200, waterGoal: 3000 });
  assert.equal(card.hero.detail, '120 over 2,200');
  assert.equal(card.rows[0].detail, 'Goal reached');
  assert.equal(card.rows[1].detail, 'Goal reached');
});

test('an empty day without goals still fits a short card', () => {
  const card = hudCard({ totals: {}, goals: {}, water: null, waterGoal: null, empty: true });
  assert.equal(card.hero.value, '0 kcal');
  assert.equal(card.hero.detail, 'No calorie goal set');
  assert.deepEqual(card.rows, [
    { label: 'Protein', value: '0 g', detail: undefined },
    { label: 'Water', value: '0 L' },
    { label: 'Carbs', value: '0 g', detail: undefined },
    { label: 'Fat', value: '0 g', detail: undefined },
  ]);
});

test('foods without a value mark the total as partial', () => {
  const card = hudCard({ totals: { ...totals, kcal: total(900, 1), protein: total(40, 2) }, goals, water: 0, waterGoal: 3000 });
  assert.equal(card.hero.detail, '1,300 left of 2,200 · partial');
  assert.equal(card.rows[0].detail, 'partial');
  assert.equal(card.rows.length, 5);
});
