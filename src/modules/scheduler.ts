export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

interface Entry {
  firstTouch: number;
  handle: unknown;
}

/**
 * Runs `run(key)` once no touch() for `key` has happened for `quietMs`.
 * If run returns "retry", it is tried again after another quiet period,
 * until `maxWaitMs` has passed since the first touch.
 */
export class DebounceScheduler {
  private entries = new Map<string, Entry>();

  constructor(
    private clock: Clock,
    private quietMs: number,
    private maxWaitMs: number,
    private run: (key: string) => Promise<"done" | "retry">,
  ) {}

  touch(key: string): void {
    const existing = this.entries.get(key);
    if (existing) this.clock.clearTimeout(existing.handle);
    const entry: Entry = {
      firstTouch: existing?.firstTouch ?? this.clock.now(),
      handle: undefined,
    };
    this.entries.set(key, entry);
    this.arm(key, entry);
  }

  cancel(key: string): void {
    const e = this.entries.get(key);
    if (e) this.clock.clearTimeout(e.handle);
    this.entries.delete(key);
  }

  dispose(): void {
    for (const key of [...this.entries.keys()]) this.cancel(key);
  }

  private arm(key: string, entry: Entry): void {
    entry.handle = this.clock.setTimeout(
      () => this.fire(key, entry),
      this.quietMs,
    );
  }

  private async fire(key: string, entry: Entry): Promise<void> {
    if (this.entries.get(key) !== entry) return;
    let outcome: "done" | "retry";
    try {
      outcome = await this.run(key);
    } catch {
      outcome = "done";
    }
    if (this.entries.get(key) !== entry) return; // touched or cancelled meanwhile
    const canRetry =
      this.clock.now() + this.quietMs - entry.firstTouch <= this.maxWaitMs;
    if (outcome === "retry" && canRetry) {
      this.arm(key, entry);
    } else {
      this.entries.delete(key);
    }
  }
}
