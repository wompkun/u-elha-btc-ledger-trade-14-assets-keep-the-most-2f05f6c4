// Strategy: multi-asset trend-following with staged dip-buy entries and
// take-profit / trailing-stop / hard-stop exits.
//
// Why this shape (see top-rank analysis, btc-ledger.md): the winning bots in
// the nearest family (btc-race 24h) made 2-4 trades, bought once, held, and
// banked ~+4% with max drawdown 0.4-1.4%. Every trade pays 0.3%, so a signal
// must clear the ~0.6% round-trip fee; frequent trading loses to fees and
// drawdown is scored as heavily as return (score = F x (1 - D)).
// So: enter only on a confirmed uptrend + breakout + real momentum, in a
// single 25% stage per asset (a second stage was tested and rejected: it
// doubled into choppy periods and cost more drawdown than it earned), exit
// the whole position on TP +10%, trailing -5% from the peak, hard stop -3%
// from entry. No entries late in the window.

import { Ema, highestOf } from './indicators.ts';
import { Ledger, STEP_MS } from './ledger.ts';

export interface Candle {
  asset: string;
  t: number;
  open: bigint;
  high: bigint;
  low: bigint;
  close: bigint;
}

export type Decision = { action: 'hold' } | { action: 'buy' | 'sell'; pct: number };

export interface StrategyParams {
  /** Fast EMA period (steps of 15 min). */
  fastPeriod: number;
  /** Slow EMA period; also the warmup length before any entry. */
  slowPeriod: number;
  /** Breakout reference: new high over the previous N closes. */
  breakoutWindow: number;
  /** Momentum window (steps) for the entry strength filter. */
  momentumWindow: number;
  /** Min return over momentumWindow to enter (ratio, e.g. 1.015 = +1.5%). */
  momentumMin: number;
  /** Breakout must clear the prior high by this ratio (e.g. 1.001). */
  breakoutMargin: number;
  /** % of total holdings per entry stage. */
  stagePct: number;
  /** Max entry stages per asset per round trip. */
  maxStages: number;
  /** Take-profit: exit when close >= avgEntry * takeProfit. */
  takeProfit: number;
  /** Trailing stop: exit when close <= peakClose * (1 - trailPct). */
  trailPct: number;
  /** Hard stop: exit when close <= avgEntry * stopLoss. */
  stopLoss: number;
  /** Exit when the fast EMA crosses back under the slow EMA. */
  trendBreakExit: boolean;
  /** Stage 2 only when the position is already in profit. */
  stage2RequireProfit: boolean;
  /** Min profit ratio (close vs avg entry) for a stage-2 add. */
  stage2MinProfit: number;
  /** Steps to wait before re-entering an asset after an exit. */
  cooldownSteps: number;
  /** No new entries after this step index (0-based). */
  noEntryAfterStep: number;
  /** Cap on sum of position values as % of total holdings. */
  maxTotalAllocPct: number;
}

export const DEFAULT_PARAMS: StrategyParams = {
  fastPeriod: 12,
  slowPeriod: 48,
  breakoutWindow: 48,
  momentumWindow: 24,
  momentumMin: 1.015,
  breakoutMargin: 1.001,
  stagePct: 25,
  maxStages: 1,
  takeProfit: 1.1,
  trailPct: 0.05,
  stopLoss: 0.97,
  trendBreakExit: false,
  stage2RequireProfit: true,
  stage2MinProfit: 1.005,
  cooldownSteps: 12,
  noEntryAfterStep: 264,
  maxTotalAllocPct: 75,
};

interface AssetState {
  closes: number[]; // closes of previous steps only (float pBTC)
  emaFast: Ema;
  emaSlow: Ema;
  stages: number;
  entryStep: number;
  peakClose: number; // highest close since entry (float pBTC)
  cooldownUntilStep: number;
}

export function createBot(overrides: Partial<StrategyParams> = {}) {
  const p: StrategyParams = { ...DEFAULT_PARAMS, ...overrides };
  const ledger = new Ledger();
  const assets = new Map<string, AssetState>();
  let firstT: number | null = null;

  function stateFor(asset: string): AssetState {
    let s = assets.get(asset);
    if (!s) {
      s = {
        closes: [],
        emaFast: new Ema(p.fastPeriod),
        emaSlow: new Ema(p.slowPeriod),
        stages: 0,
        entryStep: -1,
        peakClose: 0,
        cooldownUntilStep: -1,
      };
      assets.set(asset, s);
    }
    return s;
  }

  function totalAllocPct(): number {
    const e = ledger.totalHoldings();
    if (e === 0n) return 0;
    let invested = 0n;
    // Recompute from positions via ledger: value each position at latest close.
    // Ledger exposes positionQty + latestCloseOf; sum here to avoid a new API.
    for (const asset of assets.keys()) {
      const qty = ledger.positionQty(asset);
      const close = ledger.latestCloseOf(asset);
      if (qty > 0n && close !== null) invested += (qty * close) / 10n ** 12n;
    }
    return Number((invested * 100n) / e);
  }

  const debug: { step: number; asset: string; action: 'buy' | 'sell'; reason: string }[] = [];

  function decide(c: Candle): Decision {
    if (firstT === null) firstT = c.t;
    const step = Math.round((c.t - firstT) / STEP_MS);
    const st = stateFor(c.asset);
    const closeF = Number(c.close);

    // 1. Settle the pending order for this asset at this candle's open
    //    (fills happen before the step's first line), then mark at close.
    ledger.applyFill(c.asset, c.open, c.t);
    ledger.setClose(c.asset, c.close);

    // 2. Signals use history only; the current close joins history afterwards.
    const prevHigh = st.closes.length > 0 ? highestOf(st.closes, p.breakoutWindow) : 0;
    const prevClose = st.closes.length > 0 ? st.closes[st.closes.length - 1] : 0;
    const momentumBase =
      st.closes.length >= p.momentumWindow ? st.closes[st.closes.length - p.momentumWindow] : 0;
    const trendUp = st.emaFast.seeded && st.emaSlow.seeded && st.emaFast.value > st.emaSlow.value;
    const breakout =
      st.closes.length >= p.breakoutWindow && closeF >= prevHigh * p.breakoutMargin;
    const aboveFast = st.emaFast.seeded && closeF > st.emaFast.value;
    const strongMomentum = momentumBase > 0 && closeF >= momentumBase * p.momentumMin;

    const qty = ledger.positionQty(c.asset);
    const avgEntry = ledger.avgEntryPrice(c.asset);
    const pending = ledger.hasPending(c.asset);

    // Stale stage counter (buy never filled, or position closed behind us).
    if (st.stages > 0 && qty === 0n && !pending) {
      st.stages = 0;
      st.peakClose = 0;
    }

    let decision: Decision = { action: 'hold' };

    if (qty > 0n && avgEntry !== null) {
      // 3. Holding: track the peak, then check exits.
      if (st.peakClose === 0) st.peakClose = closeF;
      if (closeF > st.peakClose) st.peakClose = closeF;
      const entryF = Number(avgEntry);
      const hitTp = closeF >= entryF * p.takeProfit;
      const hitTrail = st.peakClose > 0 && closeF <= st.peakClose * (1 - p.trailPct);
      const hitStop = closeF <= entryF * p.stopLoss;
      const trendBroke =
        p.trendBreakExit &&
        st.emaFast.seeded &&
        st.emaSlow.seeded &&
        st.emaFast.value < st.emaSlow.value;
      if (hitTp || hitTrail || hitStop || trendBroke) {
        if (ledger.placeSell(c.asset, 100, c.t) !== null) {
          decision = { action: 'sell', pct: 100 };
          debug.push({
            step,
            asset: c.asset,
            action: 'sell',
            reason: hitTp ? 'take-profit' : hitStop ? 'stop-loss' : hitTrail ? 'trailing-stop' : 'trend-break',
          });
          st.stages = 0;
          st.peakClose = 0;
          st.cooldownUntilStep = step + p.cooldownSteps;
        }
      } else if (
        // 4. Stage 2: add only into strength — the position must already be in
        //    profit, the trend must hold, and the price must reclaim the fast
        //    EMA after a dip (or print a fresh breakout). Never average down.
        st.stages < p.maxStages &&
        !pending &&
        trendUp &&
        step - st.entryStep >= 8 &&
        step <= p.noEntryAfterStep &&
        (!p.stage2RequireProfit || closeF >= entryF * p.stage2MinProfit) &&
        totalAllocPct() + p.stagePct <= p.maxTotalAllocPct &&
        ((prevClose <= st.emaFast.value && closeF > st.emaFast.value) || breakout)
      ) {
        if (ledger.placeBuy(c.asset, p.stagePct, c.t) !== null) {
          decision = { action: 'buy', pct: p.stagePct };
          debug.push({ step, asset: c.asset, action: 'buy', reason: 'stage-2-reclaim/breakout' });
          st.stages += 1;
        }
      }
    } else if (!pending) {
      // 5. Flat: enter only on a confirmed trend + breakout, after warmup,
      //    outside cooldown, early enough in the window, within the cap.
      const warm = step >= p.slowPeriod && st.closes.length >= p.slowPeriod;
      if (
        warm &&
        step <= p.noEntryAfterStep &&
        step > st.cooldownUntilStep &&
        trendUp &&
        breakout &&
        aboveFast &&
        strongMomentum &&
        totalAllocPct() + p.stagePct <= p.maxTotalAllocPct
      ) {
        if (ledger.placeBuy(c.asset, p.stagePct, c.t) !== null) {
          decision = { action: 'buy', pct: p.stagePct };
          debug.push({ step, asset: c.asset, action: 'buy', reason: 'breakout-entry' });
          st.stages = 1;
          st.entryStep = step;
          st.peakClose = closeF;
        }
      }
    }

    // 6. Advance indicators with this close.
    st.emaFast.update(closeF);
    st.emaSlow.update(closeF);
    st.closes.push(closeF);
    return decision;
  }

  return { decide, params: p, ledger, debug };
}
