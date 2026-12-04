# BTC Ledger Bot — Trade 14 Assets, Keep the Most BTC

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/wompkun/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/wompkun/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A paper-money trading bot for the [make.fun](https://make.fun) competition
**BTC Ledger: Trade 14 Assets, Keep the Most BTC** ($50). It starts with
1 BTC, trades ETH, SOL and RAY against BTC on 15-minute candles, pays a
0.3% fee per trade, and is scored on final BTC x (1 - worst drawdown).

Referral: `jk303ka9`.

## Strategy (short version)

Trade rarely, only with the trend, and let winners run. Entry needs all of:
fast EMA (12) above slow EMA (48), a new 48-step high (+0.1%), +1.5% momentum
over 24 steps, and price above the fast EMA — then one buy of 25% of total
holdings. Exit the whole position on take-profit +10%, trailing stop -5%
from the peak, or hard stop -3% from entry. Full rules, parameters and the
practice-window evidence: [STRATEGY.md](STRATEGY.md).

## Practice result

Practice window 1-4 Dec 2026 (288 steps, local replay of the harness rules):
final BTC **1.0493**, worst drawdown **1.20%**, score **1.0367**, **4 trades**.

## Run

Requires Node 22+ (the grader runs Node 22.23.4; TypeScript runs as-is):

```sh
node main.ts
```

Reads one JSON candle per line on stdin, writes exactly one JSON decision
(`{"action":"hold"}` or `{"action":"buy","pct":N}` / `{"action":"sell","pct":N}`)
per line on stdout, exits on stdin EOF. Deterministic, no network, no
randomness. All money math is exact `BigInt` in pBTC; floats are used only
for signals.

## Layout

- `main.ts` — entrypoint
- `src/main.ts` — stdin/stdout line loop
- `src/strategy.ts` — entry/exit rules and parameters
- `src/ledger.ts` — shadow ledger (BigInt)
- `src/indicators.ts` — EMA and rolling-high helpers
- `test/` — unit tests: `node --test "test/*.test.ts"`

## License

MIT — see [LICENSE](LICENSE).
