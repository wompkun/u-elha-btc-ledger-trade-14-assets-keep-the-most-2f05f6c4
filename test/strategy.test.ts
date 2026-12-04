// Unit tests for src/strategy.ts (decision logic; feed is synthetic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBot } from '../src/strategy.ts';
import type { Candle } from '../src/strategy.ts';

function feed(asset: string, closes: bigint[], startT = 1_796_083_200_000): Candle[] {
  return closes.map((c, i) => ({ asset, t: startT + i * 900_000, open: c, high: c, low: c, close: c }));
}

function run(bot: ReturnType<typeof createBot>, candles: Candle[]) {
  return candles.map((c) => bot.decide(c));
}

test('flat prices: never trades', () => {
  const bot = createBot();
  const closes = Array.from({ length: 288 }, () => 1_000_000_000n);
  const out = run(bot, feed('ETH', closes));
  assert.ok(out.every((d) => d.action === 'hold'));
});

test('steady uptrend: buys once after warmup, then sells on take-profit', () => {
  const bot = createBot();
  let price = 1_000_000_000; // float pBTC
  const closes: bigint[] = [];
  for (let i = 0; i < 200; i++) {
    price *= 1.005;
    closes.push(BigInt(Math.round(price)));
  }
  const out = run(bot, feed('SOL', closes));
  const buys = out.filter((d) => d.action === 'buy');
  const sells = out.filter((d) => d.action === 'sell');
  const firstSell = out.findIndex((d) => d.action === 'sell');
  const buysBeforeFirstSell = out.slice(0, firstSell).filter((d) => d.action === 'buy');
  assert.ok(buys.length >= 1, 'expected at least one buy');
  assert.ok(sells.length >= 1, 'expected a take-profit sell');
  assert.ok(buysBeforeFirstSell.length <= 2, 'no more than stage1+stage2 buys before first exit');
  assert.ok(buys.every((d) => d.action === 'buy' && d.pct >= 20 && d.pct <= 100));
  assert.ok(sells.every((d) => d.action === 'sell' && d.pct === 100));
  // first buy only after slow-EMA warmup (48 closes)
  assert.ok(out.findIndex((d) => d.action === 'buy') >= 48);
});

test('steady downtrend: never buys', () => {
  const bot = createBot();
  let price = 1_000_000_000;
  const closes: bigint[] = [];
  for (let i = 0; i < 200; i++) {
    price *= 0.995;
    closes.push(BigInt(Math.round(price)));
  }
  const out = run(bot, feed('RAY', closes));
  assert.ok(out.every((d) => d.action === 'hold'));
});

test('same feed twice gives identical decisions (deterministic)', () => {
  const mk = () => {
    let price = 1_000_000_000;
    const closes: bigint[] = [];
    for (let i = 0; i < 288; i++) {
      price *= i % 7 === 0 ? 0.992 : 1.004;
      closes.push(BigInt(Math.round(price)));
    }
    return closes;
  };
  const a = run(createBot(), feed('ETH', mk()));
  const b = run(createBot(), feed('ETH', mk()));
  assert.deepEqual(a, b);
});

test('hard stop-loss: sharp drop after entry sells the position', () => {
  const bot = createBot();
  let price = 1_000_000_000;
  const closes: bigint[] = [];
  for (let i = 0; i < 120; i++) {
    price *= 1.005;
    closes.push(BigInt(Math.round(price)));
  }
  // crash 5% over the next 10 steps
  for (let i = 0; i < 10; i++) {
    price *= 0.995;
    closes.push(BigInt(Math.round(price)));
  }
  const out = run(bot, feed('ETH', closes));
  assert.ok(out.some((d) => d.action === 'buy'), 'expected an entry buy');
  assert.ok(out.some((d) => d.action === 'sell'), 'expected an exit sell after the drop');
});
