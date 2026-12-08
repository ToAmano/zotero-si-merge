import { test } from "node:test";
import assert from "node:assert/strict";
import {
  remapAnnotation,
  type AnnotationData,
} from "../src/modules/annotationRemap";

const base: AnnotationData = {
  type: "highlight",
  text: "hello",
  comment: "",
  color: "#ffd400",
  pageLabel: "3",
  sortIndex: "00002|000123|00456",
  position: JSON.stringify({ pageIndex: 2, rects: [[1, 2, 3, 4]] }),
  tags: [],
};

test("offsetZeroIsIdentity", () => {
  const out = remapAnnotation(base, 0);
  assert.deepEqual(out, base);
  assert.notEqual(out, base);
});

test("shiftsPageIndexAndSortIndex", () => {
  const out = remapAnnotation(base, 10);
  const pos = JSON.parse(out.position);
  assert.equal(pos.pageIndex, 12);
  assert.deepEqual(pos.rects, [[1, 2, 3, 4]]);
  assert.equal(out.sortIndex, "00012|000123|00456");
});

test("keepsOtherFields", () => {
  const a: AnnotationData = {
    ...base,
    type: "ink",
    comment: "c",
    color: "#ff0000",
    tags: [{ name: "x" }],
    pageLabel: "S3",
  };
  const out = remapAnnotation(a, 5);
  assert.equal(out.type, "ink");
  assert.equal(out.comment, "c");
  assert.equal(out.color, "#ff0000");
  assert.deepEqual(out.tags, [{ name: "x" }]);
  assert.equal(out.pageLabel, "S3");
});

test("keepsPositionExtraFields", () => {
  const a: AnnotationData = {
    ...base,
    position: JSON.stringify({
      pageIndex: 0,
      paths: [[1, 2, 3, 4]],
      width: 2,
      rotation: 90,
    }),
    sortIndex: "00000|000000|00010",
  };
  const pos = JSON.parse(remapAnnotation(a, 3).position);
  assert.deepEqual(pos, {
    pageIndex: 3,
    paths: [[1, 2, 3, 4]],
    width: 2,
    rotation: 90,
  });
});
