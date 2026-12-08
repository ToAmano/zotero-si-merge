export interface AttachmentInfo {
  id: number;
  key: string;
  title: string;
  contentType: string;
  /** linkMode is a file mode (stored or linked file), not a link to a URL */
  isFile: boolean;
  fileExists: boolean;
  deleted: boolean;
  isMergedOutput: boolean;
  /** Zotero SQL date "YYYY-MM-DD HH:MM:SS" */
  dateAdded: string;
}

export interface Sources {
  main: AttachmentInfo;
  supplements: AttachmentInfo[];
}

export type PickResult =
  | { ok: true; sources: Sources }
  | {
      ok: false;
      reason: "no-main" | "no-supplements" | "files-missing" | "already-merged";
    };

export const MAIN_PDF_TITLE = "Full Text PDF";

function byDateThenId(a: AttachmentInfo, b: AttachmentInfo): number {
  if (a.dateAdded !== b.dateAdded) return a.dateAdded < b.dateAdded ? -1 : 1;
  return a.id - b.id;
}

export function pickSources(atts: AttachmentInfo[]): PickResult {
  if (atts.some((a) => a.isMergedOutput && !a.deleted)) {
    return { ok: false, reason: "already-merged" };
  }
  const pdfs = atts
    .filter(
      (a) =>
        !a.deleted &&
        a.isFile &&
        !a.isMergedOutput &&
        a.contentType === "application/pdf",
    )
    .sort(byDateThenId);
  if (!pdfs.length) return { ok: false, reason: "no-main" };

  const main = pdfs.find((a) => a.title === MAIN_PDF_TITLE) ?? pdfs[0];
  const supplements = pdfs.filter((a) => a !== main);
  if (!supplements.length) return { ok: false, reason: "no-supplements" };
  if (!main.fileExists || supplements.some((a) => !a.fileExists)) {
    return { ok: false, reason: "files-missing" };
  }
  return { ok: true, sources: { main, supplements } };
}
