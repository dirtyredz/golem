/**
 * The optimizer (ROADMAP P4, ARCHITECTURE §2 layer 4). It tunes the reflex param schema against the
 * full progress-per-effort fitness (`fitness.ts`) with a cheap two-phase search: a UCB1 bandit over
 * discrete strategy presets (`bandit.ts` + `candidates.ts`) to find the best region, then coordinate
 * hill-climbing (`hillclimb.ts`) to refine the continuous values. **No LLM, ever** (ADR-001; the
 * `.oxlintrc.json` clean-room override covers `src/optimizer/`).
 *
 * It does NOT accept, revert, or version anything — it only PROPOSES a candidate param set into the
 * P3 ratchet's candidate slot (`setParamCandidate`) and reads the outcome log for the reward. The
 * ratchet owns trial/accept/revert and the death-spiral safety net (ADR-027); the optimizer owns the
 * search direction. The two never fight: the optimizer proposes only when the ratchet has no candidate
 * pending, so it never clobbers a trial in flight.
 *
 * `step()` is called on a slow timer by the composition root (like the flush timer) — never per tick
 * or per decision. It is the whole control surface: score the resolved trial, learn from it, propose
 * the next candidate.
 */

import type { OutcomeLog } from "../memory/outcome-log.js";
import { applyParamPatch, type ReflexParamPatch, type ReflexParams } from "../reflex/params.js";
import { Bandit } from "./bandit.js";
import { CANDIDATE_IDS, candidatePatch } from "./candidates.js";
import { optimizerFitness } from "./fitness.js";
import {
  initHillClimb,
  proposeHillClimb,
  reportHillClimb,
  type HillClimbState,
} from "./hillclimb.js";
import {
  openOptimizerStore,
  type OptimizerPhase,
  type OptimizerState,
  type OptimizerStore,
} from "./optimizer-store.js";

/** The slice of the P3 ratchet the optimizer needs — it proposes candidates and reads pending state. */
export interface OptimizerRatchet {
  setParamCandidate(patch: ReflexParamPatch): Promise<void>;
  snapshot(): { readonly paramPending: boolean };
}

export interface OptimizerOptions {
  readonly outcomeLog: Pick<OutcomeLog, "all">;
  readonly ratchet: OptimizerRatchet;
  /** The param set hill-climbing refines from — the live last-good at startup (`params.current`). */
  readonly baseParams: ReflexParams;
  readonly store?: OptimizerStore;
  readonly dataDir?: string;
  readonly worldId?: string;
  readonly log: (line: string) => void;
  /** Decisions that must accrue in a trial's window before it is scored (signal floor). Default 4. */
  readonly minTrialDecisions?: number;
  /** Times each preset arm is trialed before the search moves on to hill-climbing. Default 2. */
  readonly banditMinPulls?: number;
  /** UCB1 exploration constant (passed through to the bandit). */
  readonly ucbC?: number;
}

export interface OptimizerSnapshot {
  readonly phase: OptimizerPhase;
  readonly onTrial: string | null;
  readonly seqAtProposal: number;
  readonly bestPreset: string | null;
  readonly hillclimbKeyIndex: number | null;
}

export interface Optimizer {
  /** Score the resolved trial, learn from it, and propose the next candidate. Idempotent while a
   * candidate is still pending in the ratchet. */
  step(): Promise<void>;
  persist(): Promise<void>;
  snapshot(): OptimizerSnapshot;
}

export async function startOptimizer(options: OptimizerOptions): Promise<Optimizer> {
  const { outcomeLog, ratchet, baseParams, log } = options;
  const minTrialDecisions = options.minTrialDecisions ?? 4;
  const banditMinPulls = options.banditMinPulls ?? 2;
  const store =
    options.store ??
    (options.dataDir !== undefined && options.worldId !== undefined
      ? openOptimizerStore({ dataDir: options.dataDir, worldId: options.worldId })
      : undefined);

  const persisted = store ? await store.load() : null;
  // The constructor restores per-arm statistics and drops any arm no longer in the catalogue.
  const bandit = new Bandit(CANDIDATE_IDS, options.ucbC, persisted?.bandit);
  let phase: OptimizerPhase = persisted?.phase ?? "bandit";
  let hillclimb: HillClimbState | null = persisted?.hillclimb ?? null;
  let onTrial: string | null = persisted?.onTrial ?? null;
  let seqAtProposal = persisted?.seqAtProposal ?? 0;
  if (persisted) {
    log(`optimizer restored: phase ${phase}${onTrial ? `, "${onTrial}" on trial` : ""}`);
  }

  function snapshotState(): OptimizerState {
    return {
      version: 1,
      phase,
      bandit: bandit.toState(),
      hillclimb,
      onTrial,
      seqAtProposal,
    };
  }

  async function persist(): Promise<void> {
    if (store) await store.save(snapshotState());
  }

  /** Fold the resolved trial's reward into the active search phase, transitioning when the bandit is done. */
  function observe(id: string, reward: number): void {
    if (phase === "bandit") {
      bandit.update(id, reward);
      if (bandit.allSampled(banditMinPulls)) {
        const best = bandit.best() ?? "baseline";
        hillclimb = initHillClimb(
          applyParamPatch(baseParams, candidatePatch(best)),
          bandit.meanReward(best),
        );
        phase = "hillclimb";
        log(`optimizer → hill-climb from preset "${best}" (mean reward ${reward.toFixed(3)})`);
      }
      return;
    }
    hillclimb = reportHillClimb(hillclimb ?? initHillClimb(baseParams), reward);
  }

  /** The next candidate to trial: a full param set (every key), so it lands exactly as intended
   * regardless of the ratchet's current last-good. */
  function pickNext(): { readonly id: string; readonly patch: ReflexParamPatch } {
    if (phase === "bandit") {
      const id = bandit.select();
      const params = applyParamPatch(baseParams, candidatePatch(id));
      return { id, patch: { ...params } };
    }
    const state = hillclimb ?? initHillClimb(baseParams);
    hillclimb = state;
    const { params } = proposeHillClimb(state);
    return { id: `hc-${state.keyIndex}${state.direction === 1 ? "+" : "-"}`, patch: { ...params } };
  }

  return {
    async step(): Promise<void> {
      if (ratchet.snapshot().paramPending) return; // a trial is in flight — never clobber it.
      const records = outcomeLog.all();
      if (onTrial !== null) {
        const decisionsInWindow = records.filter(
          (r) => r.seq >= seqAtProposal && r.kind === "decision",
        ).length;
        if (decisionsInWindow < minTrialDecisions) return; // let more signal accrue first.
        const reward = optimizerFitness(records, seqAtProposal).score;
        log(`optimizer trial "${onTrial}" scored ${reward.toFixed(3)}`);
        observe(onTrial, reward);
        onTrial = null;
      }
      const proposal = pickNext();
      seqAtProposal = records.length;
      onTrial = proposal.id;
      await ratchet.setParamCandidate(proposal.patch);
      log(`optimizer proposed "${proposal.id}" (phase ${phase})`);
      await persist();
    },
    persist,
    snapshot(): OptimizerSnapshot {
      return {
        phase,
        onTrial,
        seqAtProposal,
        bestPreset: bandit.best(),
        hillclimbKeyIndex: hillclimb?.keyIndex ?? null,
      };
    },
  };
}
