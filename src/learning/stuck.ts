/**
 * The no-progress / stuck-loop detector (ROADMAP P3, the reason the owner prioritised it). The
 * death-spiral guard is death-based and cannot see a bot that THRASHES without dying — we observed
 * George re-author one skill (v1 → v2 → v3) and repeat one goal for hundreds of decisions, making no
 * progress and never dying. This raises the same `rethink` on that pattern.
 *
 * Cheap and tunable, reading only the planner's own `decision` records (it never needs the game). Two
 * heuristics, either of which trips:
 *  1. the SAME goal held for `sameGoalRun` consecutive decisions without a completing outcome, and
 *  2. the SAME skill id authored `reauthorCount` times within the last `reauthorWindow` decisions.
 * It latches after firing and re-arms once the pattern breaks (a new goal, or a `reset()` after the
 * ratchet raises `rethink`), so a stuck stretch raises one rethink, not one per decision.
 */

import { STUCK_REAUTHOR_COUNT, STUCK_REAUTHOR_WINDOW, STUCK_SAME_GOAL_RUN } from "./constants.js";
import type { DecisionPayload } from "../memory/outcome-log-types.js";

export interface StuckDetectorOptions {
  readonly sameGoalRun?: number;
  readonly reauthorCount?: number;
  readonly reauthorWindow?: number;
}

export class StuckDetector {
  private readonly sameGoalRun: number;
  private readonly reauthorCount: number;
  private readonly reauthorWindow: number;

  private lastGoal: string | null = null;
  private goalRun = 0;
  private readonly recentAuthors: string[] = [];
  private latched = false;

  constructor(options: StuckDetectorOptions = {}) {
    this.sameGoalRun = options.sameGoalRun ?? STUCK_SAME_GOAL_RUN;
    this.reauthorCount = options.reauthorCount ?? STUCK_REAUTHOR_COUNT;
    this.reauthorWindow = options.reauthorWindow ?? STUCK_REAUTHOR_WINDOW;
  }

  /**
   * Feed one decision. Returns true exactly on the transition into a detected stuck loop; the caller
   * then raises `rethink`. Progress is a CHANGE of goal: a run of identical goals is the thrash we
   * watch for, so the same-goal counter resets only when the goal changes, never on a skill outcome
   * (a skill can run "done" while the goal is nowhere near reached).
   */
  record(decision: DecisionPayload): boolean {
    if (decision.goal === this.lastGoal) {
      this.goalRun += 1;
    } else {
      this.lastGoal = decision.goal;
      this.goalRun = 1;
      this.latched = false;
    }

    if (decision.skill?.mode === "authored") {
      this.recentAuthors.push(decision.skill.id);
      if (this.recentAuthors.length > this.reauthorWindow) this.recentAuthors.shift();
    }

    const sameGoalStuck = this.goalRun >= this.sameGoalRun;
    const reauthorStuck = this.recentAuthors.some(
      (id) => this.recentAuthors.filter((other) => other === id).length >= this.reauthorCount,
    );

    if (!this.latched && (sameGoalStuck || reauthorStuck)) {
      this.latched = true;
      return true;
    }
    return false;
  }

  /** Re-arm after the ratchet has raised `rethink` (the loop clears the goal, breaking the pattern). */
  reset(): void {
    this.breakRun();
  }

  private breakRun(): void {
    this.lastGoal = null;
    this.goalRun = 0;
    this.recentAuthors.length = 0;
    this.latched = false;
  }
}
