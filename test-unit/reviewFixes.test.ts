import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { PDFDocument } from "pdf-lib";
import { mergePdfs } from "../src/modules/pdfMerge";
import { pickSources, type AttachmentInfo } from "../src/modules/classify";
import {
  mergeItemWith,
  MERGED_TITLE,
  type ZoteroPort,
} from "../src/modules/mergeCore";
import { MergeRecord } from "../src/modules/mergeRecord";
import type { AnnotationData } from "../src/modules/annotationRemap";

async function pdf(n: number, w = 100): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([w, 100]);
  return d.save();
}

let nid = 1;
function att(p: Partial<AttachmentInfo>): AttachmentInfo {
  const id = p.id ?? nid++;
  return {
    id,
    key: `K${id}`,
    title: "x.pdf",
    contentType: "application/pdf",
    isFile: true,
    fileExists: true,
    deleted: false,
    isMergedOutput: false,
    dateAdded: `2026-12-07 10:00:${String(id % 60).padStart(2, "0")}`,
    ...p,
  };
}

// C1
test("acceptsCrossRealmUint8Array", async () => {
  const bytes = await pdf(2);
  const foreign = vm.runInNewContext("new Uint8Array(n)", { n: bytes.length });
  foreign.set(bytes);
  const out = await mergePdfs([foreign]);
  assert.deepEqual(out.pageCounts, [2]);
});

// I2
test("mergedTitleCountsAsMergedOutput", () => {
  const r = pickSources([
    att({ title: "Full Text PDF", dateAdded: "2026-12-07 10:00:00" }),
    att({ title: "SM.pdf", dateAdded: "2026-12-07 10:00:01" }),
    att({ title: MERGED_TITLE, dateAdded: "2026-12-07 10:00:30" }),
  ]);
  assert.deepEqual(r, { ok: false, reason: "already-merged" });
});

// I1: SI arriving after a merge is appended to the merged output
test("laterSiExtendsMergedOutput", () => {
  const merged = att({
    title: MERGED_TITLE,
    isMergedOutput: true,
    dateAdded: "2026-12-07 10:00:30",
  });
  const r = pickSources([
    att({ title: "Full Text PDF", dateAdded: "2026-12-07 10:00:00" }),
    att({ title: "Supplement 1", dateAdded: "2026-12-07 10:00:05" }),
    merged,
    att({ id: 77, title: "Supplement 2", dateAdded: "2026-12-07 10:00:45" }),
  ]);
  assert.ok(r.ok);
  assert.equal(r.sources.main.id, merged.id);
  assert.deepEqual(
    r.sources.supplements.map((a) => a.id),
    [77],
  );
  assert.equal(r.sources.replacesMerged, true);
});

// I4
test("mainTitleVariantsBeatEarlierSi", () => {
  for (const mainTitle of [
    "ScienceDirect Full Text PDF",
    "Accepted Version",
    "Submitted Version",
    "Preprint PDF",
  ]) {
    const r = pickSources([
      att({
        title: "Supplementary Information",
        dateAdded: "2026-12-07 10:00:00",
      }),
      att({ title: mainTitle, dateAdded: "2026-12-07 10:00:09" }),
    ]);
    assert.ok(r.ok, mainTitle);
    assert.equal(r.sources.main.title, mainTitle);
  }
});

test("siLikeTitlesNotChosenAsMainFallback", () => {
  const r = pickSources([
    att({ title: "SM.pdf", dateAdded: "2026-12-07 10:00:00" }),
    att({ title: "Supplement 1", dateAdded: "2026-12-07 10:00:01" }),
    att({ title: "nphys1234.pdf", dateAdded: "2026-12-07 10:00:02" }),
  ]);
  assert.ok(r.ok);
  assert.equal(r.sources.main.title, "nphys1234.pdf");
});

// shared fake port
class Port implements ZoteroPort {
  atts: (AttachmentInfo & { bytes: Uint8Array; anns: AnnotationData[] })[] = [];
  n = 500;
  delay = 0;
  constructor(public record: MergeRecord) {}
  add(
    title: string,
    bytes: Uint8Array,
    anns: AnnotationData[] = [],
    extra: Partial<AttachmentInfo> = {},
  ) {
    const a = { ...att({ id: this.n++, title, ...extra }), bytes, anns };
    this.atts.push(a);
    return a;
  }
  async parent() {
    return { libraryID: 1, key: "P", deleted: false };
  }
  async attachments() {
    return this.atts.map((a) => ({
      ...a,
      isMergedOutput: a.isMergedOutput || this.record.isMergedOutput(1, a.key),
    }));
  }
  async readFile(id: number) {
    await new Promise((r) => setTimeout(r, this.delay));
    return this.atts.find((a) => a.id === id)!.bytes;
  }
  async importMerged(bytes: Uint8Array) {
    const a = this.add(MERGED_TITLE, bytes, [], {
      dateAdded: "2026-12-07 10:00:59",
    });
    return { id: a.id, key: a.key };
  }
  async readImported(id: number) {
    return this.readFile(id);
  }
  async getAnnotations(id: number) {
    return this.atts.find((a) => a.id === id)!.anns;
  }
  async saveAnnotation(t: number, a: AnnotationData) {
    this.atts.find((x) => x.id === t)!.anns.push(a);
  }
  async countAnnotations(id: number) {
    return this.atts.find((a) => a.id === id)!.anns.length;
  }
  async trash(ids: number[]) {
    ids.forEach((id) => (this.atts.find((a) => a.id === id)!.deleted = true));
  }
  async erase(id: number) {
    this.atts = this.atts.filter((a) => a.id !== id);
  }
}
function port() {
  let v = "{}";
  return new Port(new MergeRecord({ get: () => v, set: (x) => (v = x) }));
}

// I3
test("concurrentMergesOfSameParentCreateOneOutput", async () => {
  const p = port();
  p.delay = 20;
  p.add("Full Text PDF", await pdf(1), [], {
    dateAdded: "2026-12-07 10:00:00",
  });
  p.add("SM.pdf", await pdf(1), [], { dateAdded: "2026-12-07 10:00:01" });
  const [a, b] = await Promise.all([
    mergeItemWith(p, p.record, { originals: "keep" }),
    mergeItemWith(p, p.record, { originals: "keep" }),
  ]);
  assert.equal(p.atts.filter((x) => x.title === MERGED_TITLE).length, 1);
  assert.deepEqual([a.status, b.status].sort(), ["merged", "skipped"]);
});

// I1 end-to-end: old merged output is trashed and replaced
test("remergeTrashesOldMergedOutput", async () => {
  const p = port();
  p.add("Full Text PDF", await pdf(1, 100), [], {
    dateAdded: "2026-12-07 10:00:00",
  });
  p.add("Supplement 1", await pdf(1, 200), [], {
    dateAdded: "2026-12-07 10:00:01",
  });
  await mergeItemWith(p, p.record, { originals: "keep" });
  const first = p.atts.find((x) => x.title === MERGED_TITLE)!;
  p.add("Supplement 2", await pdf(1, 300), [], {
    dateAdded: "2026-12-07 10:01:30",
  });
  p.importMerged = async (bytes) => {
    const a = p.add(MERGED_TITLE, bytes, [], {
      dateAdded: "2026-12-07 10:02:00",
    });
    return { id: a.id, key: a.key };
  };
  const r = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.equal(r.status, "merged");
  assert.equal(first.deleted, true);
  const live = p.atts.filter((x) => x.title === MERGED_TITLE && !x.deleted);
  assert.equal(live.length, 1);
  const doc = await PDFDocument.load(live[0].bytes);
  assert.deepEqual(
    doc.getPages().map((x) => x.getWidth()),
    [100, 200, 300],
  );
});

// Minor 1 re-graded: external (PDF-embedded) annotations are not duplicated
test("skipsExternalAnnotations", async () => {
  const p = port();
  const ext: AnnotationData = {
    type: "highlight",
    sortIndex: "00000|000000|00000",
    position: JSON.stringify({ pageIndex: 0, rects: [] }),
    isExternal: true,
  };
  const own: AnnotationData = { ...ext, isExternal: false };
  p.add("Full Text PDF", await pdf(1), [ext, own], {
    dateAdded: "2026-12-07 10:00:00",
  });
  p.add("SM.pdf", await pdf(1), [], { dateAdded: "2026-12-07 10:00:01" });
  const r = await mergeItemWith(p, p.record, { originals: "trash" });
  assert.equal(r.status === "merged" && r.trashedOriginals, true);
  assert.equal(p.atts.find((x) => x.title === MERGED_TITLE)!.anns.length, 1);
});
