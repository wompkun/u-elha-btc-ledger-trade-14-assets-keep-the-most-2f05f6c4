# STRATEGY.md — BTC Ledger bot

Entry for `u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`
("BTC Ledger: Trade 14 Assets, Keep the Most BTC"). Paper-money bot trading
ETH, SOL and RAY against BTC on 15-minute candles. Score = final BTC x
(1 - worst drawdown); at least one filled trade is required to take a prize.

## Idea in one paragraph

Trade rarely, only with the trend, and let winners run. The winning pattern
in the nearest family (btc-race 24h finals) was 2-4 trades per day: buy once,
hold, bank ~+4-5%, keep max drawdown under ~1.5%. Every trade pays 0.3%, so
a round trip costs ~0.6% before it earns anything, and the score punishes
drawdown as heavily as it rewards return. This bot therefore enters only on
a confirmed uptrend plus a real momentum burst, in a single 25% stage, and
exits the whole position on a wide take-profit, a wide trailing stop, or a
hard stop. No scalping, no grid, no averaging down.

## Entry (per asset, independently)

All conditions must hold on the candle's close:

1. **Warmup** — at least 48 closes seen (slow-EMA length).
2. **Trend** — fast EMA (12 steps = 3h) above slow EMA (48 steps = 12h).
3. **Breakout** — close at least 0.1% above the highest close of the previous
   48 steps (12h high).
4. **Momentum** — close at least 1.5% above the close 24 steps (6h) ago.
5. **Above trend** — close above the fast EMA.
6. **Timing** — step index <= 264 (no entries in the last 24 steps = 6h).
7. **Capacity** — no pending order for the asset, no open position, not in
   the 12-step post-exit cooldown, and total invested + 25% <= 75% of total
   holdings.

On entry the bot buys **25% of total holdings** in that asset. One stage
only (`maxStages: 1`): a second, staged add was tested on the practice
window and rejected — it doubled into choppy periods and cost more
drawdown than it earned (see "Parameter selection" below). The stage-2 code
path is kept, parameter-gated, for tuning.

## Exit (whole position, sell 100%)

Checked on every candle while holding, first match wins:

- **Take-profit** — close >= average entry price x 1.10.
- **Trailing stop** — close <= highest close since entry x 0.95.
- **Hard stop** — close <= average entry price x 0.97.
- No exit on EMA cross-down: in choppy markets that whipsawed the bot into
  locking in small losses; the hard stop and trailing stop are the exits.

After an exit the asset is in cooldown for 12 steps before it can re-enter.

## Ledger and sizing (exact arithmetic)

The bot keeps its own shadow ledger in `BigInt` (pBTC, 10^-12 BTC), mirroring
the harness rules exactly: buys spend `floor(E x pct / 100)` and fill at the
next candle's open less the 0.3% fee; sells move `floor(E x pct / 100)` worth
at the latest close (or the whole position) and pay out at the next open
less the fee. Total holdings E = BTC balance + positions at latest closes.
Prices are integer strings; all money math is `BigInt`. Floats are used only
for signals (EMA values, ratios like close / average-entry), never for money.

Fills are applied when the asset's next candle line arrives, at that line's
open. An order whose asset has no candle at the next step is dropped, never
filled late. The bot's view of E can differ trivially from the harness's
within a step (fills for other assets land before the step's first line is
sent, but the bot only learns their opens when their lines arrive); that
difference is a fraction of a percent and only affects sizing, never the
signal logic.

## Determinism and limits

- No randomness, no network, no clock, no environment input: the same
  candles always produce the same decisions.
- One decision per input line, answered before the next line is read; exits
  cleanly on stdin EOF; stderr is silent.
- Fast: milliseconds per line; far inside the 300 s wall budget for 864 lines.

## Parameter selection (practice window, 1-4 Dec 2026, 288 steps)

The practice window was a slow grind up (+7-10% per asset, trough-to-peak
+11-14%). Parameter variants were compared with a local replay of the
harness rules, then confirmed with `grade-local`. The chosen set was picked
for robustness across both halves of the window, not for the best full-window
number: the highest-scoring variant (two stages, score 1.0510) lost 1.75% of
score in the choppy first half; the chosen set scores 1.0367 full-window
with max drawdown 1.20% and only 4 trades, and stays near-flat (score
0.9929) in the choppy half versus 0.9825 for the two-stage variant.

Final parameters (`src/strategy.ts`, `DEFAULT_PARAMS`): fast EMA 12, slow
EMA 48, breakout window 48, momentum window 24 / min +1.5%, breakout margin
+0.1%, stage 25%, maxStages 1, take-profit +10%, trailing stop 5%, hard stop
-3%, cooldown 12 steps, no entries after step 264, max total allocation 75%.

Practice result (local replay, to be confirmed by `grade-local`): final BTC
1.0493, worst drawdown 1.20%, score 1.0367, 4 trades (2 buys + 2 sells).

## Files

- `main.ts` — entrypoint (Node 22, TypeScript run as-is).
- `src/main.ts` — stdin/stdout line loop.
- `src/strategy.ts` — entry/exit rules and parameters.
- `src/ledger.ts` — shadow ledger (BigInt).
- `src/indicators.ts` — EMA and rolling-high helpers (floats, signals only).
- `test/` — unit tests (`node --test "test/*.test.ts"`).
