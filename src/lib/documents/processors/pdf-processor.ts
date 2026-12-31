import { DOCUMENT_LIMITS } from "../document-validator";

export interface ProcessedPdfPage {
  pageNumber: number;
  extractedText: string;
  needsImageOcr: boolean;
  jpegBlob?: Blob;
}

export interface ClientPdfProcessResult {
  pageCount: number;
  pages: ProcessedPdfPage[];
  combinedText: string;
}

const MIN_SELECTABLE_CHARS_PER_PAGE = 40;

/**
 * Browser-side PDF.js processor:
 * 1. Loads PDF and validates page count <= 10.
 * 2. Extracts selectable text page-by-page.
 * 3. Renders ONLY scanned pages (little/no selectable text) to compressed JPEG images
 *    so vision AI is never invoked unnecessarily on text-based PDFs.
 */
export async function processPdfInBrowser(file: File): Promise<ClientPdfProcessResult> {
  const pdfjs = await import("pdfjs-dist");
  // Configure worker via CDN-free Vite URL import if available, or disable external worker cleanly
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  if (pdf.numPages < 1 || pdf.numPages > DOCUMENT_LIMITS.maxPdfPages) {
    throw new Error(
      `PDF has ${pdf.numPages} pages, exceeding the Phase 3 limit of ${DOCUMENT_LIMITS.maxPdfPages} pages.`
    );
  }

  const pages: ProcessedPdfPage[] = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const text = textContent.items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    const needsImageOcr = text.length < MIN_SELECTABLE_CHARS_PER_PAGE;
    let jpegBlob: Blob | undefined;

    if (needsImageOcr && typeof document !== "undefined") {
      // Render scanned page to a bounded-resolution compressed JPEG (max width 1280px)
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.min(1.5, 1280 / Math.max(1, baseViewport.width));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext("2d");

      if (ctx) {
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        jpegBlob = await new Promise<Blob | undefined>((resolve) =>
          canvas.toBlob((blob) => resolve(blob ?? undefined), "image/jpeg", 0.72)
        );
      }
    }

    pages.push({
      pageNumber: pageNum,
      extractedText: text,
      needsImageOcr,
      jpegBlob,
    });
  }

  return {
    pageCount: pdf.numPages,
    pages,
    combinedText: pages.map((p) => p.extractedText).filter(Boolean).join("\n\n"),
  };
}
