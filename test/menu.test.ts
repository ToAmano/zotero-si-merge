import { assert } from "chai";
import { addPdf, api, newParent, pdfBytes } from "./helpers";

describe("menu (in Zotero)", function () {
  this.timeout(30000);

  it("mergeSelectedCounts", async function () {
    const a = await newParent();
    await addPdf(a, "Full Text PDF", await pdfBytes(1));
    await addPdf(a, "SM.pdf", await pdfBytes(1));
    const b = await newParent();
    await addPdf(b, "Full Text PDF", await pdfBytes(1));
    await addPdf(b, "SM.pdf", await pdfBytes(1));
    const c = await newParent();
    await addPdf(c, "Full Text PDF", await pdfBytes(1));
    const r = await api().mergeSelected([a, b, c]);
    assert.deepEqual(r, { merged: 2, skipped: 1, failed: 0 });
  });
});
