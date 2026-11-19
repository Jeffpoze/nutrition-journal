// Qingniu scale frames: checksum, the handshake replies, and reading a measurement. Sample frames are from the
// public protocol notes plus the hello frame an Arboleaf CS10E sends (its MAC bytes replaced).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qn = require('../src/qnScale.js');
const hex = (bytes) => Buffer.from(bytes).toString('hex');

test('a hello frame is answered with units (kg) and the current time', () => {
  const body = qn.fromHex('1214ff112233445566120f3000020503e06f2b');
  const hello = [...body, qn.checksum(body)];
  const reply = qn.respond(hello, new Date(2026, 10, 19, 10, 30));
  assert.equal(reply.kind, 'hello');
  assert.equal(reply.version, 0xff);
  assert.equal(hex(reply.replies[0]), '1309ff01100000002c');
  assert.equal(reply.replies[1][0], 0x02);
  // 2026-11-19 10:30 local is 848,399,400 seconds after 2000-01-01 local.
  assert.equal(Buffer.from(reply.replies[1].slice(1)).readUInt32LE(), 848399400);
});

test('settings accepted is answered with a time sync carrying a checksum', () => {
  const accepted = qn.fromHex('1406ff0001') ;
  const frame = [...accepted, qn.checksum(accepted)];
  const [sync] = qn.respond(frame).replies;
  assert.equal(sync[0], 0x20);
  assert.equal(sync[1], 0x08);
  assert.ok(qn.valid(sync));
});

test('a measurement gives weight, the steady flag and impedances; bad checksums are ignored', () => {
  const { reading } = qn.respond(qn.fromHex('100b151fae01021501e400fa'));
  assert.deepEqual([reading.kg, reading.lb, reading.steady, reading.impedance], [81.1, 178.8, true, [533, 484]]);
  assert.equal(qn.respond(qn.fromHex('100b151fae01021501e400fb')).kind, 'invalid');
});

test('the CS10E measurement packet gives its weight; food scale frames are never read as body weight', () => {
  const first = qn.respond(qn.fromHex('101401023127100b6109f60c160aa60b5e09adeb'));
  assert.equal(first.kind, 'measurement');
  assert.deepEqual([first.reading.kg, first.reading.lb], [100.33, 221.2]);
  assert.equal(qn.respond(qn.fromHex('10140af132097001d7018a0c230aa40c940b02b7')).kind, 'other', 'later packets carry impedances');
  assert.equal(qn.respond(qn.fromHex('1012006c01020501f802fd7e1f0258020188')).kind, 'other');
});

test('the food scale streams tenths of a gram with a steady flag, and logged amounts give grams per serving', () => {
  const kitchen = require('../src/kitchenScale.js');
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020188')), { grams: 76.5, steady: true });
  assert.deepEqual(kitchen.readKitchen(qn.fromHex('1012006c01020501f001a97e1f025802012b')), { grams: 42.5, steady: false });
  assert.equal(kitchen.readKitchen(qn.fromHex('1012006c01020501f802fd7e1f0258020189')), null, 'bad checksum');
  assert.equal(kitchen.gramsIn('1 bar (40 g)'), 40);
  assert.equal(kitchen.gramsIn('1 cup'), null);
  assert.ok(kitchen.NAME.test('QN-KS'));
});
