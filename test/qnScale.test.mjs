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
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020188')), { grams: 76.5, steady: true });
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f001a97e1f025802012b')), { grams: 42.5, steady: false });
  assert.equal(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020189')), null, 'bad checksum');
  assert.equal(kitchen.readKitchen(qn.fromHex('101401023127100b6109f60c160aa60b5e09adeb')), null, 'a body scale frame is not food');
  assert.equal(kitchen.gramsIn('1 bar (40 g)'), 40);
  assert.equal(kitchen.gramsIn('1 cup'), null);
  assert.ok(kitchen.NAME.test('QN-KS'));
});
