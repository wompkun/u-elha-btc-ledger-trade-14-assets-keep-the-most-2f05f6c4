// Signal helpers. Floats only, for trend/price signals — never for money.
// Money (balances, quantities, spends) lives in ledger.ts as BigInt.

/** Exponential moving average. Seeded by the first value it sees. */
export class Ema {
  readonly alpha: number;
  private _value = 0;
  private _seeded = false;

  constructor(period: number) {
    if (period < 1) throw new Error('Ema period must be >= 1');
    this.alpha = 2 / (period + 1);
  }

  update(x: number): number {
    if (!this._seeded) {
      this._value = x;
      this._seeded = true;
    } else {
      this._value += this.alpha * (x - this._value);
    }
    return this._value;
  }

  get value(): number {
    return this._value;
  }

  get seeded(): boolean {
    return this._seeded;
  }
}

/** Max of the last `n` values (or fewer, when the series is shorter). */
export function highestOf(values: readonly number[], n: number): number {
  let best = -Infinity;
  const start = Math.max(0, values.length - n);
  for (let i = start; i < values.length; i++) if (values[i] > best) best = values[i];
  return best;
}

/** Min of the last `n` values (or fewer, when the series is shorter). */
export function lowestOf(values: readonly number[], n: number): number {
  let best = Infinity;
  const start = Math.max(0, values.length - n);
  for (let i = start; i < values.length; i++) if (values[i] < best) best = values[i];
  return best;
}
