import { EncryptedPDFError, PDFDocument } from "pdf-lib";

// pdf-lib can be loaded twice (CJS + ESM builds), so instanceof is unreliable.
function isEncryptedError(e: unknown): boolean {
  return (
    e instanceof EncryptedPDFError ||
    (e as Error)?.constructor?.name === "EncryptedPDFError" ||
    /is encrypted/.test(String((e as Error)?.message))
  );
}

export type MergeErrorCode = "unreadable" | "encrypted" | "empty";

export class MergeError extends Error {
  constructor(
    public code: MergeErrorCode,
    msg: string,
  ) {
    super(msg);
    this.name = "MergeError";
  }
}

export interface MergeOutput {
  bytes: Uint8Array;
  /** pageCounts[i] = number of pages taken from inputs[i] */
  pageCounts: number[];
}

async function load(bytes: Uint8Array, index: number): Promise<PDFDocument> {
  try {
    // Copy into this realm: IOUtils.read() may return a Uint8Array from another
    // global, which fails pdf-lib's `instanceof Uint8Array` check.
    return await PDFDocument.load(new Uint8Array(bytes), {
      ignoreEncryption: false,
    });
  } catch (e) {
    if (isEncryptedError(e)) {
      throw new MergeError("encrypted", `Input ${index} is encrypted`);
    }
    throw new MergeError(
      "unreadable",
      `Input ${index} is not a readable PDF: ${e}`,
    );
  }
}

export async function mergePdfs(inputs: Uint8Array[]): Promise<MergeOutput> {
  if (!inputs.length) throw new MergeError("empty", "No PDFs to merge");
  const out = await PDFDocument.create();
  const pageCounts: number[] = [];
  for (const [i, bytes] of inputs.entries()) {
    const src = await load(bytes, i);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
    pageCounts.push(pages.length);
  }
  return { bytes: await out.save(), pageCounts };
}
