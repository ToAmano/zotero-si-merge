import { mergeItem } from "./mergeService";
import { mergeSelectedWith, type BatchSummary } from "./batch";
import { getLocaleID, getString } from "../utils/locale";

export async function mergeSelected(
  items: Zotero.Item[],
): Promise<BatchSummary> {
  return mergeSelectedWith(items, (item) => mergeItem(item));
}

async function onCommand(): Promise<void> {
  const items = Zotero.getActiveZoteroPane()?.getSelectedItems() ?? [];
  const win = new ztoolkit.ProgressWindow(addon.data.config.addonName, {
    closeOnClick: true,
    closeTime: -1,
  })
    .createLine({
      text: getString("merge-running"),
      type: "default",
      progress: 0,
    })
    .show();
  const sum = await mergeSelected(items);
  win.changeLine({
    text: getString("merge-summary", { args: { ...sum } }),
    type: sum.failed ? "fail" : "success",
    progress: 100,
  });
  win.startCloseTimer(5000);
}

export function registerMenu(): void {
  Zotero.MenuManager.registerMenu({
    menuID: `${addon.data.config.addonRef}-merge`,
    pluginID: addon.data.config.addonID,
    target: "main/library/item",
    menus: [
      {
        menuType: "menuitem",
        l10nID: getLocaleID("menu-merge"),
        onCommand: () => void onCommand(),
      },
    ],
  });
}
