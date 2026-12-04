// Line loop for the btc-ledger/v1 protocol: one JSON candle per line on stdin,
// exactly one JSON decision per line on stdout, in lockstep; exit on stdin EOF.
// Unparseable lines and lines missing fields are answered with a hold (the
// harness counts any non-decision as a hold). Nothing else is ever written.
import { createBot } from './strategy.ts';
import type { Candle } from './strategy.ts';

export async function runBot(): Promise<void> {
  const bot = createBot();
  const HOLD = '{"action":"hold"}\n';
  let rest: Buffer = Buffer.alloc(0);

  async function answer(line: string): Promise<void> {
    let out = HOLD;
    try {
      const x = JSON.parse(line) as unknown;
      if (x !== null && typeof x === 'object') {
        const o = x as Record<string, unknown>;
        if (
          typeof o['asset'] === 'string' &&
          typeof o['t'] === 'number' &&
          typeof o['open'] === 'string' &&
          typeof o['high'] === 'string' &&
          typeof o['low'] === 'string' &&
          typeof o['close'] === 'string'
        ) {
          const c: Candle = {
            asset: o['asset'] as string,
            t: o['t'] as number,
            open: BigInt(o['open'] as string),
            high: BigInt(o['high'] as string),
            low: BigInt(o['low'] as string),
            close: BigInt(o['close'] as string),
          };
          const d = bot.decide(c);
          out = d.action === 'hold' ? HOLD : `{"action":"${d.action}","pct":${d.pct}}\n`;
        }
      }
    } catch {
      out = HOLD;
    }
    if (!process.stdout.write(out)) {
      await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
    }
  }

  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      await answer(rest.subarray(0, nl).toString('utf8'));
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) await answer(rest.toString('utf8'));
}
