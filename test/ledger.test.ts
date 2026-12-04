// Unit tests for src/ledger.ts (BigInt shadow ledger mirroring RULES.txt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Ledger } from '../src/ledger.ts';

const P = 10n ** 12n; // pBTC per BTC

test('starts with 1 BTC, E = 1 BTC, no positions', () => {
  const l = new Ledger();
  assert.equal(l.btcBalance, P);
  assert.equal(l.totalHoldings(), P);
});

test('buy 25% spends floor(E*25/100), fills at next open with 0.3% fee', () => {
  const l = new Ledger();
  const spend = l.buySpend(25);
  assert.equal(spend, 250_000_000_000n);
  l.placeBuy('ETH', 25, 1_796_084_100_000);
  assert.equal(l.btcBalance, P); // balance falls only at fill
  assert.equal(l.totalHoldings(), P);
  const open = 25_000_000_000n; // 0.025 BTC per ETH
  const qty = l.applyFill('ETH', open, 1_796_084_100_000 + 900_000);
  // qty = floor(floor(250e9 * 9970/10000) * 1e12 / 25e9) = floor(249250000000 * 1e12 / 25e9)
  assert.equal(qty, 9_970_000_000_000n);
  assert.equal(l.btcBalance, 750_000_000_000n);
  assert.equal(l.positionQty('ETH'), 9_970_000_000_000n);
  // value at close == open: floor(9.97e12 * 25e9 / 1e12) = 249_250_000_000
  l.setClose('ETH', open);
  assert.equal(l.totalHoldings(), 999_250_000_000n);
});

test('buy rejected when spend exceeds free BTC balance', () => {
  const l = new Ledger();
  assert.equal(l.canBuy(100), true);
  l.placeBuy('ETH', 100, 0);
  assert.equal(l.canBuy(20), false); // whole balance committed to pending buy
  assert.equal(l.placeBuy('SOL', 20, 0), null);
});

test('sell 100 closes whole position; proceeds net of fee', () => {
  const l = new Ledger();
  l.placeBuy('SOL', 50, 0);
  const open = 1_500_000_000n; // 0.0015 BTC per SOL
  l.applyFill('SOL', open, 900_000);
  // qty = floor(floor(500e9*9970/10000)*1e12/1.5e9) = floor(498500000000*1e12/1.5e9)
  const qty = l.positionQty('SOL');
  assert.equal(qty, 332_333_333_333_333n);
  l.setClose('SOL', open);
  const sellQty = l.sellQty('SOL', 100);
  assert.equal(sellQty, qty); // whole position
  l.placeSell('SOL', 100, 900_000);
  const proceeds = l.applyFill('SOL', 1_600_000_000n, 1_800_000);
  // gross = floor(qty * 1.6e9 / 1e12); proceeds = floor(gross * 9970/10000)
  const gross = (qty * 1_600_000_000n) / P;
  assert.equal(proceeds, (gross * 9970n) / 10000n);
  assert.equal(l.positionQty('SOL'), 0n);
});

test('sell of an asset with no position returns 0 / null', () => {
  const l = new Ledger();
  assert.equal(l.sellQty('RAY', 100), 0n);
  assert.equal(l.placeSell('RAY', 100, 0), null);
});

test('pending order that misses its next step is dropped, not filled late', () => {
  const l = new Ledger();
  l.placeBuy('ETH', 25, 0);
  // next line for ETH arrives two steps later: order must not fill
  const qty = l.applyFill('ETH', 25_000_000_000n, 1_800_000);
  assert.equal(qty, null);
  assert.equal(l.btcBalance, P);
});
