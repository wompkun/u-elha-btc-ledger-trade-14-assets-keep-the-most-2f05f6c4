// Shadow ledger: the bot's own mirror of the harness ledger, in exact BigInt.
// It re-implements the rules in RULES.txt (0.3% fee, fills at the next candle's
// open, total holdings E = BTC balance + positions at latest closes) so the bot
// can size orders and track entries/exits without any balance feed.
// One pending order per asset at most: a decision fills at the next step's open,
// before that step's first line; an order whose asset has no candle at the next
// step does not fill and is dropped.

export const PBTC_PER_BTC = 10n ** 12n;
export const START_PBTC = 1_000_000_000_000n;
export const FEE_BPS = 30n;
export const BPS = 10_000n;
export const STEP_MS = 900_000;

const QTY_PER_UNIT = 10n ** 12n;

type Pending =
  | { kind: 'buy'; asset: string; spend: bigint; t: number }
  | { kind: 'sell'; asset: string; qty: bigint; t: number };

interface Position {
  qty: bigint;
  costPbtc: bigint; // total BTC spent (before fee) to build this position
}

export class Ledger {
  btcBalance: bigint = START_PBTC;
  private positions = new Map<string, Position>();
  private latestClose = new Map<string, bigint>();
  private pending = new Map<string, Pending>();

  /** BTC balance + every position valued at its latest close, no fee. */
  totalHoldings(): bigint {
    let total = this.btcBalance;
    for (const [asset, pos] of this.positions) {
      const close = this.latestClose.get(asset);
      if (close !== undefined && pos.qty > 0n) total += (pos.qty * close) / QTY_PER_UNIT;
    }
    return total;
  }

  setClose(asset: string, close: bigint): void {
    this.latestClose.set(asset, close);
  }

  latestCloseOf(asset: string): bigint | null {
    return this.latestClose.get(asset) ?? null;
  }

  positionQty(asset: string): bigint {
    return this.positions.get(asset)?.qty ?? 0n;
  }

  /** Volume-weighted average entry price in pBTC per whole unit, or null. */
  avgEntryPrice(asset: string): bigint | null {
    const pos = this.positions.get(asset);
    if (!pos || pos.qty === 0n) return null;
    return (pos.costPbtc * QTY_PER_UNIT) / pos.qty;
  }

  hasPending(asset: string): boolean {
    return this.pending.has(asset);
  }

  /** Spend of a buy of pct% of total holdings. */
  buySpend(pct: number): bigint {
    return (this.totalHoldings() * BigInt(pct)) / 100n;
  }

  private pendingBuySpend(): bigint {
    let s = 0n;
    for (const p of this.pending.values()) if (p.kind === 'buy') s += p.spend;
    return s;
  }

  canBuy(pct: number): boolean {
    return this.buySpend(pct) <= this.btcBalance - this.pendingBuySpend();
  }

  /** Queue a buy; returns the spend, or null when it cannot be afforded. */
  placeBuy(asset: string, pct: number, t: number): bigint | null {
    if (this.pending.has(asset)) return null;
    const spend = this.buySpend(pct);
    if (spend > this.btcBalance - this.pendingBuySpend()) return null;
    this.pending.set(asset, { kind: 'buy', asset, spend, t });
    return spend;
  }

  /** Quantity a sell of pct% would move (whole position when that is smaller). */
  sellQty(asset: string, pct: number): bigint {
    const pos = this.positions.get(asset);
    if (!pos || pos.qty === 0n) return 0n;
    const close = this.latestClose.get(asset);
    if (close === undefined) return 0n;
    const want = (this.totalHoldings() * BigInt(pct)) / 100n;
    let qty = (want * QTY_PER_UNIT) / close;
    let held = pos.qty;
    for (const p of this.pending.values()) {
      if (p.kind === 'sell' && p.asset === asset) held -= p.qty;
    }
    if (held <= 0n) return 0n;
    if (qty >= held) qty = held;
    return qty;
  }

  /** Queue a sell; returns the quantity, or null when nothing can be sold. */
  placeSell(asset: string, pct: number, t: number): bigint | null {
    if (this.pending.has(asset)) return null;
    const qty = this.sellQty(asset, pct);
    if (qty === 0n) return null;
    this.pending.set(asset, { kind: 'sell', asset, qty, t });
    return qty;
  }

  /**
   * Fill the pending order for `asset` at this candle's open, when this line is
   * the asset's next step after the decision. Returns the filled quantity (buy)
   * or the proceeds in pBTC (sell), or null when nothing fills (no pending
   * order, missed step, or a buy whose quantity floors to zero).
   */
  applyFill(asset: string, open: bigint, t: number): bigint | null {
    const p = this.pending.get(asset);
    if (!p) return null;
    this.pending.delete(asset);
    if (t !== p.t + STEP_MS) return null; // missed its next step: does not fill
    if (p.kind === 'buy') {
      const netSpend = (p.spend * (BPS - FEE_BPS)) / BPS;
      const qty = (netSpend * QTY_PER_UNIT) / open;
      if (qty === 0n) return null; // rejected at fill, takes no BTC
      this.btcBalance -= p.spend;
      const pos = this.positions.get(asset) ?? { qty: 0n, costPbtc: 0n };
      pos.qty += qty;
      pos.costPbtc += p.spend;
      this.positions.set(asset, pos);
      return qty;
    }
    const gross = (p.qty * open) / QTY_PER_UNIT;
    const proceeds = (gross * (BPS - FEE_BPS)) / BPS;
    this.btcBalance += proceeds;
    const pos = this.positions.get(asset);
    if (pos) {
      // Reduce cost basis pro-rata so avg entry stays meaningful.
      const remaining = pos.qty - p.qty;
      pos.costPbtc = remaining > 0n ? (pos.costPbtc * remaining) / pos.qty : 0n;
      pos.qty = remaining;
      if (pos.qty === 0n) this.positions.delete(asset);
      else this.positions.set(asset, pos);
    }
    return proceeds;
  }
}
