import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { mergePdfs, MergeError } from "../src/modules/pdfMerge";

async function makePdf(
  nPages: number,
  width = 100,
  height = 200,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < nPages; i++) doc.addPage([width, height]);
  return doc.save();
}

test("concatenatesInOrder", async () => {
  const out = await mergePdfs([await makePdf(2, 100), await makePdf(3, 200)]);
  const doc = await PDFDocument.load(out.bytes);
  assert.equal(doc.getPageCount(), 5);
  assert.deepEqual(
    doc.getPages().map((p) => p.getWidth()),
    [100, 100, 200, 200, 200],
  );
  assert.deepEqual(out.pageCounts, [2, 3]);
});

test("preservesPageSize", async () => {
  const out = await mergePdfs([await makePdf(1, 612, 792)]);
  const page = (await PDFDocument.load(out.bytes)).getPage(0);
  assert.equal(page.getWidth(), 612);
  assert.equal(page.getHeight(), 792);
});

test("rejectsGarbage", async () => {
  await assert.rejects(
    mergePdfs([new Uint8Array([1, 2, 3])]),
    (e: unknown) => e instanceof MergeError && e.code === "unreadable",
  );
});

test("rejectsEmptyList", async () => {
  await assert.rejects(
    mergePdfs([]),
    (e: unknown) => e instanceof MergeError && e.code === "empty",
  );
});

test("rejectsEncrypted", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([100, 100]);
  doc.context.trailerInfo.Encrypt = doc.context.obj({});
  const bytes = await doc.save();
  await assert.rejects(
    mergePdfs([bytes]),
    (e: unknown) => e instanceof MergeError && e.code === "encrypted",
  );
});
