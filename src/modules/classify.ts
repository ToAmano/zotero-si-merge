export interface AttachmentInfo {
  id: number;
  key: string;
  title: string;
  contentType: string;
  /** linkMode is a file mode (stored or linked file), not a link to a URL */
  isFile: boolean;
  fileExists: boolean;
  deleted: boolean;
  /** Recorded by the plugin as a merged output (title is also checked) */
  isMergedOutput: boolean;
  /** Zotero SQL date "YYYY-MM-DD HH:MM:SS" */
  dateAdded: string;
}

export interface Sources {
  main: AttachmentInfo;
  supplements: AttachmentInfo[];
  /** main is an earlier merged output that newer SI is appended to */
  replacesMerged?: boolean;
}

export type PickResult =
  | { ok: true; sources: Sources }
  | {
      ok: false;
      reason: "no-main" | "no-supplements" | "files-missing" | "already-merged";
    };

export const MAIN_PDF_TITLE = "Full Text PDF";
export const MERGED_TITLE = "Full Text PDF (with SI)";

const MAIN_TITLE_RE =
  /full text pdf|accepted version|submitted version|published version|preprint pdf/i;
const SI_TITLE_RE =
  /suppl|support|\bSI\b|\bSM\b|\bESM\b|\bMOESM|^S\d|^SM[\W_]|_SM[\W_]|_SI[\W_]/i;

function byDateThenId(a: AttachmentInfo, b: AttachmentInfo): number {
  if (a.dateAdded !== b.dateAdded) return a.dateAdded < b.dateAdded ? -1 : 1;
  return a.id - b.id;
}

function isMerged(a: AttachmentInfo): boolean {
  return a.isMergedOutput || a.title === MERGED_TITLE;
}

function chooseMain(pdfs: AttachmentInfo[]): AttachmentInfo {
  return (
    pdfs.find((a) => a.title === MAIN_PDF_TITLE) ??
    pdfs.find((a) => MAIN_TITLE_RE.test(a.title)) ??
    pdfs.find((a) => !SI_TITLE_RE.test(a.title)) ??
    pdfs[0]
  );
}

function filesOk(main: AttachmentInfo, supplements: AttachmentInfo[]) {
  return main.fileExists && supplements.every((a) => a.fileExists);
}

export function pickSources(atts: AttachmentInfo[]): PickResult {
  const live = atts.filter(
    (a) => !a.deleted && a.isFile && a.contentType === "application/pdf",
  );
  const merged = live.filter(isMerged).sort(byDateThenId).pop();
  if (merged) {
    // Append SI that arrived after the last merge; otherwise nothing to do.
    const newer = live
      .filter((a) => !isMerged(a) && byDateThenId(a, merged) > 0)
      .sort(byDateThenId);
    if (!newer.length) return { ok: false, reason: "already-merged" };
    if (!filesOk(merged, newer)) return { ok: false, reason: "files-missing" };
    return {
      ok: true,
      sources: { main: merged, supplements: newer, replacesMerged: true },
    };
  }

  const pdfs = live.sort(byDateThenId);
  if (!pdfs.length) return { ok: false, reason: "no-main" };
  const main = chooseMain(pdfs);
  const supplements = pdfs.filter((a) => a !== main);
  if (!supplements.length) return { ok: false, reason: "no-supplements" };
  if (!filesOk(main, supplements))
    return { ok: false, reason: "files-missing" };
  return { ok: true, sources: { main, supplements } };
}
