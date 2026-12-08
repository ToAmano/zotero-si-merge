import { test } from "node:test";
import assert from "node:assert/strict";
import { MergeRecord, type Storage } from "../src/modules/mergeRecord";

function mem(initial = "{}"): Storage & { value: string } {
  return {
    value: initial,
    get() {
      return this.value;
    },
    set(v: string) {
      this.value = v;
    },
  };
}

test("isMergedAfterMark", () => {
  const r = new MergeRecord(mem());
  assert.equal(r.isMerged(1, "P1"), false);
  r.mark(1, "P1", "A1");
  assert.equal(r.isMerged(1, "P1"), true);
});

test("isMergedOutputAfterMark", () => {
  const r = new MergeRecord(mem());
  r.mark(1, "P1", "A1");
  assert.equal(r.isMergedOutput(1, "A1"), true);
  assert.equal(r.isMergedOutput(1, "A2"), false);
});

test("forgetClears", () => {
  const r = new MergeRecord(mem());
  r.mark(1, "P1", "A1");
  r.forget(1, "P1");
  assert.equal(r.isMerged(1, "P1"), false);
  assert.equal(r.isMergedOutput(1, "A1"), false);
});

test("corruptStorageTreatedAsEmpty", () => {
  const s = mem("not json");
  const r = new MergeRecord(s);
  assert.equal(r.isMerged(1, "P1"), false);
  r.mark(1, "P1", "A1");
  assert.deepEqual(JSON.parse(s.value), { "1/P1": "A1" });
});

test("libraryScoped", () => {
  const r = new MergeRecord(mem());
  r.mark(1, "P1", "A1");
  assert.equal(r.isMerged(2, "P1"), false);
  assert.equal(r.isMergedOutput(2, "A1"), false);
});
