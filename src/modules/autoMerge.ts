import { DebounceScheduler, type Clock } from "./scheduler";
import { mergeItem } from "./mergeService";
import { MERGED_TITLE } from "./mergeCore";
import { getPref } from "../utils/prefs";

const RETRY_REASONS = new Set(["files-missing", "no-supplements"]);

const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function parentKeyOf(item: Zotero.Item): string | null {
  if (!item.isAttachment() || !item.parentItemID) return null;
  if (item.attachmentContentType !== "application/pdf") return null;
  if (item.getField("title") === MERGED_TITLE) return null;
  const parent = item.parentItem;
  if (!parent || parent.deleted) return null;
  const created = Zotero.Date.sqlToDate(parent.dateAdded, true) as Date;
  if (!created || Date.now() - created.getTime() > getPref("newItemWindowMs")) {
    return null;
  }
  return `${parent.libraryID}/${parent.key}`;
}

async function runForKey(key: string): Promise<"done" | "retry"> {
  if (!getPref("autoMerge")) return "done";
  const [lib, parentKey] = key.split("/");
  const parent = Zotero.Items.getByLibraryAndKey(Number(lib), parentKey);
  if (!parent || parent.deleted) return "done";
  const r = await mergeItem(parent);
  return r.status === "skipped" && RETRY_REASONS.has(r.reason)
    ? "retry"
    : "done";
}

/** Starts watching for new PDF attachments; returns an unregister function. */
export function registerAutoMerge(): () => void {
  const scheduler = new DebounceScheduler(
    realClock,
    getPref("quietPeriodMs"),
    getPref("maxWaitMs"),
    runForKey,
  );
  const observerID = Zotero.Notifier.registerObserver(
    {
      notify: async (event: string, type: string, ids: (string | number)[]) => {
        if (type !== "item") return;
        if (event === "add" && getPref("autoMerge")) {
          for (const id of ids) {
            const item = Zotero.Items.get(id as number);
            const key = item && parentKeyOf(item);
            if (key) scheduler.touch(key);
          }
        } else if (event === "trash") {
          for (const id of ids) {
            const item = Zotero.Items.get(id as number);
            if (item && item.isRegularItem()) {
              scheduler.cancel(`${item.libraryID}/${item.key}`);
            }
          }
        }
      },
    },
    ["item"],
    "simerge",
  );
  return () => {
    Zotero.Notifier.unregisterObserver(observerID);
    scheduler.dispose();
  };
}
