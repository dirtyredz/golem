/**
 * The graceful-shutdown seam. Anything with state to flush registers a hook here; `run()` fires
 * them once, newest first, each under a timeout, and never throws.
 *
 * P0 registers the label-table flush and the adapter close. The outcome log (`src/memory/`, P2)
 * and the last-good ratchet (`src/learning/`, P3) register into this same registry when they
 * land — that is the whole point of it existing before they do.
 */

export type ShutdownHook = () => Promise<void> | void;

interface Registered {
  readonly name: string;
  readonly hook: ShutdownHook;
  readonly timeoutMs: number;
}

const DEFAULT_HOOK_TIMEOUT_MS = 10_000;

export class ShutdownRegistry {
  private readonly hooks: Registered[] = [];
  private running: Promise<void> | null = null;

  constructor(private readonly log: (line: string) => void) {
    this.completed = new Promise((resolve) => {
      this.signalComplete = resolve;
    });
  }

  /** Register a hook; returns a function that removes it again. */
  register(name: string, hook: ShutdownHook, timeoutMs = DEFAULT_HOOK_TIMEOUT_MS): () => void {
    const entry: Registered = { name, hook, timeoutMs };
    this.hooks.push(entry);
    return () => {
      const i = this.hooks.indexOf(entry);
      if (i >= 0) this.hooks.splice(i, 1);
    };
  }

  /** True once a shutdown has started. */
  get started(): boolean {
    return this.running !== null;
  }

  /** Resolves after a shutdown (whoever triggers it) has finished running the hooks. */
  whenComplete(): Promise<void> {
    return this.completed;
  }

  private readonly completed: Promise<void>;
  private signalComplete!: () => void;

  /** Run every hook, LIFO. Idempotent: later calls join the first run. */
  run(reason: string): Promise<void> {
    this.running ??= this.execute(reason);
    return this.running;
  }

  private async execute(reason: string): Promise<void> {
    this.log(`shutting down (${reason})`);
    for (const { name, hook, timeoutMs } of [...this.hooks].reverse()) {
      const started = Date.now();
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          Promise.resolve().then(hook),
          // Not unref'd on purpose: a hanging hook must not let the event loop drain and the
          // process exit before the remaining hooks run.
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`timed out after ${timeoutMs} ms`)),
              timeoutMs,
            );
          }),
        ]);
        this.log(`  ${name}: ok (${Date.now() - started} ms)`);
      } catch (error) {
        this.log(`  ${name}: FAILED — ${(error as Error).message}`);
      } finally {
        clearTimeout(timer);
      }
    }
    this.log("shutdown complete");
    this.signalComplete();
  }
}
