/**
 * The learning ratchet (ARCHITECTURE §3, ROADMAP P3). It lives OUTSIDE the avatar — in the Node
 * process and on disk — and gives George a way to improve without getting worse, plus an escape
 * hatch from ruts. It ties together the pieces in this folder:
 *
 *  - `versions.ts` — last-good vs. candidate for the two mutable things (reflex param sets, skills).
 *  - `fitness.ts` / `regression.ts` — a minimal deaths-based epoch fitness and the revert-on-regression
 *    decision (the full fitness function is P4's optimizer).
 *  - `spiral.ts` — the death-spiral guard: K net-negative respawns → force-revert all + one `rethink`.
 *  - `stuck.ts` — the no-progress detector: a thrashing (but not dying) agent → `rethink`.
 *  - `ratchet-store.ts` — persistence, so all of the above survives death AND restart.
 *
 * It NEVER lets the LLM overwrite itself or the hard invariants (docs/GOTCHAS.md "Learning loop"):
 * the planner may set a candidate (via the optimizer, P4) or author a skill; the ratchet decides
 * promote/revert. Numeric params move only through `reflex/params.ts`'s typed store. Persistence
 * happens BEFORE a mutation, never only after, so a crash can never lose last-good.
 */

import type { AdapterEvent, GameAdapter } from "../adapter/index.js";
import type { OutcomeLog } from "../memory/outcome-log.js";
import type {
  DecisionPayload,
  RevertPayload,
  RevertSubject,
  RevertTrigger,
} from "../memory/outcome-log-types.js";
import {
  applyParamPatch,
  type ReflexParamPatch,
  type ReflexParams,
  type ReflexParamStore,
} from "../reflex/params.js";
import { EPOCH_RESPAWNS } from "./constants.js";
import { fitnessFromRecords, type EpochFitness } from "./fitness.js";
import { openRatchetStore, type RatchetState, type RatchetStore } from "./ratchet-store.js";
import { evaluateRegression } from "./regression.js";
import { SpiralGuard, type SpiralGuardOptions } from "./spiral.js";
import { StuckDetector, type StuckDetectorOptions } from "./stuck.js";
import { VersionStore } from "./versions.js";

export interface LearningRatchetOptions {
  /** The live reflex param store — the ratchet reverts/applies param sets through it (ADR-007). */
  readonly params: ReflexParamStore;
  /** The episodic log: the ratchet appends `died`/`respawned`/`revert` and reads fitness from it. */
  readonly outcomeLog: OutcomeLog;
  /** Persistence; defaults to a per-world `ratchet.json` when `dataDir`/`worldId` are given instead. */
  readonly store?: RatchetStore;
  readonly dataDir?: string;
  readonly worldId?: string;
  /** Subscribe internally to this adapter's events; omit to drive the ratchet by `onEvent` directly. */
  readonly agent?: Pick<GameAdapter, "subscribe">;
  /** Raise a planner rethink (the spiral guard and the stuck detector both call this). */
  readonly onRethink?: () => void;
  /** Write a reverted skill's last-good source back to disk (wired to `writeSkill` in index.ts). */
  readonly restoreSkill?: (id: string, source: string) => Promise<void> | void;
  readonly log: (line: string) => void;
  /** Deaths per evaluation epoch (default `EPOCH_RESPAWNS`). */
  readonly epochRespawns?: number;
  readonly spiral?: SpiralGuardOptions;
  readonly stuck?: StuckDetectorOptions;
  /** Seed the param last-good fitness baseline (tests); otherwise the first clean epoch sets it. */
  readonly initialBaseline?: EpochFitness | null;
}

export interface RatchetSnapshot {
  readonly paramPending: boolean;
  readonly paramLastGoodVersion: string;
  readonly paramCandidateVersion: string;
  readonly deathsThisEpoch: number;
  readonly spiralConsecutive: number;
  readonly baseline: EpochFitness | null;
}

export interface LearningRatchet {
  /** Put a reflex param patch on trial as the candidate (the optimizer's seam, P4; and tests). */
  setParamCandidate(patch: ReflexParamPatch): Promise<void>;
  /** The loop notifies the ratchet when it (re)authors a skill, with the source it replaced. */
  noteSkillAuthored(id: string, previousSource: string | null, newSource: string): Promise<void>;
  /** The loop notifies the ratchet of each planner decision (drives the stuck detector). */
  noteDecision(decision: DecisionPayload): void;
  /** Feed one adapter event (died/respawned/session). Wired from `subscribe` when `agent` is given. */
  onEvent(event: AdapterEvent): void;
  persist(): Promise<void>;
  stop(): void;
  snapshot(): RatchetSnapshot;
}

export async function startLearningRatchet(
  options: LearningRatchetOptions,
): Promise<LearningRatchet> {
  const { params, outcomeLog, log } = options;
  const epochRespawns = options.epochRespawns ?? EPOCH_RESPAWNS;
  const store =
    options.store ??
    (options.dataDir !== undefined && options.worldId !== undefined
      ? openRatchetStore({ dataDir: options.dataDir, worldId: options.worldId })
      : undefined);

  const spiral = new SpiralGuard(options.spiral);
  const stuck = new StuckDetector(options.stuck);

  let paramVersions: VersionStore<ReflexParams>;
  const skillVersions = new Map<string, VersionStore<string>>();
  let baseline: EpochFitness | null = options.initialBaseline ?? null;
  let seqAtCandidate: number;
  let deathsThisEpoch = 0;
  let lifeStartTick: number | null = null;

  const persisted = store ? await store.load() : null;
  if (persisted) {
    paramVersions = new VersionStore(params.current, persisted.params);
    // Make the live config match the candidate that was on trial when we stopped.
    params.set(paramVersions.candidate);
    baseline = persisted.paramBaseline;
    for (const [id, record] of Object.entries(persisted.skills)) {
      skillVersions.set(id, new VersionStore(record.candidate, record));
    }
    seqAtCandidate = persisted.seqAtCandidate;
    deathsThisEpoch = persisted.deathsThisEpoch;
    log(
      `ratchet restored: params ${paramVersions.lastGoodVersion}/${paramVersions.candidateVersion}` +
        `${paramVersions.pending ? " (candidate pending)" : ""}, ` +
        `${skillVersions.size} skill version(s), epoch ${deathsThisEpoch}/${epochRespawns}`,
    );
  } else {
    paramVersions = new VersionStore(params.current);
    seqAtCandidate = outcomeLog.all().length;
  }

  function snapshotState(): RatchetState {
    const skills: Record<string, ReturnType<VersionStore<string>["toRecord"]>> = {};
    for (const [id, version] of skillVersions) skills[id] = version.toRecord();
    return {
      version: 1,
      params: paramVersions.toRecord(),
      paramBaseline: baseline,
      skills,
      seqAtCandidate,
      deathsThisEpoch,
    };
  }

  async function persist(): Promise<void> {
    if (!store) return;
    await store.save(snapshotState());
  }

  function persistSoon(): void {
    void persist().catch((error: unknown) =>
      log(`ratchet persist failed: ${(error as Error).message}`),
    );
  }

  function emitRevert(
    subject: RevertSubject,
    from: string,
    to: string,
    trigger: RevertTrigger,
    before: number,
    after: number,
    tick: number,
  ): void {
    const payload: RevertPayload = {
      subject,
      fromVersion: from,
      toVersion: to,
      trigger,
      fitnessBefore: before,
      fitnessAfter: after,
    };
    outcomeLog.append("revert", payload, tick);
    log(
      `revert ${subject.kind} ${subject.id}: ${from} → ${to} (${trigger}, ` +
        `fitness ${before.toFixed(0)} → ${after.toFixed(0)})`,
    );
  }

  function resetEpoch(): void {
    seqAtCandidate = outcomeLog.all().length;
    deathsThisEpoch = 0;
  }

  /** Force every pending candidate back to last-good (the spiral guard's hammer). */
  async function forceRevertAll(
    trigger: RevertTrigger,
    candidateFitness: EpochFitness,
    tick: number,
  ): Promise<void> {
    // Persist BEFORE mutating so a crash mid-revert still has durable last-good (GOTCHAS).
    await persist();
    const after = baseline?.meanSurvivalTicks ?? 0;
    if (paramVersions.pending) {
      emitRevert(
        { kind: "param_set", id: "reflex" },
        paramVersions.candidateVersion,
        paramVersions.lastGoodVersion,
        trigger,
        candidateFitness.meanSurvivalTicks,
        after,
        tick,
      );
      paramVersions.revert();
      params.set(paramVersions.lastGood);
    }
    for (const [id, version] of skillVersions) {
      if (!version.pending) continue;
      emitRevert(
        { kind: "skill", id },
        version.candidateVersion,
        version.lastGoodVersion,
        trigger,
        candidateFitness.meanSurvivalTicks,
        after,
        tick,
      );
      version.revert();
      try {
        await options.restoreSkill?.(id, version.lastGood);
      } catch (error) {
        log(`skill restore failed (${id}): ${(error as Error).message}`);
      }
    }
    spiral.reset();
    resetEpoch();
    await persist();
  }

  /** Evaluate the param candidate at the epoch boundary: promote it, or revert on regression. */
  async function evaluateEpoch(tick: number): Promise<void> {
    const candidateFitness = fitnessFromRecords(outcomeLog.all(), seqAtCandidate);

    if (!paramVersions.pending) {
      // No candidate on trial — a clean epoch establishes/refreshes the last-good baseline so a
      // future candidate can be judged against something.
      if (baseline === null) baseline = candidateFitness;
      resetEpoch();
      persistSoon();
      return;
    }

    if (baseline === null) {
      // First candidate with no baseline: accept it as the baseline rather than blind-reverting.
      paramVersions.promote();
      baseline = candidateFitness;
      log(`ratchet baseline established at ${paramVersions.lastGoodVersion}`);
      resetEpoch();
      await persist();
      return;
    }

    const verdict = evaluateRegression(candidateFitness, baseline);
    if (verdict.regressed) {
      await persist();
      emitRevert(
        { kind: "param_set", id: "reflex" },
        paramVersions.candidateVersion,
        paramVersions.lastGoodVersion,
        verdict.trigger,
        candidateFitness.meanSurvivalTicks,
        baseline.meanSurvivalTicks,
        tick,
      );
      paramVersions.revert();
      params.set(paramVersions.lastGood);
    } else {
      paramVersions.promote();
      baseline = candidateFitness;
      log(`ratchet promoted candidate to ${paramVersions.lastGoodVersion}`);
    }
    resetEpoch();
    await persist();
  }

  function onDied(event: Extract<AdapterEvent, { kind: "died" }>): void {
    outcomeLog.append(
      "died",
      {
        position: event.position,
        cause: event.cause,
        source: event.source,
        statsAtDeath: event.statsAtDeath,
      },
      event.tick,
    );
    const survival = event.tick - (lifeStartTick ?? event.tick);
    lifeStartTick = null;
    deathsThisEpoch += 1;

    const spiralFired = spiral.recordLife(survival, baseline?.meanSurvivalTicks ?? 0);
    if (spiralFired) {
      log(
        `death-spiral guard tripped (${spiral.consecutive} net-negative) — force revert + rethink`,
      );
      const candidateFitness = fitnessFromRecords(outcomeLog.all(), seqAtCandidate);
      void forceRevertAll("death_spiral", candidateFitness, event.tick).then(() => {
        options.onRethink?.();
        stuck.reset();
      });
      return;
    }

    if (deathsThisEpoch >= epochRespawns) {
      void evaluateEpoch(event.tick);
    } else {
      persistSoon();
    }
  }

  function onEvent(event: AdapterEvent): void {
    switch (event.kind) {
      case "died":
        onDied(event);
        break;
      case "respawned":
        outcomeLog.append("respawned", { position: event.position }, event.tick);
        lifeStartTick = event.tick;
        break;
      case "session":
        if (event.state === "connected") lifeStartTick = event.tick;
        break;
      default:
        break;
    }
  }

  const unsubscribe = options.agent?.subscribe(onEvent);

  return {
    async setParamCandidate(patch: ReflexParamPatch): Promise<void> {
      // Persist current (last-good intact) BEFORE the mutation lands.
      await persist();
      const candidate = applyParamPatch(paramVersions.lastGood, patch);
      paramVersions.setCandidate(candidate);
      params.set(candidate);
      resetEpoch();
      log(`param candidate ${paramVersions.candidateVersion} on trial`);
      await persist();
    },

    async noteSkillAuthored(
      id: string,
      previousSource: string | null,
      newSource: string,
    ): Promise<void> {
      await persist();
      const existing = skillVersions.get(id);
      if (existing) {
        existing.setCandidate(newSource);
      } else if (previousSource !== null && previousSource !== newSource) {
        // A modified existing skill: last-good is the prior source, the new one is the candidate.
        const version = new VersionStore(previousSource);
        version.setCandidate(newSource);
        skillVersions.set(id, version);
      } else {
        // Brand-new skill: it is its own baseline (reverting to "absent" is out of scope, P3).
        skillVersions.set(id, new VersionStore(newSource));
      }
      await persist();
    },

    noteDecision(decision: DecisionPayload): void {
      if (stuck.record(decision)) {
        log(`no-progress detector tripped (goal="${decision.goal}") — rethink`);
        options.onRethink?.();
        stuck.reset();
      }
    },

    onEvent,
    persist,
    stop() {
      unsubscribe?.();
    },
    snapshot(): RatchetSnapshot {
      return {
        paramPending: paramVersions.pending,
        paramLastGoodVersion: paramVersions.lastGoodVersion,
        paramCandidateVersion: paramVersions.candidateVersion,
        deathsThisEpoch,
        spiralConsecutive: spiral.consecutive,
        baseline,
      };
    },
  };
}
