/**
 * Last-good vs. candidate versioning (ARCHITECTURE §3). Every mutable thing the agent can change —
 * a reflex param set, a skill's source — has exactly TWO live versions here: the last-good one that
 * is known not to regress, and the candidate on trial. Mutations always target the candidate;
 * promotion to last-good is explicit and logged; a revert throws the candidate away.
 *
 * This is a pure data holder — no I/O, no clock, no game. The ratchet drives it and decides WHEN to
 * promote or revert; `ratchet-store.ts` serialises it. Version tags are opaque strings ("g0"/"c3")
 * that only order changes — they name nothing about the game.
 */

/** A serialisable snapshot of one version store, for `ratchet-store.ts`. */
export interface VersionRecord<T> {
  readonly lastGood: T;
  readonly candidate: T;
  readonly lastGoodRev: number;
  readonly candidateRev: number;
  /** True when the candidate has diverged from last-good and is awaiting evaluation. */
  readonly pending: boolean;
}

/**
 * Two versions of one value. `T` must be treated as immutable by callers (params are frozen; skill
 * source is a string) — the store never mutates a `T`, only swaps which one is held.
 */
export class VersionStore<T> {
  private lastGoodValue: T;
  private candidateValue: T;
  private lastGoodRevN: number;
  private candidateRevN: number;
  private pendingFlag = false;

  constructor(initial: T, record?: VersionRecord<T>) {
    if (record) {
      this.lastGoodValue = record.lastGood;
      this.candidateValue = record.candidate;
      this.lastGoodRevN = record.lastGoodRev;
      this.candidateRevN = record.candidateRev;
      this.pendingFlag = record.pending;
    } else {
      this.lastGoodValue = initial;
      this.candidateValue = initial;
      this.lastGoodRevN = 0;
      this.candidateRevN = 0;
    }
  }

  get lastGood(): T {
    return this.lastGoodValue;
  }

  get candidate(): T {
    return this.candidateValue;
  }

  /** True once a candidate has diverged from last-good (something to evaluate / revert). */
  get pending(): boolean {
    return this.pendingFlag;
  }

  /** Opaque version tag of the last-good value (e.g. "g2"). */
  get lastGoodVersion(): string {
    return `g${this.lastGoodRevN}`;
  }

  /** Opaque version tag of the candidate value (e.g. "c5"). */
  get candidateVersion(): string {
    return `c${this.candidateRevN}`;
  }

  /** Put a new candidate on trial. Bumps the candidate revision and marks the store pending. */
  setCandidate(value: T): void {
    this.candidateValue = value;
    this.candidateRevN += 1;
    this.pendingFlag = true;
  }

  /** Accept the candidate as the new last-good. No-op if nothing is pending. */
  promote(): void {
    if (!this.pendingFlag) return;
    this.lastGoodValue = this.candidateValue;
    this.lastGoodRevN += 1;
    this.pendingFlag = false;
  }

  /** Throw the candidate away and restore last-good. No-op if nothing is pending. */
  revert(): void {
    if (!this.pendingFlag) return;
    this.candidateValue = this.lastGoodValue;
    this.candidateRevN += 1;
    this.pendingFlag = false;
  }

  toRecord(): VersionRecord<T> {
    return {
      lastGood: this.lastGoodValue,
      candidate: this.candidateValue,
      lastGoodRev: this.lastGoodRevN,
      candidateRev: this.candidateRevN,
      pending: this.pendingFlag,
    };
  }
}
