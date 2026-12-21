import type { Worker } from 'tesseract.js';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  MAX_DOCUMENT_BYTES,
  type AllowedDocumentMimeType,
  type InvoiceDraft,
} from '@lifto/shared';
import { sha256Blob } from '../lib/sha256';
import { decodeHeicToJpeg, isHeicFile, resizeImageBlob } from './heicDecode';
import { extractPdfEmbeddedText } from './pdfText';
import { parseInvoiceText } from './parser/invoiceParser';

export interface ExtractionPreparationResult {
  originalFilename: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256: string;
  originalBlob: Blob;
  previewBlob?: Blob;
  thumbnailBlob?: Blob;
  draft: InvoiceDraft;
}

export type ExtractionStageCallback = (stage: string, progress?: number) => void;

export function inferMimeType(file: File): AllowedDocumentMimeType | null {
  const type = file.type.toLowerCase();
  if ((ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(type)) {
    return type as AllowedDocumentMimeType;
  }
  const name = file.name.toLowerCase();
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.heic')) return 'image/heic';
  if (name.endsWith('.heif')) return 'image/heif';
  if (name.endsWith('.pdf')) return 'application/pdf';
  return null;
}

export async function processAndExtractInvoice(
  file: File,
  options: {
    defaultCurrency?: string;
    skipOcr?: boolean;
    signal?: AbortSignal;
    onStage?: ExtractionStageCallback;
  } = {}
): Promise<ExtractionPreparationResult> {
  const mimeType = inferMimeType(file);
  if (!mimeType) {
    throw new Error(
      'Unsupported file format. Choose a JPG, PNG, WebP, HEIC/HEIF photo, or PDF document.'
    );
  }
  if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) {
    throw new Error('File must be between 1 byte and 10 MB.');
  }

  options.onStage?.('Computing SHA-256 of original bytes', 10);
  // ALWAYS hash the untouched original bytes first!
  const sha256 = await sha256Blob(file);
  const originalBlob: Blob = file;
  let previewBlob: Blob | undefined;
  let thumbnailBlob: Blob | undefined;

  if (options.signal?.aborted) {
    return {
      originalFilename: file.name,
      mimeType,
      sizeBytes: file.size,
      sha256,
      originalBlob,
      draft: {
        ...parseInvoiceText('', 'manual', 0, options.defaultCurrency),
        status: 'needs-review',
      },
    };
  }

  // Branch 1: PDF -> embedded text layer only (never raster OCR in Stage A)
  if (mimeType === 'application/pdf') {
    options.onStage?.('Reading PDF embedded text', 45);
    try {
      const pdfResult = await extractPdfEmbeddedText(originalBlob, 5);
      thumbnailBlob = pdfResult.thumbnailBlob;

      if (!pdfResult.hasEmbeddedText || options.skipOcr) {
        return {
          originalFilename: file.name,
          mimeType,
          sizeBytes: file.size,
          sha256,
          originalBlob,
          thumbnailBlob,
          draft: {
            ...parseInvoiceText('', 'pdfjs-text', 0, options.defaultCurrency),
            status: 'no-embedded-text',
            warning:
              'This PDF appears to be a scanned image without selectable text. Enter details manually or upload a photo of the invoice — your original PDF is still preserved and hashed.',
          },
        };
      }

      options.onStage?.('Parsing invoice fields', 85);
      const draft = parseInvoiceText(
        pdfResult.text,
        'pdfjs-text',
        0.9,
        options.defaultCurrency
      );
      return {
        originalFilename: file.name,
        mimeType,
        sizeBytes: file.size,
        sha256,
        originalBlob,
        thumbnailBlob,
        draft,
      };
    } catch {
      return {
        originalFilename: file.name,
        mimeType,
        sizeBytes: file.size,
        sha256,
        originalBlob,
        draft: {
          ...parseInvoiceText('', 'pdfjs-text', 0, options.defaultCurrency),
          status: 'failed',
          warning: 'Could not read PDF text. Enter details manually — original PDF is preserved.',
        },
      };
    }
  }

  // Branch 2: Image / HEIC
  let workingImage: Blob = originalBlob;
  if (isHeicFile(file, file.name)) {
    options.onStage?.('Decoding HEIC preview', 25);
    try {
      previewBlob = await decodeHeicToJpeg(originalBlob, 0.88);
      workingImage = previewBlob;
    } catch {
      return {
        originalFilename: file.name,
        mimeType,
        sizeBytes: file.size,
        sha256,
        originalBlob,
        draft: {
          ...parseInvoiceText('', 'manual', 0, options.defaultCurrency),
          status: 'failed',
          warning:
            'HEIC preview conversion failed in this browser, but the untouched HEIC file and SHA-256 are preserved. Please enter details manually.',
        },
      };
    }
  }

  // Create thumbnail derivative
  try {
    thumbnailBlob = await resizeImageBlob(workingImage, 480, 0.78, false);
  } catch {
    // Non-fatal
  }

  if (options.skipOcr || options.signal?.aborted) {
    return {
      originalFilename: file.name,
      mimeType,
      sizeBytes: file.size,
      sha256,
      originalBlob,
      previewBlob,
      thumbnailBlob,
      draft: {
        ...parseInvoiceText('', 'manual', 0, options.defaultCurrency),
        status: 'needs-review',
      },
    };
  }

  let worker: Worker | null = null;
  try {
    options.onStage?.('Preparing image for OCR', 40);
    const ocrBlob = await resizeImageBlob(workingImage, 1800, 0.85, true);

    if (options.signal?.aborted) {
      throw new DOMException('Cancelled', 'AbortError');
    }

    options.onStage?.('Running browser OCR (Tesseract.js)', 60);
    const { createWorker } = await import('tesseract.js');
    worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          options.onStage?.('Reading invoice text', 60 + Math.round(m.progress * 30));
        }
      },
    });

    const recognizePromise = worker.recognize(ocrBlob);
    const timeoutPromise = new Promise<never>((_, reject) => {
      const id = setTimeout(() => reject(new Error('OCR timeout')), 35_000);
      options.signal?.addEventListener('abort', () => {
        clearTimeout(id);
        reject(new DOMException('Cancelled', 'AbortError'));
      });
    });

    const { data } = await Promise.race([recognizePromise, timeoutPromise]);
    options.onStage?.('Parsing invoice fields', 95);

    const meanConf = Math.max(0, Math.min(1, (data.confidence ?? 50) / 100));
    const draft = parseInvoiceText(
      data.text ?? '',
      'tesseract-js',
      meanConf,
      options.defaultCurrency
    );
    if (meanConf < 0.45 && draft.status === 'needs-review') {
      draft.warning = 'This photo is hard to read. Review highlighted fields carefully.';
    }

    return {
      originalFilename: file.name,
      mimeType,
      sizeBytes: file.size,
      sha256,
      originalBlob,
      previewBlob,
      thumbnailBlob,
      draft,
    };
  } catch (err) {
    const cancelled = err instanceof DOMException && err.name === 'AbortError';
    return {
      originalFilename: file.name,
      mimeType,
      sizeBytes: file.size,
      sha256,
      originalBlob,
      previewBlob,
      thumbnailBlob,
      draft: {
        ...parseInvoiceText('', 'tesseract-js', 0, options.defaultCurrency),
        status: 'failed',
        warning: cancelled
          ? 'OCR cancelled. Enter details manually — original file and hash are preserved.'
          : 'OCR could not extract text cleanly. Enter details manually — original file is preserved.',
      },
    };
  } finally {
    if (worker) {
      await worker.terminate().catch(() => undefined);
    }
  }
}
