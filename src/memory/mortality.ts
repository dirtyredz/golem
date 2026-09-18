/**
 * The learned fatal-stat anchor (ADR-017). The agent is not told which `stat_N` is life; it
 * discovers it by dying. Every `died` event carries `statsAtDeath`; a stat that is depleted at
 * death, death after death, is the one that predicts death. That correlation — and nothing
 * declared — is what the reflex layer's `flee-low-vital` rule is allowed to watch.
 *
 * Scoring: per death, each stat scores its depletion fraction `1 - (value - min) / (max - min)`
 * (1 = empty bar, 0 = full). The anchor is the stat with the highest mean depletion once at least
 * `MIN_DEATHS` deaths have been seen; its confidence is that mean, discounted by how few deaths
 * back it. A stat that is full at every death scores 0 and can never become the anchor.
 */

import type { StatDeclaration, StatId, StatReading, Unsubscribe } from "../adapter/index.js";

/** Deaths before any anchor is reported at all; one death is an anecdote. */
export const MIN_DEATHS = 2;

export interface MortalityAnchor {
  readonly stat: StatId;
  /** 0..1 — how consistently this stat was depleted at death. */
  readonly confidence: number;
  readonly deaths: number;
}

export interface MortalityRecord {
  readonly deaths: number;
  /** Summed depletion per stat across all deaths. */
  readonly depletion: readonly { readonly stat: StatId; readonly total: number }[];
}

export class MortalityLearner {
  private deaths = 0;
  private readonly depletion = new Map<StatId, number>();
  private readonly listeners = new Set<(anchor: MortalityAnchor | null) => void>();

  constructor(private readonly declared: readonly StatDeclaration[]) {}

  /** Fires after every recorded death with the anchor as it now stands. */
  onChange(listener: (anchor: MortalityAnchor | null) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  recordDeath(statsAtDeath: readonly StatReading[]): void {
    this.deaths += 1;
    this.accumulate(statsAtDeath);
    const anchor = this.anchor();
    for (const listener of this.listeners) listener(anchor);
  }

  private accumulate(statsAtDeath: readonly StatReading[]): void {
    for (const reading of statsAtDeath) {
      const decl = this.declared.find((d) => d.id === reading.id);
      const min = decl?.min ?? 0;
      const max = decl?.max ?? reading.max ?? 1;
      const span = max - min;
      const fraction = span > 0 ? 1 - Math.min(Math.max(reading.value - min, 0), span) / span : 0;
      this.depletion.set(reading.id, (this.depletion.get(reading.id) ?? 0) + fraction);
    }
  }

  anchor(): MortalityAnchor | null {
    if (this.deaths < MIN_DEATHS) return null;
    let best: { stat: StatId; mean: number } | null = null;
    for (const [stat, total] of this.depletion) {
      const mean = total / this.deaths;
      if (best === null || mean > best.mean) best = { stat, mean };
    }
    if (best === null || best.mean <= 0) return null;
    // Discount thin evidence: two deaths cap confidence at 2/3, ten at ~0.91.
    const support = this.deaths / (this.deaths + 1);
    return { stat: best.stat, confidence: best.mean * support, deaths: this.deaths };
  }

  toRecord(): MortalityRecord {
    return {
      deaths: this.deaths,
      depletion: [...this.depletion].map(([stat, total]) => ({ stat, total })),
    };
  }

  load(record: MortalityRecord): void {
    this.deaths = record.deaths;
    this.depletion.clear();
    for (const { stat, total } of record.depletion) this.depletion.set(stat, total);
  }
}
