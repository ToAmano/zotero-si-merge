import { PDFDocument } from "pdf-lib";
import { config } from "../package.json";

// Runs inside Zotero via `npm test` (zotero-plugin-scaffold).
export const api = () => (Zotero as any)[config.addonInstance].api;

export async function pdfBytes(n: number, w = 100): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([w, 100]);
  return d.save();
}

export async function addPdf(
  parent: Zotero.Item,
  title: string,
  bytes: Uint8Array,
) {
  const tmp = PathUtils.join(
    PathUtils.tempDir,
    `simerge-test-${Date.now()}-${Math.random()}.pdf`,
  );
  await IOUtils.write(tmp, bytes);
  const att = await Zotero.Attachments.importFromFile({
    file: tmp,
    parentItemID: parent.id,
    title,
    contentType: "application/pdf",
  });
  await IOUtils.remove(tmp);
  return att;
}

export async function newParent() {
  const item = new Zotero.Item("journalArticle");
  item.setField("title", "SI Merge test");
  await item.saveTx();
  return item;
}
