import { test } from "node:test";
import assert from "node:assert/strict";

test("pdf-lib exposes PDFDocument", async () => {
  const lib = await import("pdf-lib");
  assert.equal(typeof lib.PDFDocument.create, "function");
});
