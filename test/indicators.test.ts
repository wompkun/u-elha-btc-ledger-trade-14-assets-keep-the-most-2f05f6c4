// Unit tests for src/indicators.ts (float signal helpers only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ema, highestOf, lowestOf } from '../src/indicators.ts';

test('EMA of a constant series stays at the constant', () => {
  const ema = new Ema(12);
  for (let i = 0; i < 50; i++) ema.update(100);
  assert.ok(Math.abs(ema.value - 100) < 1e-9);
});

test('EMA(2) alpha is 2/3: 10 then 20 gives 16.666...', () => {
  const ema = new Ema(2);
  ema.update(10);
  ema.update(20);
  assert.ok(Math.abs(ema.value - (10 + (2 / 3) * 10)) < 1e-9);
});

test('EMA is unseeded before first update', () => {
  const ema = new Ema(12);
  assert.equal(ema.seeded, false);
  ema.update(5);
  assert.equal(ema.seeded, true);
  assert.equal(ema.value, 5);
});

test('highestOf returns max of last n values', () => {
  assert.equal(highestOf([1, 5, 3, 4], 2), 4);
  assert.equal(highestOf([1, 5, 3, 4], 4), 5);
  assert.equal(highestOf([7], 10), 7);
});

test('lowestOf returns min of last n values', () => {
  assert.equal(lowestOf([1, 5, 3, 4], 2), 3);
  assert.equal(lowestOf([1, 5, 3, 4], 4), 1);
});
