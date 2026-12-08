import { assert } from "chai";
import { PDFDocument } from "pdf-lib";
import { addPdf, api, newParent, pdfBytes } from "./helpers";

describe("mergeService (in Zotero)", function () {
  this.timeout(30000);

  it("mergesMainThenSi", async function () {
    const parent = await newParent();
    await addPdf(parent, "Full Text PDF", await pdfBytes(2, 100));
    await addPdf(parent, "Supplementary Information", await pdfBytes(3, 200));
    const r = await api().mergeItem(parent, { originals: "keep" });
    assert.equal(r.status, "merged");
    const merged = Zotero.Items.get(r.attachmentID) as Zotero.Item;
    assert.equal(merged.getField("title"), "Full Text PDF (with SI)");
    const doc = await PDFDocument.load(
      await IOUtils.read((await merged.getFilePathAsync()) as string),
    );
    assert.deepEqual(
      doc.getPages().map((p) => p.getWidth()),
      [100, 100, 200, 200, 200],
    );
  });

  it("movesAnnotations", async function () {
    const parent = await newParent();
    const main = await addPdf(parent, "Full Text PDF", await pdfBytes(2));
    const si = await addPdf(parent, "SM.pdf", await pdfBytes(3));
    for (const [att, page] of [
      [main, 1],
      [si, 0],
    ] as const) {
      await Zotero.Annotations.saveFromJSON(att, {
        key: Zotero.Utilities.generateObjectKey(),
        type: "highlight",
        text: "t",
        comment: "",
        color: "#ffd400",
        pageLabel: String(page + 1),
        sortIndex: `${String(page).padStart(5, "0")}|000000|00000`,
        position: { pageIndex: page, rects: [[0, 0, 10, 10]] },
        tags: [],
      } as any);
    }
    const r = await api().mergeItem(parent, { originals: "trash" });
    assert.equal(r.status, "merged");
    assert.isTrue(r.trashedOriginals);
    const anns = (
      Zotero.Items.get(r.attachmentID) as Zotero.Item
    ).getAnnotations();
    assert.deepEqual(
      anns
        .map((a: Zotero.Item) => JSON.parse(a.annotationPosition).pageIndex)
        .sort(),
      [1, 2],
    );
    assert.isTrue(main.deleted && si.deleted);
  });

  it("skipsWhenFileMissing", async function () {
    const parent = await newParent();
    await addPdf(parent, "Full Text PDF", await pdfBytes(1));
    const si = await addPdf(parent, "SM.pdf", await pdfBytes(1));
    await IOUtils.remove((await si.getFilePathAsync()) as string);
    const r = await api().mergeItem(parent, { originals: "keep" });
    assert.deepEqual(r, { status: "skipped", reason: "files-missing" });
    assert.equal(parent.getAttachments().length, 2);
  });

  it("doesNotMergeTwice", async function () {
    const parent = await newParent();
    await addPdf(parent, "Full Text PDF", await pdfBytes(1));
    await addPdf(parent, "SM.pdf", await pdfBytes(1));
    await api().mergeItem(parent, { originals: "keep" });
    const r2 = await api().mergeItem(parent, { originals: "keep" });
    assert.deepEqual(r2, { status: "skipped", reason: "already-merged" });
  });
});
