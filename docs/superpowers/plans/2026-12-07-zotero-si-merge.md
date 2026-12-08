# Zotero SI Merge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Zotero 7 plugin that appends a paper's supplementary-information PDFs to its main PDF, producing one PDF attachment, automatically after save or manually from the context menu, carrying Zotero annotations across.

**Architecture:** Pure, Zotero-free modules (attachment classification, PDF merging with pdf-lib, annotation remapping, merge record, debounce scheduler) are unit-tested in Node. A thin Zotero layer (`mergeService`, `autoMerge`, `menu`, preferences) wires them to Zotero APIs and is tested inside Zotero with the template's `zotero-plugin test` runner plus a manual checklist.

**Tech Stack:** TypeScript, windingwind/zotero-plugin-template (zotero-plugin-scaffold, zotero-plugin-toolkit), pdf-lib (MIT), Node `node:test` + `tsx` for unit tests, mocha/chai (template) for in-Zotero tests.

**Spec:** `docs/superpowers/specs/2026-12-07-zotero-si-merge-design.md`

## Global Constraints

- Zotero 7 or later only (`strict_min_version` "6.999" in manifest, as the template sets).
- No external programs; only pdf-lib is bundled for PDF work.
- Plugin name "Zotero SI Merge"; addonRef `simerge`; addonInstance `SIMerge`; addonID `simerge@dirac6582.github.io`; prefs prefix `extensions.zotero.simerge`.
- License MIT.
- UI strings in English (`en-US`) and Japanese (`ja-JP`).
- Defaults: auto-merge on, originals "keep".
- Merged attachment title: exactly `Full Text PDF (with SI)`.
- Main PDF = child PDF titled exactly `Full Text PDF`; else the earliest-added PDF. SI = every other eligible PDF. Order: main, then SI by `dateAdded` ascending (ties: item ID ascending).
- Eligible = stored or linked *file* attachment (`linkMode` imported_file, imported_url, linked_file) with `contentType === "application/pdf"`, file present on disk, not in trash, not itself a merged output.
- Auto-merge only for parents created ≤ `newItemWindowMs` = 300000 ms before the attachment was added; quiet period 10000 ms after last PDF attachment; give up after 120000 ms.
- On any failure: delete temp file and partly created attachment; never touch originals.
- Originals are moved to Zotero trash (never hard-deleted) only when pref originals = "trash" AND page count and annotation count verified.
- Never use tags to mark merged state.

## Review Focus

1. Main PDF not titled "Full Text PDF" (e.g. "Accepted Version", "PDF") — falls back to earliest-added PDF, does not reorder SI in front. → Task 2 test `fallsBackToEarliestPdf`.
2. Non-PDF and link-only attachments (APS `.mov` link, Nature `.avi` links, docx SI, snapshots) mixed in — ignored, and an item whose only SI is non-PDF is skipped. → Task 2 tests `ignoresLinksAndNonPdf`, `skipsWhenOnlyNonPdfSi`.
3. A PDF attachment whose file is not on disk (synced metadata only, download failed) — whole item skipped as "files-missing", nothing created. → Task 6 test `skipsWhenFileMissing`.
4. The same parent processed twice (auto then manual, or two notifier batches, or Zotero restart) — no second merged attachment. → Task 5 test `isMergedAfterMark`, Task 6 test `doesNotMergeTwice`.
5. Parent or attachment trashed/deleted while the quiet-period timer is pending — timer fires as a no-op without error. → Task 7 test `cancelledKeyDoesNotFire`, Task 6 test `skipsTrashedParent`.

---

## File Structure

```
package.json                     config block, deps (pdf-lib, tsx), scripts
LICENSE                          MIT
README.md                        usage, settings, known limits (group annotation author)
addon/manifest.json              from template (name/id via config)
addon/prefs.js                   pref defaults
addon/content/preferences.xhtml  settings pane
addon/locale/{en-US,ja-JP}/{addon,mainWindow,preferences}.ftl
src/index.ts, src/addon.ts       from template, renamed
src/hooks.ts                     startup/shutdown: register notifier, menu, prefs pane
src/modules/classify.ts          pickSources()            (pure)
src/modules/pdfMerge.ts          mergePdfs()              (pure, pdf-lib)
src/modules/annotationRemap.ts   remapAnnotation()        (pure)
src/modules/mergeRecord.ts       MergeRecord              (pure, injected storage)
src/modules/scheduler.ts         DebounceScheduler        (pure, injected clock)
src/modules/mergeService.ts      mergeItem()              (Zotero)
src/modules/autoMerge.ts         registerAutoMerge()      (Zotero)
src/modules/menu.ts              registerMenu()           (Zotero)
src/utils/prefs.ts               getPref/setPref (template) + typed helpers
test-unit/*.test.ts              node:test unit tests
test/*.test.ts                   in-Zotero tests (template runner)
```

---

### Task 1: Scaffold the plugin

**Files:**
- Create: whole tree copied from `windingwind/zotero-plugin-template` (latest), then modify `package.json`, `LICENSE`, `addon/prefs.js`, `src/hooks.ts`
- Delete: `src/modules/examples.ts` and its uses in `src/hooks.ts`, `addon/locale/zh-CN/`
- Test: `test-unit/smoke.test.ts`

**Interfaces:**
- Produces: `npm run build` creates `.scaffold/build/*.xpi`; `npm run test:unit` runs `node --import tsx --test test-unit/*.test.ts`.

- [ ] **Step 1:** Copy the template into the repo root (keep `docs/`). Set `package.json` `name` "zotero-si-merge", `config` per Global Constraints, `addonName` "Zotero SI Merge", `license` "MIT", `author` "dirac6582". Replace `LICENSE` with MIT text.
- [ ] **Step 2:** `npm install`, then `npm install pdf-lib` and `npm install -D tsx`. Add script `"test:unit": "node --import tsx --test test-unit/*.test.ts"`.
- [ ] **Step 3:** Remove example module and its hooks calls; `addon/prefs.js` contains exactly:
  ```js
  pref("autoMerge", true);
  pref("originals", "keep");
  pref("quietPeriodMs", 10000);
  pref("maxWaitMs", 120000);
  pref("newItemWindowMs", 300000);
  pref("mergedRecord", "{}");
  ```
- [ ] **Step 4:** Write `test-unit/smoke.test.ts` asserting `import("pdf-lib")` exposes `PDFDocument`. Run `npm run test:unit` → PASS.
- [ ] **Step 5:** `npm run build` → exit 0, `.scaffold/build/zotero-si-merge.xpi` exists.
- [ ] **Step 6:** Commit `chore: scaffold Zotero SI Merge from plugin template`.

### Task 2: Classify attachments

**Files:**
- Create: `src/modules/classify.ts`
- Test: `test-unit/classify.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface AttachmentInfo {
    id: number; key: string; title: string; contentType: string;
    isFile: boolean;          // linkMode is a file mode, not linked_url
    fileExists: boolean; deleted: boolean; isMergedOutput: boolean;
    dateAdded: string;        // Zotero SQL date "YYYY-MM-DD HH:MM:SS"
  }
  export interface Sources { main: AttachmentInfo; supplements: AttachmentInfo[] }
  export type PickResult =
    | { ok: true; sources: Sources }
    | { ok: false; reason: "no-main" | "no-supplements" | "files-missing" | "already-merged" };
  export function pickSources(atts: AttachmentInfo[]): PickResult;
  ```

- [ ] **Step 1: Write failing tests** (helper `att(partial)` builds defaults: pdf, isFile, fileExists, not deleted, not merged):
  - `picksFullTextPdfAsMain`: [SI "Supplementary Information" added 10:00, "Full Text PDF" added 10:01] → main title "Full Text PDF", supplements = [SI].
  - `fallsBackToEarliestPdf`: ["Accepted Version" 10:00, "SM.pdf" 10:01] → main "Accepted Version".
  - `ordersSupplementsByDateThenId`: three SI with dates 10:03, 10:02, 10:02 (ids 7, 9, 8) → supplement ids [8, 9, 7].
  - `ignoresLinksAndNonPdf`: main + SI pdf + `.mov` with isFile false + docx + snapshot text/html → supplements length 1.
  - `skipsWhenOnlyNonPdfSi`: main + docx → `{ok:false, reason:"no-supplements"}`.
  - `noMainWhenNoPdf`: only html snapshot → reason "no-main".
  - `filesMissing`: main fileExists false → reason "files-missing".
  - `alreadyMerged`: any att with isMergedOutput true (not deleted) → reason "already-merged".
  - `ignoresTrashed`: SI with deleted true → reason "no-supplements".
- [ ] **Step 2:** `npm run test:unit` → FAIL (module missing).
- [ ] **Step 3:** Implement `pickSources` in `src/modules/classify.ts`. Order of checks: already-merged → filter eligible PDFs ignoring fileExists → no-main if none → choose main → no-supplements if no others → files-missing if any chosen file missing.
- [ ] **Step 4:** `npm run test:unit` → PASS.
- [ ] **Step 5:** Commit `feat: pick main PDF and SI PDFs from attachments`.

### Task 3: Merge PDFs with pdf-lib

**Files:**
- Create: `src/modules/pdfMerge.ts`
- Test: `test-unit/pdfMerge.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export class MergeError extends Error { constructor(public code: "unreadable" | "encrypted" | "empty", msg: string) }
  export interface MergeOutput { bytes: Uint8Array; pageCounts: number[] } // pageCounts[i] = pages of input i
  export async function mergePdfs(inputs: Uint8Array[]): Promise<MergeOutput>;
  ```

- [ ] **Step 1: Write failing tests** (build inputs with pdf-lib: `makePdf(nPages, width)` adds pages of distinct width so order is checkable):
  - `concatenatesInOrder`: inputs 2 pages (w=100), 3 pages (w=200) → output 5 pages; widths [100,100,200,200,200]; pageCounts [2,3].
  - `preservesPageSize`: input page 612×792 → output page 612×792.
  - `rejectsGarbage`: `new Uint8Array([1,2,3])` → rejects MergeError code "unreadable".
  - `rejectsEmptyList`: `[]` → MergeError "empty".
  - `rejectsEncrypted`: input whose trailer contains an `/Encrypt` dictionary (build by `pdfDoc.context.trailerInfo.Encrypt = pdfDoc.context.obj({})` before save) → MergeError "encrypted".
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement: `PDFDocument.load(bytes, { ignoreEncryption: false })`; map pdf-lib `EncryptedPDFError` to "encrypted", other load errors to "unreadable"; `copyPages` all pages into a new doc in input order; `save()`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat: merge PDFs in order with pdf-lib`.

### Task 4: Remap annotations to merged page numbers

**Files:**
- Create: `src/modules/annotationRemap.ts`
- Test: `test-unit/annotationRemap.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface AnnotationData {        // subset of Zotero annotation JSON
    type: string; text?: string; comment?: string; color?: string;
    pageLabel?: string; sortIndex: string; position: string; // position = JSON string
    tags?: { name: string; type?: number }[];
  }
  export function remapAnnotation(a: AnnotationData, pageOffset: number): AnnotationData;
  ```
  Zotero `sortIndex` for PDFs is `PPPPP|OOOOOO|TTTTT` (5-digit page index, 6-digit char offset, 5-digit top). `position` JSON has `pageIndex` (and for multi-page highlights `nextPageRects` — untouched).

- [ ] **Step 1: Write failing tests:**
  - `offsetZeroIsIdentity`: returns deep-equal copy, not same object.
  - `shiftsPageIndexAndSortIndex`: position `{"pageIndex":2,"rects":[[1,2,3,4]]}`, sortIndex `00002|000123|00456`, offset 10 → pageIndex 12, rects unchanged, sortIndex `00012|000123|00456`.
  - `keepsOtherFields`: type "ink", comment "c", color "#ff0000", tags [{name:"x"}], pageLabel "S3" → unchanged.
  - `keepsPositionExtraFields`: position with `paths` (ink) and `rotation` → preserved.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement `remapAnnotation` (parse/re-stringify position; rebuild sortIndex first segment with `String(n).padStart(5,"0")`).
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat: remap annotation page positions for merged PDF`.

### Task 5: Merge record

**Files:**
- Create: `src/modules/mergeRecord.ts`
- Test: `test-unit/mergeRecord.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface Storage { get(): string; set(v: string): void } // backed by pref "mergedRecord"
  export class MergeRecord {
    constructor(storage: Storage);
    isMerged(libraryID: number, parentKey: string): boolean;
    isMergedOutput(libraryID: number, attachmentKey: string): boolean;
    mark(libraryID: number, parentKey: string, attachmentKey: string): void;
    forget(libraryID: number, parentKey: string): void;
  }
  ```
  Stored JSON: `{ "<libraryID>/<parentKey>": "<attachmentKey>" }`.

- [ ] **Step 1: Write failing tests** (in-memory Storage): `isMergedAfterMark`, `isMergedOutputAfterMark`, `forgetClears`, `corruptStorageTreatedAsEmpty` (storage "not json" → isMerged false, then mark works and storage becomes valid JSON), `libraryScoped` (same key, different library → false).
- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS.
- [ ] **Step 5:** Commit `feat: persist which items were merged`.

### Task 6: Merge one item inside Zotero

**Files:**
- Create: `src/modules/mergeService.ts`
- Modify: `src/utils/prefs.ts` (add `getOriginalsMode(): "keep" | "trash"`, `getRecord(): MergeRecord`)
- Test: `test/mergeService.test.ts` (in-Zotero, `npm test`; needs Zotero 7 installed locally)

**Interfaces:**
- Consumes: `pickSources`, `mergePdfs`, `remapAnnotation`, `MergeRecord` (Tasks 2–5).
- Produces:
  ```ts
  export type MergeResult =
    | { status: "merged"; attachmentID: number; trashedOriginals: boolean }
    | { status: "skipped"; reason: string }
    | { status: "failed"; error: string };
  export async function mergeItem(parent: Zotero.Item, opts?: { originals?: "keep" | "trash" }): Promise<MergeResult>;
  ```

- [ ] **Step 1: Write failing in-Zotero tests** (fixtures: create a parent `journalArticle`, attach PDFs built with pdf-lib via `Zotero.Attachments.importFromFile` from temp files; add annotations with `Zotero.Annotations.saveFromJSON`):
  - `mergesMainThenSi`: main 2 pages ("Full Text PDF"), SI 3 pages → status merged; new child titled `Full Text PDF (with SI)`, 5 pages (read with pdf-lib), originals still present (keep).
  - `movesAnnotations`: highlight on main page 1, note on SI page 0 → merged attachment has 2 annotations at pageIndex 1 and 2.
  - `trashesOriginalsWhenVerified`: originals "trash" → main and SI `deleted === true`, restorable; merged attachment not deleted.
  - `keepsOriginalsOnAnnotationMismatch`: stub annotation save to drop one → status merged, trashedOriginals false, originals not deleted.
  - `doesNotMergeTwice`: call twice → second returns skipped "already-merged"; one merged child only.
  - `skipsWhenFileMissing`: delete SI file on disk before calling → skipped "files-missing"; no new child.
  - `skipsTrashedParent`: parent.deleted true → skipped "parent-trashed".
  - `failureLeavesOriginals`: SI bytes are garbage → status failed; no new child; originals untouched; temp file removed.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `mergeItem`: build `AttachmentInfo[]` from `parent.getAttachments()` (use `getFilePathAsync`, `IOUtils.exists`, record `isMergedOutput`); `pickSources`; `IOUtils.read` each file; `mergePdfs`; write to `PathUtils.join(PathUtils.tempDir, "simerge-<parentKey>.pdf")`; `Zotero.Attachments.importFromFile({ file, parentItemID: parent.id, title: "Full Text PDF (with SI)", contentType: "application/pdf" })`, then rename the stored file with `Zotero.Attachments.getFileBaseNameFromItem(parent)`; for each source i copy `getAnnotations()` → `toJSON`-equivalent `AnnotationData` → `remapAnnotation(a, sum(pageCounts[0..i-1]))` → `Zotero.Annotations.saveFromJSON(newAttachment, json)` (new keys); verify page count = sum and annotation count equal; `record.mark`; if originals "trash" and verified → `Zotero.Items.trashTx([ids])`. Wrap in try/finally removing temp file; on error after import, `newAttachment.eraseTx()`.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: merge main and SI PDFs for one item`.

### Task 7: Automatic merge after save

**Files:**
- Create: `src/modules/scheduler.ts`, `src/modules/autoMerge.ts`
- Modify: `src/hooks.ts` (register on startup, unregister on shutdown)
- Test: `test-unit/scheduler.test.ts`

**Interfaces:**
- Consumes: `mergeItem` (Task 6).
- Produces:
  ```ts
  export interface Clock { now(): number; setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void }
  export class DebounceScheduler {
    constructor(clock: Clock, quietMs: number, maxWaitMs: number,
                run: (key: string) => Promise<"done" | "retry">);
    touch(key: string): void;   // (re)start quiet period; first touch starts max-wait window
    cancel(key: string): void;
    dispose(): void;
  }
  export function registerAutoMerge(): () => void; // returns unregister
  ```
  `run` returns "retry" while files are still downloading; scheduler re-arms quiet period until maxWait elapsed, then drops the key.

- [ ] **Step 1: Write failing unit tests** (fake clock): `firesOnceAfterQuiet` (touch at 0 and 5000, quiet 10000 → run once at 15000), `retriesUntilMaxWait` (run returns "retry" always; quiet 10000, max 120000 → runs at 10000, 20000 … last ≤ 120000, then never), `cancelledKeyDoesNotFire`, `independentKeys`, `disposeClearsAll`.
- [ ] **Step 2:** run → FAIL. **Step 3:** implement `DebounceScheduler`.
- [ ] **Step 4:** run → PASS.
- [ ] **Step 5:** Implement `registerAutoMerge`: `Zotero.Notifier.registerObserver({ notify(event, type, ids) }, ["item"])`; on `add` of PDF attachment items whose parent was added ≤ `newItemWindowMs` before now and pref `autoMerge` true → `scheduler.touch("<libraryID>/<parentKey>")`; on `trash`/`delete` of a parent → `cancel`. `run` re-fetches the parent; returns "retry" if `mergeItem` says "files-missing" or "no-supplements" (SI may still arrive), otherwise "done". Log results with `ztoolkit.log`.
- [ ] **Step 6:** Manual check in Zotero (`npm start`): save https://www.nature.com/articles/s41524-025-01558-w via Connector with `translators.attachSupplementary` true → within ~15 s a `Full Text PDF (with SI)` child appears.
- [ ] **Step 7:** Commit `feat: merge automatically after Connector save`.

### Task 8: Context menu, settings pane, locales

**Files:**
- Create: `src/modules/menu.ts`, `addon/locale/ja-JP/*.ftl`
- Modify: `addon/content/preferences.xhtml`, `addon/locale/en-US/*.ftl`, `src/modules/preferenceScript.ts`, `src/hooks.ts`
- Test: `test/menu.test.ts` (in-Zotero)

**Interfaces:**
- Consumes: `mergeItem`.
- Produces: `registerMenu(): void` adding item-context-menu entry id `simerge-merge`; `mergeSelected(items: Zotero.Item[]): Promise<{ merged: number; skipped: number; failed: number }>`.

- [ ] **Step 1: Write failing in-Zotero test** `mergeSelectedCounts`: two mergeable items + one without SI → `{merged:2, skipped:1, failed:0}`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement menu (via `ztoolkit.Menu.register("item", …)`, shown for regular items and their PDF attachments → resolve to parent), `mergeSelected` (sequential, uses pref originals), and a progress-window summary. Strings (en-US / ja-JP):
  - `menu-merge` = "Merge Main PDF and SI" / "本文とSIのPDFを結合"
  - `merge-summary` = "{ $merged } merged, { $skipped } skipped, { $failed } failed" / "結合 { $merged } 件、スキップ { $skipped } 件、失敗 { $failed } 件"
  - `pref-auto` = "Merge automatically after saving a paper" / "論文を保存したら自動で結合する"
  - `pref-originals` = "Original files:" / "元のファイル:"; `pref-keep` = "Keep" / "残す"; `pref-trash` = "Move to Zotero trash" / "Zoteroのゴミ箱に移す"
- [ ] **Step 4:** Settings pane: checkbox bound to `autoMerge`, radiogroup bound to `originals` ("keep"/"trash").
- [ ] **Step 5:** `npm test` → PASS; `npm run build` → exit 0.
- [ ] **Step 6:** Commit `feat: add context menu and settings`.

### Task 9: README, release build, manual verification

**Files:**
- Create/Modify: `README.md`

- [ ] **Step 1:** README (English, with a short Japanese section): what it does, requirement that the Connector pref `translators.attachSupplementary` = true, settings, behavior of auto/manual, known limits (encrypted PDFs skipped; non-PDF SI untouched; group-library annotation author becomes current user).
- [ ] **Step 2:** `npm run lint:check && npm run test:unit && npm run build` → all exit 0.
- [ ] **Step 3:** Manual checklist on the user's Zotero (from spec §12): Nature (1 SI), Nature Physics (PDF SI + video links), APS PRL `pvcy-pc82` (SM.pdf), a Silverchair/ACS paper, no-SI paper (nothing happens), Scientific Reports docx-only SI (nothing happens), trash mode + restore from trash, annotated item manual merge (annotations on correct pages), encrypted PDF (originals intact).
- [ ] **Step 4:** Commit `docs: README and release notes`.
