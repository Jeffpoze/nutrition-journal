// Arboleaf food scale frames, from a real capture: checksum, grams, the steady flag, and grams per serving.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qn = require('../src/qnScale.js');
const kitchen = require('../src/kitchenScale.js');

test('frames end with the byte-sum checksum', () => {
  assert.ok(qn.valid(qn.fromHex('1012006c01020501f802fd7e1f0258020188')));
  assert.equal(qn.valid(qn.fromHex('1012006c01020501f802fd7e1f0258020189')), false);
});

test('the food scale streams tenths of a gram with a steady flag, and logged amounts give grams per serving', () => {
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020188')), { grams: 76.5, steady: true, unit: 1 });
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f001a97e1f025802012b')), { grams: 42.5, steady: false, unit: 1 });
  assert.equal(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020189')), null, 'bad checksum');
  assert.equal(kitchen.readKitchen(qn.fromHex('101401023127100b6109f60c160aa60b5e09adeb')), null, 'a body scale frame is not food');
  assert.equal(kitchen.gramsIn('1 bar (40 g)'), 40);
  assert.equal(kitchen.gramsIn('1 cup'), null);
  assert.ok(kitchen.NAME.test('QN-KS'));
  // The same 169 g with the display switched to another unit: still grams, only the unit flag changes.
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020508f9069a3e1f02580201f1')), { grams: 169, steady: true, unit: 8 });
});

test("the app shows what the scale's own display reads in ml, milk ml and fl oz", () => {
  // Readings taken off the scale's display for the same items.
  assert.equal(kitchen.displayValue(220, 0x02).text, '219 ml');
  assert.equal(kitchen.displayValue(220, 0x04).text, '212 milk ml');
  assert.equal(kitchen.displayValue(220, 0x08).text, '7.7 fl oz');
  assert.equal(kitchen.displayValue(96.5, 0x08).text, '3.4 fl oz');
  assert.equal(kitchen.displayValue(220, 0x01), null, 'grams need no second number');
  assert.equal(kitchen.displayValue(220, 0x10).text, '0 lb 7.7 oz');
  assert.equal(kitchen.displayValue(1000, 0x10).text, '2 lb 3.2 oz');
  assert.equal(kitchen.displayValue(220, 0x20), null, 'an unknown flag shows grams only');
});
