import type { MergeResult } from "./mergeCore";

export interface ItemLike {
  id: number;
  isRegularItem(): boolean;
  isAttachment(): boolean;
  parentItem?: ItemLike | false | null;
}

/** Selected items → unique regular parent items (attachments map to their parent). */
export function resolveParents<T extends ItemLike>(items: T[]): T[] {
  const out = new Map<number, T>();
  for (const it of items) {
    const p = it.isRegularItem()
      ? it
      : it.isAttachment() && it.parentItem
        ? (it.parentItem as T)
        : null;
    if (p && !out.has(p.id)) out.set(p.id, p);
  }
  return [...out.values()];
}

export interface BatchSummary {
  merged: number;
  skipped: number;
  failed: number;
}

export async function mergeSelectedWith<T extends ItemLike>(
  items: T[],
  merge: (item: T) => Promise<MergeResult>,
): Promise<BatchSummary> {
  const sum: BatchSummary = { merged: 0, skipped: 0, failed: 0 };
  for (const item of resolveParents(items)) {
    try {
      const r = await merge(item);
      sum[
        r.status === "merged"
          ? "merged"
          : r.status === "skipped"
            ? "skipped"
            : "failed"
      ]++;
    } catch {
      sum.failed++;
    }
  }
  return sum;
}
