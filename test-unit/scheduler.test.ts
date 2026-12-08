import { test } from "node:test";
import assert from "node:assert/strict";
import { DebounceScheduler, type Clock } from "../src/modules/scheduler";

class FakeClock implements Clock {
  t = 0;
  timers = new Map<number, { at: number; fn: () => void }>();
  next = 1;
  now() {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number) {
    const h = this.next++;
    this.timers.set(h, { at: this.t + ms, fn });
    return h;
  }
  clearTimeout(h: unknown) {
    this.timers.delete(h as number);
  }
  async advance(to: number) {
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, v]) => v.at <= to)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.t = due[1].at;
      due[1].fn();
      await new Promise((r) => setImmediate(r));
    }
    this.t = to;
  }
}

test("firesOnceAfterQuiet", async () => {
  const c = new FakeClock();
  const runs: number[] = [];
  const s = new DebounceScheduler(c, 10000, 120000, async () => {
    runs.push(c.now());
    return "done";
  });
  s.touch("k");
  await c.advance(5000);
  s.touch("k");
  await c.advance(100000);
  assert.deepEqual(runs, [15000]);
});

test("retriesUntilMaxWait", async () => {
  const c = new FakeClock();
  const runs: number[] = [];
  const s = new DebounceScheduler(c, 10000, 120000, async () => {
    runs.push(c.now());
    return "retry";
  });
  s.touch("k");
  await c.advance(1000000);
  assert.equal(runs[0], 10000);
  assert.ok(runs.length >= 2);
  assert.ok(
    runs.every((t) => t <= 120000),
    `runs: ${runs}`,
  );
  const count = runs.length;
  await c.advance(2000000);
  assert.equal(runs.length, count);
});

test("cancelledKeyDoesNotFire", async () => {
  const c = new FakeClock();
  let ran = false;
  const s = new DebounceScheduler(c, 10000, 120000, async () => {
    ran = true;
    return "done";
  });
  s.touch("k");
  s.cancel("k");
  await c.advance(200000);
  assert.equal(ran, false);
});

test("independentKeys", async () => {
  const c = new FakeClock();
  const runs: string[] = [];
  const s = new DebounceScheduler(c, 10000, 120000, async (k) => {
    runs.push(k);
    return "done";
  });
  s.touch("a");
  await c.advance(3000);
  s.touch("b");
  await c.advance(200000);
  assert.deepEqual(runs, ["a", "b"]);
});

test("disposeClearsAll", async () => {
  const c = new FakeClock();
  let n = 0;
  const s = new DebounceScheduler(c, 10000, 120000, async () => {
    n++;
    return "done";
  });
  s.touch("a");
  s.touch("b");
  s.dispose();
  await c.advance(200000);
  assert.equal(n, 0);
});

test("runErrorDropsKey", async () => {
  const c = new FakeClock();
  let n = 0;
  const s = new DebounceScheduler(c, 10000, 120000, async () => {
    n++;
    throw new Error("boom");
  });
  s.touch("k");
  await c.advance(500000);
  assert.equal(n, 1);
});
