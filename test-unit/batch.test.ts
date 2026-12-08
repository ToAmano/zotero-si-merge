import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergeSelectedWith,
  resolveParents,
  type ItemLike,
} from "../src/modules/batch";

function reg(id: number): ItemLike {
  return {
    id,
    isRegularItem: () => true,
    isAttachment: () => false,
    parentItem: undefined,
  };
}
function attOf(id: number, parent: ItemLike): ItemLike {
  return {
    id,
    isRegularItem: () => false,
    isAttachment: () => true,
    parentItem: parent,
  };
}

test("resolvesAttachmentsToUniqueParents", () => {
  const p1 = reg(1),
    p2 = reg(2);
  const out = resolveParents([
    p1,
    attOf(10, p1),
    attOf(11, p2),
    {
      id: 12,
      isRegularItem: () => false,
      isAttachment: () => true,
      parentItem: undefined,
    },
  ]);
  assert.deepEqual(
    out.map((i) => i.id),
    [1, 2],
  );
});

test("mergeSelectedCounts", async () => {
  const items = [reg(1), reg(2), reg(3), reg(4)];
  const results: Record<number, any> = {
    1: { status: "merged", attachmentID: 9, trashedOriginals: false },
    2: { status: "merged", attachmentID: 8, trashedOriginals: false },
    3: { status: "skipped", reason: "no-supplements" },
    4: { status: "failed", error: "x" },
  };
  const seen: number[] = [];
  const r = await mergeSelectedWith(items, async (i) => {
    seen.push(i.id);
    return results[i.id];
  });
  assert.deepEqual(r, { merged: 2, skipped: 1, failed: 1 });
  assert.deepEqual(seen, [1, 2, 3, 4]);
});

test("mergeSelectedCountsThrowAsFailed", async () => {
  const r = await mergeSelectedWith([reg(1)], async () => {
    throw new Error("boom");
  });
  assert.deepEqual(r, { merged: 0, skipped: 0, failed: 1 });
});
