import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  mergeItemWith,
  MERGED_TITLE,
  type ZoteroPort,
  type PortAttachment,
} from "../src/modules/mergeCore";
import { MergeRecord } from "../src/modules/mergeRecord";
import type { AnnotationData } from "../src/modules/annotationRemap";

async function pdf(n: number, w = 100): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([w, 100]);
  return d.save();
}

function ann(pageIndex: number, type = "highlight"): AnnotationData {
  return {
    type,
    text: "t",
    comment: "",
    color: "#ffd400",
    pageLabel: String(pageIndex + 1),
    sortIndex: `${String(pageIndex).padStart(5, "0")}|000000|00000`,
    position: JSON.stringify({ pageIndex, rects: [[0, 0, 1, 1]] }),
    tags: [],
  };
}

interface FakeAtt extends PortAttachment {
  bytes: Uint8Array;
  annotations: AnnotationData[];
}

class FakePort implements ZoteroPort {
  libraryID = 1;
  parentKey = "P1";
  parentDeleted = false;
  atts: FakeAtt[] = [];
  nextId = 100;
  dropAnnotation = false;
  calls: string[] = [];
  constructor(public record: MergeRecord) {}
  add(title: string, bytes: Uint8Array, extra: Partial<FakeAtt> = {}) {
    const id = this.nextId++;
    this.atts.push({
      id,
      key: `A${id}`,
      title,
      contentType: "application/pdf",
      isFile: true,
      fileExists: true,
      deleted: false,
      isMergedOutput: false,
      dateAdded: `2026-12-07 10:00:${String(id % 60).padStart(2, "0")}`,
      bytes,
      annotations: [],
      ...extra,
    });
    return this.atts[this.atts.length - 1];
  }
  async parent() {
    return {
      libraryID: this.libraryID,
      key: this.parentKey,
      deleted: this.parentDeleted,
    };
  }
  async attachments() {
    return this.atts.map((a) => ({
      ...a,
      isMergedOutput: this.record.isMergedOutput(this.libraryID, a.key),
    }));
  }
  async readFile(id: number) {
    return this.atts.find((a) => a.id === id)!.bytes;
  }
  async importMerged(bytes: Uint8Array) {
    const a = this.add(MERGED_TITLE, bytes);
    return { id: a.id, key: a.key };
  }
  async readImported(id: number) {
    return this.readFile(id);
  }
  async getAnnotations(id: number) {
    return this.atts.find((a) => a.id === id)!.annotations;
  }
  async saveAnnotation(targetId: number, a: AnnotationData) {
    if (this.dropAnnotation) {
      this.dropAnnotation = false;
      return;
    }
    this.atts.find((x) => x.id === targetId)!.annotations.push(a);
  }
  async countAnnotations(id: number) {
    return this.atts.find((a) => a.id === id)!.annotations.length;
  }
  async trash(ids: number[]) {
    this.calls.push(`trash:${ids.join(",")}`);
    ids.forEach((id) => (this.atts.find((a) => a.id === id)!.deleted = true));
  }
  async erase(id: number) {
    this.calls.push(`erase:${id}`);
    this.atts = this.atts.filter((a) => a.id !== id);
  }
}

function setup() {
  let v = "{}";
  const record = new MergeRecord({ get: () => v, set: (x) => (v = x) });
  return new FakePort(record);
}

test("mergesMainThenSi", async () => {
  const p = setup();
  p.add("Full Text PDF", await pdf(2, 100));
  p.add("Supplementary Information", await pdf(3, 200));
  const r = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.equal(r.status, "merged");
  const merged = p.atts.find((a) => a.title === MERGED_TITLE)!;
  const doc = await PDFDocument.load(merged.bytes);
  assert.deepEqual(
    doc.getPages().map((x) => x.getWidth()),
    [100, 100, 200, 200, 200],
  );
  assert.equal(p.atts.filter((a) => a.deleted).length, 0);
});

test("movesAnnotations", async () => {
  const p = setup();
  p.add("Full Text PDF", await pdf(2), { annotations: [ann(1)] });
  p.add("SM.pdf", await pdf(3), { annotations: [ann(0, "note")] });
  const r = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.equal(r.status, "merged");
  const merged = p.atts.find((a) => a.title === MERGED_TITLE)!;
  assert.deepEqual(
    merged.annotations.map((a) => JSON.parse(a.position).pageIndex),
    [1, 2],
  );
  assert.deepEqual(
    merged.annotations.map((a) => a.type),
    ["highlight", "note"],
  );
});

test("trashesOriginalsWhenVerified", async () => {
  const p = setup();
  const main = p.add("Full Text PDF", await pdf(1));
  const si = p.add("SM.pdf", await pdf(1));
  const r = await mergeItemWith(p, p.record, { originals: "trash" });
  assert.deepEqual(r.status === "merged" && r.trashedOriginals, true);
  assert.equal(main.deleted, true);
  assert.equal(si.deleted, true);
  assert.equal(p.atts.find((a) => a.title === MERGED_TITLE)!.deleted, false);
});

test("keepsOriginalsOnAnnotationMismatch", async () => {
  const p = setup();
  const main = p.add("Full Text PDF", await pdf(1), {
    annotations: [ann(0), ann(0)],
  });
  p.add("SM.pdf", await pdf(1));
  p.dropAnnotation = true;
  const r = await mergeItemWith(p, p.record, { originals: "trash" });
  assert.equal(r.status, "merged");
  assert.equal(r.status === "merged" && r.trashedOriginals, false);
  assert.equal(main.deleted, false);
});

test("doesNotMergeTwice", async () => {
  const p = setup();
  p.add("Full Text PDF", await pdf(1));
  p.add("SM.pdf", await pdf(1));
  await mergeItemWith(p, p.record, { originals: "keep" });
  const r2 = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.deepEqual(r2, { status: "skipped", reason: "already-merged" });
  assert.equal(p.atts.filter((a) => a.title === MERGED_TITLE).length, 1);
});

test("skipsWhenFileMissing", async () => {
  const p = setup();
  p.add("Full Text PDF", await pdf(1));
  p.add("SM.pdf", await pdf(1), { fileExists: false });
  const r = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.deepEqual(r, { status: "skipped", reason: "files-missing" });
  assert.equal(p.atts.length, 2);
});

test("skipsTrashedParent", async () => {
  const p = setup();
  p.parentDeleted = true;
  p.add("Full Text PDF", await pdf(1));
  p.add("SM.pdf", await pdf(1));
  const r = await mergeItemWith(p, p.record, { originals: "keep" });
  assert.deepEqual(r, { status: "skipped", reason: "parent-trashed" });
});

test("failureLeavesOriginals", async () => {
  const p = setup();
  const main = p.add("Full Text PDF", await pdf(1));
  const si = p.add("SM.pdf", new Uint8Array([1, 2, 3]));
  const r = await mergeItemWith(p, p.record, { originals: "trash" });
  assert.equal(r.status, "failed");
  assert.equal(p.atts.length, 2);
  assert.equal(main.deleted || si.deleted, false);
  assert.equal(p.record.isMerged(1, "P1"), false);
});

test("erasesImportOnPageCountMismatch", async () => {
  const p = setup();
  p.add("Full Text PDF", await pdf(1));
  p.add("SM.pdf", await pdf(1));
  p.readImported = async () => pdf(1);
  const r = await mergeItemWith(p, p.record, { originals: "trash" });
  assert.equal(r.status, "failed");
  assert.equal(
    p.atts.some((a) => a.title === MERGED_TITLE),
    false,
  );
  assert.equal(p.atts.filter((a) => a.deleted).length, 0);
});
