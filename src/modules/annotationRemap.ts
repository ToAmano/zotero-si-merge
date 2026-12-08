/** Subset of Zotero's annotation JSON that is carried to the merged PDF. */
export interface AnnotationData {
  type: string;
  text?: string;
  comment?: string;
  color?: string;
  pageLabel?: string;
  /** PDF sortIndex: "PPPPP|OOOOOO|TTTTT" (page index, char offset, top) */
  sortIndex: string;
  /** JSON string with at least { pageIndex } */
  position: string;
  tags?: { name: string; type?: number }[];
  /** Imported from the PDF file itself; travels with the page, not copied. */
  isExternal?: boolean;
}

export function remapAnnotation(
  a: AnnotationData,
  pageOffset: number,
): AnnotationData {
  const position = JSON.parse(a.position);
  position.pageIndex += pageOffset;

  const [page, ...rest] = a.sortIndex.split("|");
  const sortIndex = [
    String(Number(page) + pageOffset).padStart(5, "0"),
    ...rest,
  ].join("|");

  return {
    ...a,
    tags: a.tags?.map((t) => ({ ...t })),
    sortIndex,
    position: JSON.stringify(position),
  };
}
