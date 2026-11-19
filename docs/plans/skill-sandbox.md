## Chosen scope

Orchestrator decision after plan-trimmer. Build only this section; everything else is deferred or cut.

**Engine:** `isolated-vm@6.2.0`, **in-process**, one fresh isolate per validation/run. Install viability on Windows/Node 22 is slice 1; no insecure fallback (QuickJS/WASM only if the native build fails, decided then). Reason: the P0 is a privilege boundary, not crash containment.

**Keep**
- Reproducing tests first (fs read, loopback net, process.exit, static/dynamic import, require, globalThis.process; at load and at run), risky ones under a subprocess watchdog.
- Narrow facade (dk-62c99071): observe/inspect/act only, `stop` excluded, unknown methods/extra options rejected, one outstanding action, small pending cap.
- Validate-before-publish (temp file + rename), previous version kept on rejected rewrite; no `import()`/cache busting; `SkillModule` becomes inert `{signature, source}`.
- Guest-side JSON serialization of results (getter safety), size/time/memory bounds, abort handling in executor.
- `wander.mjs` runs unchanged; rewrite/repair/reload/`writeSkill` restoration tests pass.
- Independent validator baseline and after-run (`## Validation`).
- Files: `src/skills/sandbox.ts` (isolate + guest wrapper), `src/skills/facade.ts` (RPC validation/authorization); edits to signature/loader/executor/retry/planner client; one new `test/skills-sandbox.test.ts` plus migrating `skills.test.ts`. Declare both new files in `STRUCTURE.md ## Layout`.
- Minimal docs: STRUCTURE.md, one DECISIONS.md ADR, GOTCHAS.md false-claim fix, stale comments/READMEs that say isolation is deferred.

**Cut:** child process, IPC, `--no-node-snapshot`, env scrubbing, `protocol.ts`, `skill-world.ts`, separate facade test file, flood-hardening beyond the simple cap, `dist` child-entry exercise.

**Deferred to Docket:** dk-ab73011e (child-process crash containment), dk-3b38cc2c (cap admitted action timeout), dk-94572a13 (live reflex/death check), dk-0df2c8c4 (full doc pass).

**Excluded:** dk-22e78dcb (string audit) stays open; the change must not claim full clean-room enforcement.

## Goal

Fix **dk-ef5b2053** by evaluating and running authored skills outside the agent’s Node environment, exposing game access only through validated RPC.

Include **dk-62c99071**: the narrow skill interface is the same RPC authorization seam. Exclude **dk-22e78dcb**: string auditing belongs at every adapter exit and affects planner, memory, and reflex consumers independently of skills. This change must not claim complete clean-room enforcement while that finding remains open.

## Placement

Choose **`isolated-vm` in a disposable, trusted child process**, with one fresh isolate per validation or execution.

- Reject `node:vm`: Node explicitly says it is not a security mechanism. Worker threads plus Node 22 permissions also do not establish a malicious-code boundary. [Node VM documentation](https://nodejs.org/download/release/latest-v22.x/docs/api/vm.html), [Node 22 permissions](https://nodejs.org/download/release/latest-v22.x/docs/api/permissions.html).
- Pin **`isolated-vm@6.2.0`** initially: its package declares Node 22 support, its CI includes Windows/Node 22, and it fixes the published `ExternalCopy` vulnerability. Verify installation on the actual machine before proceeding. [Package manifest](https://raw.githubusercontent.com/laverdet/isolated-vm/v6.2.0/package.json), [CI matrix](https://raw.githubusercontent.com/laverdet/isolated-vm/v6.2.0/.github/workflows/build.yml), [security advisory](https://github.com/laverdet/isolated-vm/security/advisories/GHSA-864f-rcv7-6rh4).
- Tradeoff: native installation may require Windows build tools; child startup adds overhead. The child contains isolate crashes, but is not an OS security sandbox against native-engine exploits. Memory limits are approximate. Use `--no-node-snapshot` for the child, as required upstream. [Versioned requirements and limitations](https://raw.githubusercontent.com/laverdet/isolated-vm/v6.2.0/README.md).

| File | Responsibility and placement |
|---|---|
| `src/skills/skill-world.ts` — new | Narrow authored-code contract: capabilities, observation, inspection, non-preemptive actions, and minimal context. Extract these types from `signature.ts`. |
| `src/skills/protocol.ts` — new | Bounded RPC envelopes and runtime validation of messages, signatures, arguments, and results. Shared by the trusted endpoints. |
| `src/skills/facade.ts` — new | Host authorization and forwarding to the existing guarded adapter; owns request limits and revocation. |
| `src/skills/sandbox-process.ts` — new | Child launch, IPC, deadlines, termination, and cleanup. Shared by loading and execution. |
| `src/skills/isolate-entry.ts` — new | Trusted child entry: isolate creation, ESM evaluation, guest-local wrappers, and copied message transport. |
| `src/skills/signature.ts` | Keep signature formatting/indexing; replace stored executable functions with inert validated signature/source records. |
| `src/skills/loader.ts` | Source-file persistence and sandbox validation; remove native authored-module imports and cache busting. |
| `src/skills/executor.ts` | Preserve outcome reporting while replacing direct invocation with sandbox execution. |
| `src/skills/retry.ts` | Adapt record types; retain bounded repair and rewrite behavior. |
| `src/planner/client.ts` | Describe the actual restricted skill contract for authoring and repair. |
| `package.json`, `package-lock.json` | Pin the isolate dependency. Preserve the existing test framework. |
| `test/skills.test.ts` | Migrate execution tests from host closures to authored source. |
| `test/skills-sandbox.test.ts` — new | Loader/executor security and lifecycle regressions. |
| `test/skills-facade.test.ts` — new | RPC authorization, copying, bounds, and invariant preservation. |

Declare the new responsibilities in `STRUCTURE.md` before implementation. Keep each code file below approximately 800 lines.

## Sequence

1. **essential — Establish reproductions and dependency viability.**  
   Have the independent validator capture the baseline before developer dispatch. Add regression tests using disposable subprocesses so native-import fixtures cannot exit or hang the test runner. Confirm the pinned dependency loads on Windows/Node 22 with the required flag. No insecure fallback if installation fails.

2. **essential — Define the narrow contract and enforce it at RPC dispatch.**  
   Expose copied capabilities and asynchronous `observe`, `inspect`, and `act`. Exclude `subscribe`, `setNavigationCosts`, `isAlive`, and body `close`. Reject unknown methods, malformed requests, and extra action options; construct action options in trusted code.

   Exclude action kind **`stop`**, including from advertised capabilities: the current dispatcher treats it as unconditional preemption. Preserve action kind `close`, which means closing an inventory UI.

   Forward actions only to the already-guarded adapter supplied by `src/index.ts`. Validate finite numbers, discriminated request shapes, collection sizes, and observation limits. Permit at most one outstanding skill action and a small bounded number of other requests; do not accumulate an unbounded queue.

3. **essential — Implement isolated evaluation and execution.**  
   Compile the existing `{ signature, run }` ESM format inside the isolate. Reject every static dependency and dynamic import; provide no Node loader, `require`, `process`, filesystem, networking, or host globals. `globalThis` may address the disposable guest environment only.

   Transfer bounded JSON strings through copied callbacks/messages. Never expose `ivm.Reference`, `ExternalCopy`, host objects, host errors, or adapter functions to guest code. Keep guest promise resolution inside the guest. Validate exports and serialize results inside timed isolate execution so malicious getters cannot execute in the parent.

   Separate validation from execution: module initialization receives no world capabilities. Extract a validated signature, dispose the child, and retain the exact source. Execution re-evaluates that source in a fresh isolate before supplying the facade.

   Bound source size, messages, logging, pending requests, CPU execution, and wall time; start with a 64 MiB isolate limit. The parent watchdog covers initialization, synchronous loops, and unresolved promises. Launch the trusted child without inherited secrets or arbitrary Node preload options. Terminate it on parent disconnect.

4. **essential — Replace loading and execution end to end.**  
   Validate candidate source before replacing its file or index entry; use a temporary file and rename for publication. Rejected rewrites retain the previous accepted version. Execute the validated source record rather than rereading a mutable path.

   Preserve public loader/executor call shapes and `ExecutionOutcome`, adapting `retry.ts` to the inert record. Existing callers remain:
   - `src/planner/loop.ts`: selection, authoring, death/rethink/stop cancellation.
   - `src/index.ts`: startup loading and ratchet restoration through `writeSkill`.
   - `src/skills/retry.ts`: execution and repair.

   Revoke RPC admission on completion, cancellation, timeout, or child failure; discard late responses and clean up timers/listeners. Already-aborted signals must prevent execution.

   **Deliberate limit:** the existing adapter cannot cancel an individual submitted action. One previously admitted action may remain queued or finish after skill termination; its timeout starts when dequeued. Cap its execution timeout and requested duration to the remaining run budget. Never issue global `stop` during cleanup, because that could cancel reflex work. Immediate action revocation requires a separate ownership/cancellation change.

5. **essential — Verify compatibility and document the boundary.**  
   Run `wander.mjs` unchanged through the sandbox. Exercise valid rewrite, repair, reload, and source restoration. Update authoring instructions and living docs. No worker pool, persistent guest state, or unrelated adapter refactoring in this change.

## Tests

Reuse **`node:test` through `tsx`**. The brief and `CLAUDE.md` are stale: `package.json` already provides `npm test`, and `test/skills.test.ts` exists.

- **Reproducing tests first:** top-level filesystem read, loopback network request, and `process.exit`; repeat during `run`. Exercise static/dynamic imports, `require`, `globalThis.process`, and constructor-based escape attempts.
- **Isolation:** guest global mutation cannot affect the parent or the next run; capabilities cannot mutate host state; malformed exports, getters, results, and oversized messages fail safely.
- **Lifecycle:** synchronous initialization/run loops, never-settling promises, pre-aborted and mid-run cancellation, child failure, late RPC, and successful execution after each failure.
- **Facade:** privileged methods/options and `stop` are rejected; request flooding is bounded; guarded underfoot breaks and lethal navigation remain refused.
- **Compatibility:** existing result semantics, signature retrieval, `wander`, accepted/rejected rewrites, repair, reload, and restoration through `writeSkill`.

Use temporary directories and loopback fixtures only. Dangerous fixtures always run beneath an external subprocess watchdog.

## Verification

The implementer must run:

- `npm ci`
- `npm run build`
- `npm run typecheck`
- `npm run lint`
- `npm run format:check`
- `npm test`

Exercise both the `tsx` development path and compiled `dist` child entry on Windows/Node 22; use file URLs and argument arrays rather than shell-built launch commands.

In the running app, confirm a normal skill completes, reflex behavior continues during skill execution, and death/stop terminates the skill child. No builds or tests were run during planning.

## Validation

- **Claim:** authored skills cannot obtain filesystem, network, or process authority, while valid skills retain guarded game access.
- **Metric:** sentinel disclosures, loopback requests, parent-process termination, privileged adapter calls, and valid-skill completion; counts/pass-fail per fixture.
- **Method:** the independent `validator` prepares a baseline-compatible harness before developer dispatch. Run `node --import tsx <validator-dir>/skills-boundary.ts --repo <absolute-worktree>` against each SHA on Windows/Node 22. The harness invokes the public loader/executor in disposable subprocesses with an outer watchdog, a temporary sentinel file, loopback listener, parent liveness marker, and recording guarded adapter. Test initialization and execution separately; include `wander.mjs` with an observation at the adapter’s advertised bounds.
- **Runs:** one per SHA for each deterministic fixture.
- **Target:** zero unauthorized disclosures, network requests, parent exits, or privileged calls; every valid fixture completes; looping fixtures terminate and subsequent valid execution succeeds.
- **Baseline:** c2319f4, 20/21 fixtures fail (fs 9/9 disclosed, loopback 4/4, process.exit 2/2 killed host, privileged calls 5/5 reached adapter, hogs 0/4 contained, valid-wander 2/2 ok). Harness: ~/projects/.worktrees/golem/_validator/skills-boundary.ts (run from worktree cwd: `node --import tsx <harness> --repo <worktree>`). Hog fixtures added per Skippy condition.

## Docs

- `STRUCTURE.md`: declare new files; retire only the two resolved skill findings.
- `docs/ARCHITECTURE.md`: describe isolated execution and RPC; retain the unresolved string-audit boundary.
- `docs/DECISIONS.md`: record mechanism choice, rejected alternatives, native dependency, and admitted-action lifetime tradeoff.
- `docs/GOTCHAS.md`: remove the incorrect claim that live adapter calls cannot cross IPC; document Windows setup and actual timeout guarantees.
- `docs/FEATURES.md`: replace deferred-isolation wording with the implemented boundary.
- `src/skills/README.md`, `data/skills/README.md`: document source validation, fresh execution environments, and the supported authoring contract.
- `CLAUDE.md`: correct the obsolete “no test runner” statement.

## Open questions / assumptions

- Assume `globalThis` being **inert with respect to the host** satisfies acceptance; ordinary guest-global access need not be rejected syntactically.
- Assume fresh module state per run is acceptable. The shipped `wander` skill requires no persistent module state.
- Native V8 escape resistance and immediate cancellation of already-admitted body actions are not claimed.
- `agents/validator.md` is absent from this checkout; the orchestrator must supply the independent validator definition.
- `dk show --json` failed with `DOCKET_NOT_A_REPO`; existing item bodies were read directly. No items were modified. In the implementation worktree, run `docket guide` before the first item write, claim/release the two scoped items through `dk`, and run `dk check` before pushing.