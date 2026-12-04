# BTC Ledger bot — implementation plan (short)

Goal: trend-following paper-money bot, score = F x (1-D), practice target F>1.04, D<1.5%, few trades.

Files (build dir root = repo root):
- `main.ts` — entrypoint: stdin line loop, JSON parse, delegate to bot, write one line out.
- `src/indicators.ts` — float EMA + rolling-high helpers (signals only, never money).
- `src/ledger.ts` — shadow ledger in BigInt mirroring RULES: balances, positions, pending
  orders, fills at next open, total holdings E, buy spend, sell qty, fee 0.3%.
- `src/strategy.ts` — per-asset state machine + params (defaults tuned on practice data,
  chosen for robustness not max overfit): EMA12>EMA48 + new 24-step high -> buy 25%;
  stage-2 dip-buy 25% (max 50%/asset); exit all on TP +5% vs avg entry, trailing -2.5%
  from peak, hard SL -2.5%, or EMA fast<slow; 12-step re-entry cooldown; no entries after step 264.
- `test/*.test.ts` — node:test unit tests (TDD: written before implementation).
- `STRATEGY.md`, `README.md` (live make.fun badges only), `LICENSE` (MIT), `.makefun/owner.json`.

Verification: local replay harness in /tmp (own implementation from RULES) for param sweeps;
authoritative check = `grade-local --driver process` in kit dir; compare replay score vs
grade-local score (must match); determinism = two runs identical; baseline momentum graded
for comparison. No repo/push/submit/signing in this session (parent's job).
