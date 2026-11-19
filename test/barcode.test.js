const test = require('node:test');
const assert = require('node:assert/strict');
const { readProduct, scaleProduct } = require('../src/barcode');
const { numberOrNull } = require('../src/diary');

// Synthetic products shaped like Open Food Facts responses.
test('a bilingual product keeps its brand, size and other label names', () => {
  const product = readProduct({
    product_name: 'Yogourt grec nature', product_name_en: 'Plain Greek yogurt', product_name_fr: 'Yogourt grec nature',
    brands: 'Example Dairy, Example Co', quantity: '650 g', serving_size: '175 g',
    nutriments: { 'energy-kcal_100g': 60, proteins_100g: 10, carbohydrates_100g: 4, fat_100g: 0, fiber_100g: 0 },
  }, '0123456789012');
  assert.equal(product.name, 'Yogourt grec nature');
  assert.deepEqual(product.otherNames, ['Plain Greek yogurt']);
  assert.equal(product.brand, 'Example Dairy');
  assert.equal(product.quantity, '650 g');
  assert.equal(product.barcode, '0123456789012');
  assert.deepEqual(scaleProduct(product, 175), { kcal: '105', protein: '17.5', carbs: '7', fat: '0', fiber: '0' });
});

test('calories fall back to kilojoules and missing nutrients stay blank', () => {
  const product = readProduct({ product_name_en: 'Crackers', nutriments: { energy_100g: 1674, proteins_100g: 9 } });
  assert.equal(product.name, 'Crackers');
  assert.equal(product.kcalFromKj, true);
  assert.deepEqual(scaleProduct(product, 30), { kcal: '120.03', protein: '2.7', carbs: '', fat: '', fiber: '' });
  const kj = readProduct({ product_name: 'Bar', nutriments: { 'energy-kj_100g': 418.4 } });
  assert.equal(scaleProduct(kj, 100).kcal, '100');
});

test('products without a name are treated as not found', () => {
  assert.equal(readProduct({ product_name: '  ', nutriments: {} }), null);
  assert.equal(readProduct(undefined), null);
});

test('numbers accept thousands separators and decimal commas without guessing wrong', () => {
  assert.equal(numberOrNull('1,234'), 1234);
  assert.equal(numberOrNull('12,345.6'), 12345.6);
  assert.equal(numberOrNull('1,5'), 1.5);
  assert.equal(numberOrNull('0,125'), 0.125);
  assert.equal(numberOrNull('0'), 0);
  assert.equal(numberOrNull(' '), null);
  assert.throws(() => numberOrNull('1,2,3'));
  assert.throws(() => numberOrNull('-4'));
});
