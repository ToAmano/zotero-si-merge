import type { AnnotationData } from "./annotationRemap";
import {
  MERGED_TITLE,
  type PortAttachment,
  type ZoteroPort,
} from "./mergeCore";
import type { MergeRecord } from "./mergeRecord";

function toAnnotationData(a: Zotero.Item): AnnotationData {
  return {
    type: a.annotationType,
    text: a.annotationText ?? undefined,
    comment: a.annotationComment ?? undefined,
    color: a.annotationColor ?? undefined,
    pageLabel: a.annotationPageLabel ?? undefined,
    sortIndex: a.annotationSortIndex,
    position: a.annotationPosition,
    tags: a.getTags().map((t) => ({ name: t.tag, type: t.type })),
    isExternal: !!a.annotationIsExternal,
  };
}

function getItem(id: number): Zotero.Item {
  const item = Zotero.Items.get(id);
  if (!item) throw new Error(`Item ${id} not found`);
  return item;
}

/** Real-Zotero implementation of ZoteroPort for one parent item. */
export class ItemPort implements ZoteroPort {
  constructor(
    private item: Zotero.Item,
    private record: MergeRecord,
  ) {}

  async parent() {
    return {
      libraryID: this.item.libraryID,
      key: this.item.key,
      deleted: this.item.deleted,
    };
  }

  async attachments(): Promise<PortAttachment[]> {
    const atts = await Zotero.Items.getAsync(this.item.getAttachments(true));
    return Promise.all(
      atts.map(async (a) => {
        const path = a.isFileAttachment() ? await a.getFilePathAsync() : false;
        return {
          id: a.id,
          key: a.key,
          title: a.getField("title") as string,
          contentType: a.attachmentContentType,
          isFile: a.isFileAttachment(),
          fileExists: !!path && (await IOUtils.exists(path)),
          deleted: a.deleted,
          isMergedOutput: this.record.isMergedOutput(a.libraryID, a.key),
          dateAdded: a.dateAdded,
        };
      }),
    );
  }

  async readFile(id: number): Promise<Uint8Array> {
    const a = getItem(id);
    const path = await a.getFilePathAsync();
    if (!path) throw new Error(`No file for attachment ${a.key}`);
    return new Uint8Array(await IOUtils.read(path));
  }

  async importMerged(bytes: Uint8Array) {
    const tmp = PathUtils.join(
      PathUtils.tempDir,
      `simerge-${this.item.key}-${Date.now()}.pdf`,
    );
    await IOUtils.write(tmp, bytes);
    try {
      const att = await Zotero.Attachments.importFromFile({
        file: tmp,
        parentItemID: this.item.id,
        title: MERGED_TITLE,
        contentType: "application/pdf",
      });
      try {
        const base = Zotero.Attachments.getFileBaseNameFromItem(this.item);
        if (base) await att.renameAttachmentFile(`${base}.pdf`, false, true);
      } catch (e) {
        ztoolkit.log("simerge: rename failed (kept temp name)", e);
      }
      return { id: att.id, key: att.key };
    } finally {
      await IOUtils.remove(tmp, { ignoreAbsent: true });
    }
  }

  readImported(id: number) {
    return this.readFile(id);
  }

  async getAnnotations(id: number) {
    return getItem(id).getAnnotations().map(toAnnotationData);
  }

  async saveAnnotation(targetID: number, a: AnnotationData) {
    const target = getItem(targetID);
    await Zotero.Annotations.saveFromJSON(target, {
      key: Zotero.Utilities.generateObjectKey(),
      type: a.type,
      text: a.text,
      comment: a.comment,
      color: a.color,
      pageLabel: a.pageLabel,
      sortIndex: a.sortIndex,
      position: JSON.parse(a.position),
      tags: a.tags ?? [],
    } as any);
  }

  async countAnnotations(id: number) {
    const target = getItem(id);
    if (
      target
        .getAnnotations()
        .some((a: Zotero.Item) => a.annotationType === "image")
    ) {
      try {
        await (Zotero as any).PDFWorker.renderAttachmentAnnotations(id);
      } catch (e) {
        ztoolkit.log("simerge: image annotation render failed", e);
      }
    }
    return target
      .getAnnotations()
      .filter((a: Zotero.Item) => !a.annotationIsExternal).length;
  }

  async trash(ids: number[]) {
    await Zotero.Items.trashTx(ids);
  }

  async erase(id: number) {
    await getItem(id).eraseTx();
  }
}
