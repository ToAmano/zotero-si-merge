import {
  mergeItemWith,
  type MergeResult,
  type OriginalsMode,
} from "./mergeCore";
import { ItemPort } from "./zoteroPort";
import { getOriginalsMode, getRecord } from "../utils/prefs";

export type { MergeResult } from "./mergeCore";

export async function mergeItem(
  parent: Zotero.Item,
  opts?: { originals?: OriginalsMode },
): Promise<MergeResult> {
  const record = getRecord();
  const result = await mergeItemWith(new ItemPort(parent, record), record, {
    originals: opts?.originals ?? getOriginalsMode(),
  });
  ztoolkit.log("simerge: merge", parent.key, result);
  return result;
}
