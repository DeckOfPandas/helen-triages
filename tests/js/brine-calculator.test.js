// Tests for assets/js/brine-calculator.js, the equilibrium brine on Kitchen
// Notes: (meat + water) × target %, in half-gram steps.
//
//   node --test tests/js/brine-calculator.test.js
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const B = require('../../assets/js/brine-calculator.js');

test("the page's worked example: 5 kg of turkey and 4 litres of water", () => {
  assert.strictEqual(B.saltGrams(5, 4, 1), 90, '9 kg at 1% is 90 g');
  assert.strictEqual(B.saltGrams(5, 4, 1.25), 112.5, '9 kg at 1.25% is 112.5 g, in half-gram steps');
});

test('salt rounds to the nearest half gram', () => {
  assert.strictEqual(B.saltGrams(1.23, 0, 1.25), 15.5, '15.375 g rounds to 15.5 g');
  assert.strictEqual(B.saltGrams(1.21, 0, 1.25), 15, '15.125 g rounds to 15 g');
});

test('nothing to weigh gives no answer rather than 0 g', () => {
  assert.strictEqual(B.saltGrams(NaN, 4, 1.25), null);
  assert.strictEqual(B.saltGrams(0, 0, 1.25), null);
  assert.strictEqual(B.saltGrams(5, 4, 0), null);
  assert.strictEqual(B.saltGrams(-1, 4, 1.25), null);
});

test('grams drop a trailing .0 but keep a half', () => {
  assert.strictEqual(B.grams(90), '90 g');
  assert.strictEqual(B.grams(112.5), '112.5 g');
});
