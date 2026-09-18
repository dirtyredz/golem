import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_REFLEX_PARAMS,
  ParamError,
  REFLEX_PARAM_KEYS,
  REFLEX_PARAM_SCHEMA,
  ReflexParamStore,
  applyParamPatch,
} from "../src/reflex/params.js";

describe("reflex params schema", () => {
  it("has every default inside its own bounds and every key in the schema", () => {
    for (const key of REFLEX_PARAM_KEYS) {
      const spec = REFLEX_PARAM_SCHEMA[key];
      assert.ok(spec.min <= spec.default && spec.default <= spec.max, `${key} default in range`);
      assert.ok(spec.step > 0, `${key} has a positive step`);
      assert.equal(DEFAULT_REFLEX_PARAMS[key], spec.default);
    }
    assert.ok(Object.isFrozen(DEFAULT_REFLEX_PARAMS));
  });

  it("applies a patch by clamping to the schema and returns a new frozen object", () => {
    const next = applyParamPatch(DEFAULT_REFLEX_PARAMS, { avoidRadius: 999, fleeDistance: -5 });
    assert.equal(next.avoidRadius, REFLEX_PARAM_SCHEMA.avoidRadius.max);
    assert.equal(next.fleeDistance, REFLEX_PARAM_SCHEMA.fleeDistance.min);
    assert.equal(next.scanIntervalMs, DEFAULT_REFLEX_PARAMS.scanIntervalMs);
    assert.notEqual(next, DEFAULT_REFLEX_PARAMS);
    assert.ok(Object.isFrozen(next));
  });

  it("rejects unknown keys and non-finite values — the optimizer cannot invent a dimension", () => {
    assert.throws(
      () => applyParamPatch(DEFAULT_REFLEX_PARAMS, { lavaIsBad: 1 } as never),
      ParamError,
    );
    assert.throws(
      () => applyParamPatch(DEFAULT_REFLEX_PARAMS, { avoidRadius: Number.NaN }),
      ParamError,
    );
    assert.throws(
      () => applyParamPatch(DEFAULT_REFLEX_PARAMS, { avoidRadius: "6" as never }),
      ParamError,
    );
  });

  it("store notifies listeners with the new set and never hands out a mutable reference", () => {
    const store = new ReflexParamStore({ engageDistance: 3 });
    assert.equal(store.current.engageDistance, 3);
    const seen: number[] = [];
    const off = store.onChange((p) => seen.push(p.engageDistance));
    store.set({ engageDistance: 5 });
    off();
    store.set({ engageDistance: 7 });
    assert.deepEqual(seen, [5]);
    assert.equal(store.current.engageDistance, 7);
    assert.throws(() => {
      (store.current as { engageDistance: number }).engageDistance = 1;
    });
  });
});
