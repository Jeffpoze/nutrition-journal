const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCronometer, importPlan } = require('../src/diary');

const servings = 'Day,Time,Group,Food Name,Amount,Energy (kcal),Protein (g)\r\n';
const row = '2026-11-19,8:30 AM,Breakfast,"Yogurt, plain",150 g,100,17';

test('CSV preserves quoted names and skips malformed dates', () => {
  const { items, skipped } = parseCronometer('\uFEFF' + servings + row + '\r\n' + row.replace('11-19', '02-30'));
  assert.equal(items[0].name, 'Yogurt, plain');
  assert.equal(items[0].protein, 17);
  assert.equal(skipped, 1);
});

test('repeated servings remain separate and overlapping reimports do not add copies', () => {
  const { items } = parseCronometer(servings + row + '\r\n' + row);
  assert.equal(importPlan(items, []).additions.length, 2);
  assert.notEqual(items[0].id, items[1].id);
  assert.equal(importPlan(items, [items[0]]).additions.length, 1);
  const again = importPlan(items, items);
  assert.equal(again.additions.length, 0);
  assert.equal(again.unchanged, 2);
});

test('edited portions are held for review and distinct meal times remain separate', () => {
  const { items: existing } = parseCronometer(servings + row);
  const changedAmount = parseCronometer(servings + row.replace('150 g', '200 g')).items;
  assert.equal(importPlan(changedAmount, existing).review[0].canAdd, true);
  const anotherTime = parseCronometer(servings + row.replace('8:30 AM', '9:15 AM')).items;
  assert.equal(importPlan(anotherTime, existing).additions.length, 1);
});

test('manual entries prompt for review and removed imports stay removed', () => {
  const { items } = parseCronometer(servings + row);
  const manual = { ...items[0], source: 'manual', id: 'manual-1' };
  assert.equal(importPlan(items, [manual]).review[0].canAdd, true);
  assert.equal(importPlan(items, [{ ...items[0], hidden: true }]).unchanged, 1);
});

test('sparse food exports do not erase nutrition and richer exports fill missing values', () => {
  const rich = parseCronometer(servings + row).items;
  const sparse = parseCronometer(
    'Day,Time,Group,Food Name,Amount\n' + row.replace(',100,17', ''),
  ).items;
  assert.equal(sparse[0].kcal, null);
  assert.equal(importPlan(sparse, rich).updates.length, 0);
  assert.equal(importPlan(rich, sparse).updates[0].kcal, 100);
});

test('daily totals cannot overlap individual foods from either source', () => {
  const summary = parseCronometer('Date,Group,Energy (kcal)\n2026-11-19,Total,2200\n2026-11-19,Breakfast,500');
  assert.equal(summary.items.length, 1);
  const foods = parseCronometer(servings + row).items;
  assert.equal(importPlan(summary.items, foods).review[0].canAdd, false);
  assert.equal(importPlan(foods, summary.items).review[0].canAdd, false);
});
