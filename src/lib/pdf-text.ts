import { readPdf, type PageBoxes, type PdfReading } from "@/lib/resume-pdf-layout";

/**
 * Pull the text out of PDF bytes on the server, the way a tracking system does.
 *
 * The import dialog does the same thing in the browser with the same library;
 * this is its server twin for the ATS read-back, which reads the PDF the app
 * itself just rendered. Positions go through resume-pdf-layout's readPdf, so a
 * two-column page is named as one here exactly as it is on import.
 *
 * The legacy build is the one pdfjs ships for Node: it runs without a DOM and,
 * with no worker configured, parses on the calling thread. A resume is a page
 * or two, so that costs milliseconds.
 */
export async function readPdfText(
  bytes: Uint8Array,
  options?: { maxPages?: number },
): Promise<PdfReading> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // With no worker, pdfjs loads its "fake worker" from a path beside its own
  // file, and the bundler has moved its file. Handing it the worker module
  // through the global it checks first keeps that lookup out of the bundle's
  // way, and keeps next.config.ts out of this.
  const scope = globalThis as { pdfjsWorker?: unknown };
  scope.pdfjsWorker ??= await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    // Errors only. A PDF that names a standard font without embedding it reads
    // fine and would otherwise log a warning per page to the server's output.
    verbosity: 0,
  }).promise;
  try {
    // A stranger's file (the free checker) is refused before any page is read.
    if (options?.maxPages && doc.numPages > options.maxPages) {
      throw new Error(`That PDF has ${doc.numPages} pages. A resume checker reads up to ${options.maxPages}.`);
    }
    const pages: PageBoxes[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const page = await doc.getPage(number);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      pages.push({
        width: viewport.width,
        height: viewport.height,
        boxes: content.items.flatMap((item) =>
          "str" in item
            ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width }]
            : [],
        ),
      });
    }
    return readPdf(pages);
  } finally {
    await doc.destroy();
  }
}
