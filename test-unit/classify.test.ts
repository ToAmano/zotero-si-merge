import { test } from "node:test";
import assert from "node:assert/strict";
import { pickSources, type AttachmentInfo } from "../src/modules/classify";

let nextId = 1;
function att(p: Partial<AttachmentInfo>): AttachmentInfo {
  const id = p.id ?? nextId++;
  return {
    id,
    key: `K${id}`,
    title: "x.pdf",
    contentType: "application/pdf",
    isFile: true,
    fileExists: true,
    deleted: false,
    isMergedOutput: false,
    dateAdded: "2026-12-07 10:00:00",
    ...p,
  };
}

test("picksFullTextPdfAsMain", () => {
  const si = att({
    title: "Supplementary Information",
    dateAdded: "2026-12-07 10:00:00",
  });
  const main = att({
    title: "Full Text PDF",
    dateAdded: "2026-12-07 10:01:00",
  });
  const r = pickSources([si, main]);
  assert.ok(r.ok);
  assert.equal(r.sources.main.title, "Full Text PDF");
  assert.deepEqual(
    r.sources.supplements.map((a) => a.id),
    [si.id],
  );
});

test("fallsBackToEarliestPdf", () => {
  const a = att({
    title: "Accepted Version",
    dateAdded: "2026-12-07 10:00:00",
  });
  const b = att({ title: "SM.pdf", dateAdded: "2026-12-07 10:01:00" });
  const r = pickSources([b, a]);
  assert.ok(r.ok);
  assert.equal(r.sources.main.title, "Accepted Version");
});

test("ordersSupplementsByDateThenId", () => {
  const main = att({
    title: "Full Text PDF",
    dateAdded: "2026-12-07 09:00:00",
  });
  const s7 = att({ id: 7, dateAdded: "2026-12-07 10:03:00" });
  const s9 = att({ id: 9, dateAdded: "2026-12-07 10:02:00" });
  const s8 = att({ id: 8, dateAdded: "2026-12-07 10:02:00" });
  const r = pickSources([main, s7, s9, s8]);
  assert.ok(r.ok);
  assert.deepEqual(
    r.sources.supplements.map((a) => a.id),
    [8, 9, 7],
  );
});

test("ignoresLinksAndNonPdf", () => {
  const r = pickSources([
    att({ title: "Full Text PDF" }),
    att({ title: "SM.pdf" }),
    att({
      title: "Nodal_rings_Weyl_points.mov",
      contentType: "video/quicktime",
      isFile: false,
    }),
    att({
      title: "SI.docx",
      contentType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    }),
    att({ title: "Snapshot", contentType: "text/html" }),
    att({ title: "linked pdf", isFile: false }),
  ]);
  assert.ok(r.ok);
  assert.equal(r.sources.supplements.length, 1);
});

test("skipsWhenOnlyNonPdfSi", () => {
  const r = pickSources([
    att({ title: "Full Text PDF" }),
    att({ title: "SI.docx", contentType: "application/msword" }),
  ]);
  assert.deepEqual(r, { ok: false, reason: "no-supplements" });
});

test("noMainWhenNoPdf", () => {
  const r = pickSources([att({ title: "Snapshot", contentType: "text/html" })]);
  assert.deepEqual(r, { ok: false, reason: "no-main" });
});

test("filesMissing", () => {
  const r = pickSources([
    att({ title: "Full Text PDF", fileExists: false }),
    att({ title: "SM.pdf" }),
  ]);
  assert.deepEqual(r, { ok: false, reason: "files-missing" });
});

test("alreadyMerged", () => {
  const r = pickSources([
    att({ title: "Full Text PDF" }),
    att({ title: "SM.pdf" }),
    att({ title: "Full Text PDF (with SI)", isMergedOutput: true }),
  ]);
  assert.deepEqual(r, { ok: false, reason: "already-merged" });
});

test("ignoresTrashed", () => {
  const r = pickSources([
    att({ title: "Full Text PDF" }),
    att({ title: "SM.pdf", deleted: true }),
  ]);
  assert.deepEqual(r, { ok: false, reason: "no-supplements" });
});
