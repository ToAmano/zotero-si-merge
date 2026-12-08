import { PDFDocument } from "pdf-lib";
import { pickSources, type AttachmentInfo } from "./classify";
import { mergePdfs } from "./pdfMerge";
import { remapAnnotation, type AnnotationData } from "./annotationRemap";
import type { MergeRecord } from "./mergeRecord";

export const MERGED_TITLE = "Full Text PDF (with SI)";

export type OriginalsMode = "keep" | "trash";

export type MergeResult =
  | { status: "merged"; attachmentID: number; trashedOriginals: boolean }
  | { status: "skipped"; reason: string }
  | { status: "failed"; error: string };

export type PortAttachment = AttachmentInfo;

/** Everything mergeItemWith needs from Zotero, for one parent item. */
export interface ZoteroPort {
  parent(): Promise<{ libraryID: number; key: string; deleted: boolean }>;
  /** Child attachments; isMergedOutput must reflect the MergeRecord. */
  attachments(): Promise<PortAttachment[]>;
  readFile(attachmentID: number): Promise<Uint8Array>;
  /** Import bytes as a new child PDF titled MERGED_TITLE (temp file handled inside). */
  importMerged(bytes: Uint8Array): Promise<{ id: number; key: string }>;
  readImported(attachmentID: number): Promise<Uint8Array>;
  getAnnotations(attachmentID: number): Promise<AnnotationData[]>;
  saveAnnotation(targetAttachmentID: number, a: AnnotationData): Promise<void>;
  countAnnotations(attachmentID: number): Promise<number>;
  trash(attachmentIDs: number[]): Promise<void>;
  erase(attachmentID: number): Promise<void>;
}

export async function mergeItemWith(
  port: ZoteroPort,
  record: MergeRecord,
  opts: { originals: OriginalsMode },
): Promise<MergeResult> {
  const parent = await port.parent();
  if (parent.deleted) return { status: "skipped", reason: "parent-trashed" };

  const pick = pickSources(await port.attachments());
  if (!pick.ok) return { status: "skipped", reason: pick.reason };
  const sources = [pick.sources.main, ...pick.sources.supplements];

  let imported: { id: number; key: string } | undefined;
  try {
    const inputs = await Promise.all(sources.map((s) => port.readFile(s.id)));
    const merged = await mergePdfs(inputs);
    const expectedPages = merged.pageCounts.reduce((a, b) => a + b, 0);

    imported = await port.importMerged(merged.bytes);
    const check = await PDFDocument.load(await port.readImported(imported.id));
    if (check.getPageCount() !== expectedPages) {
      throw new Error(
        `Merged PDF has ${check.getPageCount()} pages, expected ${expectedPages}`,
      );
    }

    let expectedAnnotations = 0;
    let offset = 0;
    for (const [i, s] of sources.entries()) {
      const anns = await port.getAnnotations(s.id);
      expectedAnnotations += anns.length;
      for (const a of anns) {
        await port.saveAnnotation(imported.id, remapAnnotation(a, offset));
      }
      offset += merged.pageCounts[i];
    }
    const annotationsOk =
      (await port.countAnnotations(imported.id)) === expectedAnnotations;

    record.mark(parent.libraryID, parent.key, imported.key);

    let trashedOriginals = false;
    if (opts.originals === "trash" && annotationsOk) {
      await port.trash(sources.map((s) => s.id));
      trashedOriginals = true;
    }
    return { status: "merged", attachmentID: imported.id, trashedOriginals };
  } catch (e) {
    if (imported) {
      try {
        await port.erase(imported.id);
      } catch {
        // best effort; originals are untouched either way
      }
    }
    return { status: "failed", error: String(e) };
  }
}
