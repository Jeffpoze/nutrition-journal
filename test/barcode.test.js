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

test('supplements match verified Canadian UPCs with or without scanner padding', async () => {
  const { normalizeBarcode, lookupSupplementBarcode, readLicence } = require('../src/supplementLookup');
  assert.equal(normalizeBarcode('0 64642-05254 4'), normalizeBarcode('0064642052544'));
  assert.equal(normalizeBarcode(''), null);
  const d3 = await lookupSupplementBarcode('0064642022004');
  assert.deepEqual([d3.name, d3.strength, d3.unit], ['Jamieson Vitamin D3 tablets', 1000, 'IU']);
  for (const code of ['064642100047', '0064642100047']) {
    const gummies = await lookupSupplementBarcode(code);
    assert.deepEqual([gummies.name, gummies.strength, gummies.unit, gummies.source],
      ['Jamieson Vitamin D3 gummies', 1000, 'IU', 'Canadian product label']);
  }
  const zinc = await lookupSupplementBarcode('064642021915');
  assert.deepEqual([zinc.strength, zinc.unit], [25, 'mg']);
  const drops = await lookupSupplementBarcode('620365041960');
  assert.equal(drops.name, 'Organika Vitamin D3 + K2 Drops');
  assert.equal(drops.strength, undefined);
  assert.equal(readLicence([
    { licence_number: '12345678', product_name: 'Other product', flag_primary_name: 1 },
    { licence_number: 441589, product_name: 'Alternate name', flag_primary_name: 0 },
    { licence_number: '00441589', product_name: 'Zinc 25 mg', flag_primary_name: 1 },
  ], '00441589'), 'Zinc 25 mg');
});

test('matched supplement ingredients add together once per gummy across products', async () => {
  const { lookupSupplementBarcode, lookupSupplementNpn } = require('../src/supplementLookup');
  const { dailySupplementIngredients } = require('../src/supplements');
  const blend = await lookupSupplementBarcode('0064642099945');
  assert.equal(blend.name, 'Jamieson Zinc with Vitamins C & D3 gummies');
  assert.deepEqual(await lookupSupplementNpn('80123340'), blend);
  const zinc = { kind: 'supplement', barcode: '064642099945', npn: '80123340', strength: 15, unit: 'mg', servings: 2 };
  const vitaminD = { kind: 'supplement', npn: '80041741', strength: 25, unit: 'mcg', servings: 1 };
  assert.deepEqual(dailySupplementIngredients([
    zinc, vitaminD, { ...zinc, hidden: true }, { ...zinc, strength: 30 }, { ...zinc, npn: '80041741' },
  ]), [
    { name: 'Zinc', strength: 30, unit: 'mg' },
    { name: 'Vitamin C', strength: 100, unit: 'mg' },
    { name: 'Vitamin D3', strength: 1600, unit: 'IU' },
  ]);
});

test('barcode products use the front thumbnail when available and skip off-site image links', () => {
  const small = 'https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.399.200.jpg';
  const thumbnail = small.replace('.200.jpg', '.100.jpg');
  const item = { product_name: 'Example cereal', image_front_small_url: small, image_front_thumb_url: thumbnail };
  assert.equal(readProduct(item, '3017620422003').photoUrl, thumbnail);
  assert.equal(readProduct({ ...item, image_front_thumb_url: 'https://images.openfoodfacts.org.invalid/p.jpg' }).photoUrl, small);
  assert.equal(readProduct({ product_name: 'Example cereal', image_front_url: 'file:///tmp/cereal.jpg' }).photoUrl, undefined);
});

test('personal gummy entry presets match only recognized products and respect serving units', () => {
  const { supplementLogCount, supplementEntry, dailySupplementIngredients } = require('../src/supplements');
  assert.equal(supplementLogCount({ barcode: '064642100047' }), 3);
  assert.equal(supplementLogCount({ npn: '80041741', labelServing: '2 gummies' }), 3);
  assert.equal(supplementLogCount({ barcode: '064642099945' }), 2);
  assert.equal(supplementLogCount({ npn: '80123340' }), 2);
  assert.equal(supplementLogCount({ barcode: '064642022004' }), 1);
  assert.equal(supplementLogCount({ barcode: '064642100047', npn: '80123340' }), 1);
  assert.equal(supplementLogCount({ barcode: '064642100047', labelServing: '2 tablets' }), 2);
  const day = '2026-12-29';
  const d = supplementEntry({ name: 'D3 gummies', barcode: '064642100047', strength: 1000, unit: 'IU', servings: 3 }, { id: 'd', day });
  const z = supplementEntry({ name: 'Zinc gummies', barcode: '064642099945', strength: 15, unit: 'mg', servings: 2 }, { id: 'z', day });
  const totals = dailySupplementIngredients([d, z]);
  assert.equal(totals.find(x => x.name === 'Vitamin D3').strength, 3600);
  assert.equal(totals.find(x => x.name === 'Zinc').strength, 30);
});
