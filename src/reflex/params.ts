/**
 * The ONE typed schema of tunable reflex numbers (ADR-007). Every knob a rule reads lives here,
 * with its bounds, so the optimizer (P4) and the ratchet (P3) can mutate values through
 * `applyParamPatch` and nothing else: a patch is validated key by key, clamped to the schema's
 * range, and produces a new frozen object — no rule ever holds a mutable reference.
 *
 * Units are voxels, milliseconds, and "stat points" (whatever the game's bars count in). Nothing
 * here names a game; "damage" is the size of a `damaged` event's delta.
 */

export interface ReflexParams {
  /** How often the threat scan pulls a cheap snapshot (`includeBlocks: false`). */
  readonly scanIntervalMs: number;
  /** Sliding window over which `damaged` deltas are summed. */
  readonly damageWindowMs: number;
  /** Summed damage inside the window that triggers a flee. */
  readonly fleeDamageThreshold: number;
  /** A single hit at least this large triggers a flee on its own. */
  readonly fleeSingleHitThreshold: number;
  /** How far a flee runs, in voxels. */
  readonly fleeDistance: number;
  /** How long a flee keeps its claim on the body before a lower-priority intent may replace it. */
  readonly fleeHoldMs: number;
  /** Learned-anchor refinement: flee when the fatal stat's bar is at or below this fraction. */
  readonly fleeVitalFraction: number;
  /** ...but only once the mortality anchor is at least this confident. */
  readonly fleeVitalMinConfidence: number;
  /** Keep at least this far from any entity type tagged `threat`. */
  readonly avoidRadius: number;
  /** Hold on an avoid step. */
  readonly avoidHoldMs: number;
  /** Engage a lone threat that comes within this distance. */
  readonly engageDistance: number;
  /** Do not engage when more threats than this are inside the avoid radius. */
  readonly engageMaxThreats: number;
  /** Hold on an engage. */
  readonly engageHoldMs: number;
  /** Damage taken inside the window at or above which the rule retreats instead of engaging. */
  readonly retreatDamageBudget: number;
  /** Path-cost penalty on a block type tagged `harmful-contact` (1 ≈ one ordinary step). */
  readonly hazardPenalty: number;
}

export interface ParamSpec {
  readonly default: number;
  readonly min: number;
  readonly max: number;
  /** Optimizer hint: the natural step for hill-climbing this knob. */
  readonly step: number;
}

export const REFLEX_PARAM_SCHEMA: Readonly<Record<keyof ReflexParams, ParamSpec>> = Object.freeze({
  scanIntervalMs: { default: 250, min: 50, max: 2_000, step: 50 },
  damageWindowMs: { default: 3_000, min: 500, max: 15_000, step: 500 },
  fleeDamageThreshold: { default: 6, min: 1, max: 40, step: 1 },
  fleeSingleHitThreshold: { default: 8, min: 1, max: 40, step: 1 },
  fleeDistance: { default: 12, min: 3, max: 48, step: 2 },
  fleeHoldMs: { default: 4_000, min: 500, max: 20_000, step: 500 },
  fleeVitalFraction: { default: 0.35, min: 0.05, max: 0.9, step: 0.05 },
  fleeVitalMinConfidence: { default: 0.5, min: 0, max: 1, step: 0.05 },
  avoidRadius: { default: 6, min: 1, max: 24, step: 1 },
  avoidHoldMs: { default: 1_500, min: 250, max: 10_000, step: 250 },
  engageDistance: { default: 4, min: 1, max: 16, step: 1 },
  engageMaxThreats: { default: 1, min: 0, max: 8, step: 1 },
  engageHoldMs: { default: 3_000, min: 500, max: 20_000, step: 500 },
  retreatDamageBudget: { default: 5, min: 1, max: 40, step: 1 },
  hazardPenalty: { default: 40, min: 0, max: 99, step: 5 },
});

export const REFLEX_PARAM_KEYS = Object.freeze(
  Object.keys(REFLEX_PARAM_SCHEMA) as readonly (keyof ReflexParams)[],
);

export const DEFAULT_REFLEX_PARAMS: ReflexParams = Object.freeze(
  Object.fromEntries(REFLEX_PARAM_KEYS.map((k) => [k, REFLEX_PARAM_SCHEMA[k].default])),
) as unknown as ReflexParams;

export type ReflexParamPatch = Partial<ReflexParams>;

export class ParamError extends Error {}

/**
 * Apply a patch: unknown keys and non-finite values are errors; in-range values are taken as is,
 * out-of-range values are clamped to the schema. Returns a new frozen param set.
 */
export function applyParamPatch(base: ReflexParams, patch: ReflexParamPatch): ReflexParams {
  const next: Record<string, number> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const spec = (REFLEX_PARAM_SCHEMA as Record<string, ParamSpec | undefined>)[key];
    if (!spec) throw new ParamError(`unknown reflex param "${key}"`);
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new ParamError(`reflex param "${key}" must be a finite number, got ${String(value)}`);
    }
    next[key] = Math.min(Math.max(value, spec.min), spec.max);
  }
  return Object.freeze(next) as unknown as ReflexParams;
}

/**
 * A mutable holder for the live param set. The rules read `current` on every evaluation; the
 * optimizer / ratchet call `set`. Listeners let the layer re-push anything derived (cost table).
 */
export class ReflexParamStore {
  private params: ReflexParams;
  private readonly listeners = new Set<(params: ReflexParams) => void>();

  constructor(initial: ReflexParamPatch = {}) {
    this.params = applyParamPatch(DEFAULT_REFLEX_PARAMS, initial);
  }

  get current(): ReflexParams {
    return this.params;
  }

  set(patch: ReflexParamPatch): ReflexParams {
    this.params = applyParamPatch(this.params, patch);
    for (const listener of this.listeners) listener(this.params);
    return this.params;
  }

  onChange(listener: (params: ReflexParams) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
