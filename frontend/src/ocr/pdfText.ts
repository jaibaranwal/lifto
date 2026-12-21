import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfInspectionResult {
  text: string;
  pageCount: number;
  hasEmbeddedText: boolean;
  thumbnailBlob?: Blob;
}

/**
 * Reads embedded selectable text from pages 1..5 of a PDF without performing
 * mobile raster OCR. Also optionally renders page 1 as a small thumbnail.
 */
export async function extractPdfEmbeddedText(
  blob: Blob,
  maxPages = 5
): Promise<PdfInspectionResult> {
  const buffer = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const limit = Math.min(pageCount, maxPages);
  const chunks: string[] = [];

  for (let i = 1; i <= limit; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    let lastY: number | null = null;
    let lineBuf = '';
    const pageLines: string[] = [];
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(Number(item.transform[5])) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4 && lineBuf.trim()) {
        pageLines.push(lineBuf.trim());
        lineBuf = '';
      }
      lineBuf += (lineBuf ? ' ' : '') + item.str;
      if (y !== null) lastY = y;
    }
    if (lineBuf.trim()) pageLines.push(lineBuf.trim());
    const pageText = pageLines.join('\n').trim();
    if (pageText) {
      chunks.push(pageText);
    }
  }

  let thumbnailBlob: Blob | undefined;
  try {
    if (typeof document !== 'undefined' && pageCount >= 1) {
      const firstPage = await pdf.getPage(1);
      const viewport = firstPage.getViewport({ scale: 0.6 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await firstPage.render({ canvasContext: ctx, viewport }).promise;
        thumbnailBlob = await new Promise<Blob | undefined>((resolve) => {
          canvas.toBlob((out) => resolve(out ?? undefined), 'image/jpeg', 0.8);
        });
      }
    }
  } catch {
    // Thumbnail rendering is strictly optional
  }

  const text = chunks.join('\n').trim();
  return {
    text,
    pageCount,
    hasEmbeddedText: text.length >= 20,
    thumbnailBlob,
  };
}
