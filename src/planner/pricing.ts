/**
 * Per-call cost accounting — the source for the dashboard's token/cost-burn stat and the cost model
 * in docs/ARCHITECTURE.md §5 (docs/BACKLOG.md "Planner decision record"). Rates are 2026 list
 * prices per million tokens; cache reads and cache writes are billed at the documented multiples of
 * the input rate (read ≈ 0.1×, write ≈ 1.25×).
 *
 * Keyed by model-id prefix so the dated env ids (`claude-haiku-4-5-20251001`, `claude-sonnet-5`)
 * both resolve. An unknown model falls back to the most expensive known tier and is flagged by the
 * caller, so a mispriced call over-reports rather than hiding spend.
 */

export interface ModelRates {
  /** USD per 1M uncached input tokens. */
  readonly input: number;
  /** USD per 1M output tokens. */
  readonly output: number;
  /** USD per 1M cache-read input tokens. */
  readonly cacheRead: number;
  /** USD per 1M cache-write (creation) input tokens. */
  readonly cacheWrite: number;
}

/** Prefix → rates. Longest matching prefix wins. */
const RATES: readonly (readonly [string, ModelRates])[] = [
  ["claude-haiku-4-5", { input: 1.0, output: 5.0, cacheRead: 0.1, cacheWrite: 1.25 }],
  ["claude-haiku", { input: 1.0, output: 5.0, cacheRead: 0.1, cacheWrite: 1.25 }],
  ["claude-sonnet-5", { input: 2.0, output: 10.0, cacheRead: 0.2, cacheWrite: 2.5 }],
  ["claude-sonnet", { input: 3.0, output: 15.0, cacheRead: 0.3, cacheWrite: 3.75 }],
  ["claude-opus", { input: 5.0, output: 25.0, cacheRead: 0.5, cacheWrite: 6.25 }],
];

const FALLBACK: ModelRates = { input: 5.0, output: 25.0, cacheRead: 0.5, cacheWrite: 6.25 };

/** The rates for a model id, or the conservative fallback when it is unrecognised. */
export function ratesFor(model: string): { rates: ModelRates; known: boolean } {
  let best: { rates: ModelRates; prefix: string } | null = null;
  for (const [prefix, rates] of RATES) {
    if (model.startsWith(prefix) && (best === null || prefix.length > best.prefix.length)) {
      best = { rates, prefix };
    }
  }
  return best ? { rates: best.rates, known: true } : { rates: FALLBACK, known: false };
}

/** The raw usage fields the Anthropic API returns (the ones that carry a price). */
export interface RawUsage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_read_input_tokens?: number | null;
  readonly cache_creation_input_tokens?: number | null;
}

export interface CostBreakdown {
  /** Uncached input tokens (what the API reports as `input_tokens`). */
  readonly input: number;
  readonly output: number;
  /** Cache-read input tokens (billed cheaply; the "cached" figure for the log). */
  readonly cached: number;
  readonly cacheWritten: number;
  readonly costUsd: number;
  readonly modelKnown: boolean;
}

/** Compute the dollar cost and the token breakdown for one call. */
export function computeCost(model: string, usage: RawUsage): CostBreakdown {
  const { rates, known } = ratesFor(model);
  const input = usage.input_tokens;
  const output = usage.output_tokens;
  const cached = usage.cache_read_input_tokens ?? 0;
  const cacheWritten = usage.cache_creation_input_tokens ?? 0;
  const costUsd =
    (input * rates.input +
      output * rates.output +
      cached * rates.cacheRead +
      cacheWritten * rates.cacheWrite) /
    1_000_000;
  return { input, output, cached, cacheWritten, costUsd, modelKnown: known };
}
