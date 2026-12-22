import os from 'node:os';
import { parseInvoiceText, toMinorUnits, type AllowedDocumentMimeType, type InvoiceDraft } from '@lifto/shared';
import { env, getIntegrationCapabilities } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface OcrExtractInput {
  buffer: Buffer;
  mimeType: AllowedDocumentMimeType;
  defaultCurrency?: string;
}

export interface ServerOcrProvider {
  readonly providerId: string;
  extractInvoice(input: OcrExtractInput): Promise<InvoiceDraft>;
}

export class AzureDocumentIntelligenceProvider implements ServerOcrProvider {
  readonly providerId = 'azure-prebuilt-invoice';

  constructor(
    private endpoint: string,
    private apiKey: string
  ) {}

  async extractInvoice(input: OcrExtractInput): Promise<InvoiceDraft> {
    const base = this.endpoint.replace(/\/+$/, '');
    const submitUrl = `${base}/documentintelligence/documentModels/prebuilt-invoice:analyze?api-version=2024-11-30`;

    const submitRes = await fetch(submitUrl, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': this.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        base64Source: input.buffer.toString('base64'),
      }),
    });

    if (!submitRes.ok) {
      throw new Error(`Azure Document Intelligence error (${submitRes.status})`);
    }

    const opLocation = submitRes.headers.get('operation-location');
    if (!opLocation) {
      throw new Error('Azure Document Intelligence missing operation-location header');
    }

    // Poll up to 25s
    for (let i = 0; i < 25; i += 1) {
      await new Promise((r) => setTimeout(r, 1000));
      const pollRes = await fetch(opLocation, {
        headers: { 'Ocp-Apim-Subscription-Key': this.apiKey },
      });
      if (!pollRes.ok) {
        throw new Error(`Azure poll error (${pollRes.status})`);
      }
      const json = (await pollRes.json()) as {
        status?: string;
        analyzeResult?: {
          content?: string;
          documents?: Array<{
            fields?: Record<
              string,
              {
                content?: string;
                confidence?: number;
                valueString?: string;
                valueDate?: string;
                valueCurrency?: { amount?: number; currencyCode?: string };
                valueArray?: Array<{
                  valueObject?: Record<
                    string,
                    {
                      valueString?: string;
                      valueNumber?: number;
                      valueCurrency?: { amount?: number; currencyCode?: string };
                    }
                  >;
                }>;
              }
            >;
          }>;
        };
      };

      if (json.status === 'succeeded') {
        const rawText = json.analyzeResult?.content ?? '';
        const baseDraft = parseInvoiceText(
          rawText,
          this.providerId,
          0.85,
          input.defaultCurrency ?? 'INR'
        );
        const docFields = json.analyzeResult?.documents?.[0]?.fields ?? {};

        if (docFields.VendorName?.valueString) {
          baseDraft.fields.sellerName = {
            value: docFields.VendorName.valueString,
            confidence: docFields.VendorName.confidence ?? 0.85,
            source: 'azure-vendor-name',
          };
        }
        if (docFields.InvoiceId?.valueString) {
          baseDraft.fields.invoiceNumber = {
            value: docFields.InvoiceId.valueString,
            confidence: docFields.InvoiceId.confidence ?? 0.85,
            source: 'azure-invoice-id',
          };
        }
        if (docFields.InvoiceDate?.valueDate) {
          baseDraft.fields.purchaseDate = {
            value: docFields.InvoiceDate.valueDate,
            confidence: docFields.InvoiceDate.confidence ?? 0.85,
            source: 'azure-invoice-date',
          };
        }
        if (docFields.InvoiceTotal?.valueCurrency?.amount !== undefined) {
          const code =
            docFields.InvoiceTotal.valueCurrency.currencyCode ?? input.defaultCurrency ?? 'INR';
          baseDraft.fields.purchasePriceMinor = {
            value: toMinorUnits(docFields.InvoiceTotal.valueCurrency.amount, code) ?? null,
            confidence: docFields.InvoiceTotal.confidence ?? 0.88,
            source: 'azure-invoice-total',
            currency: code,
          };
        }

        const azureLines = docFields.Items?.valueArray ?? [];
        if (azureLines.length > 0) {
          baseDraft.lineItems = azureLines
            .map((item) => {
              const obj = item.valueObject ?? {};
              const desc = obj.Description?.valueString ?? '';
              const qty = obj.Quantity?.valueNumber ?? 1;
              const code =
                obj.Amount?.valueCurrency?.currencyCode ??
                baseDraft.fields.purchasePriceMinor.currency;
              const amt =
                obj.Amount?.valueCurrency?.amount !== undefined
                  ? toMinorUnits(obj.Amount.valueCurrency.amount, code) ?? null
                  : null;
              return { description: desc, qty, amountMinor: amt, currency: code };
            })
            .filter((x) => Boolean(x.description));
          if (baseDraft.lineItems[0]?.description) {
            baseDraft.fields.name = {
              value: baseDraft.lineItems[0].description,
              confidence: 0.82,
              source: 'azure-line-item-1',
            };
          }
        }

        return baseDraft;
      }

      if (json.status === 'failed') {
        throw new Error('Azure Document Intelligence analysis failed');
      }
    }

    throw new Error('Azure Document Intelligence timed out');
  }
}

export class LocalBackendOcrProvider implements ServerOcrProvider {
  readonly providerId = 'backend-local-ocr';

  async extractInvoice(input: OcrExtractInput): Promise<InvoiceDraft> {
    const currency = input.defaultCurrency ?? 'INR';

    if (input.mimeType === 'application/pdf') {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const loadingTask = pdfjs.getDocument({
          data: new Uint8Array(input.buffer),
          useSystemFonts: true,
        });
        const pdfDoc = await loadingTask.promise;
        const maxPages = Math.min(pdfDoc.numPages, 5);
        const chunks: string[] = [];
        for (let p = 1; p <= maxPages; p += 1) {
          const page = await pdfDoc.getPage(p);
          const tc = await page.getTextContent();
          let lastY: number | null = null;
          let lineBuf = '';
          const pageLines: string[] = [];
          for (const item of tc.items) {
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
          if (pageText) chunks.push(pageText);
        }
        const combined = chunks.join('\n').trim();
        if (!combined) {
          return {
            ...parseInvoiceText('', 'pdfjs-text', 0, currency),
            status: 'no-embedded-text',
            warning:
              'This PDF has no selectable embedded text. Enter details manually or upload a photo.',
          };
        }
        return parseInvoiceText(combined, 'pdfjs-text', 0.88, currency);
      } catch (err) {
        logger.warn({ err }, 'PDF text extraction failed');
        return {
          ...parseInvoiceText('', 'pdfjs-text', 0, currency),
          status: 'failed',
          warning: 'Could not extract PDF text. Enter details manually — your original file is preserved.',
        };
      }
    }

    if (input.mimeType === 'image/heic' || input.mimeType === 'image/heif') {
      return {
        ...parseInvoiceText('', 'heic-passthrough', 0, currency),
        status: 'failed',
        warning:
          'HEIC/HEIF files require client-side preview conversion or cloud Azure OCR. Original file preserved.',
      };
    }

    // Image OCR via tesseract.js Node worker
    let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>> | null = null;
    try {
      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('eng', 1, { cachePath: os.tmpdir() });
      const { data } = await worker.recognize(input.buffer);
      const meanConf = Math.max(0, Math.min(1, (data.confidence ?? 50) / 100));
      return parseInvoiceText(data.text ?? '', 'tesseract-node', meanConf, currency);
    } catch (err) {
      logger.warn({ err }, 'Tesseract backend OCR failed');
      return {
        ...parseInvoiceText('', 'tesseract-node', 0, currency),
        status: 'failed',
        warning: 'OCR could not read text cleanly. Enter details manually.',
      };
    } finally {
      if (worker) {
        await worker.terminate().catch(() => undefined);
      }
    }
  }
}

export function createOcrProvider(): ServerOcrProvider {
  const caps = getIntegrationCapabilities(env);
  if (caps.azureOcrConfigured) {
    return new AzureDocumentIntelligenceProvider(
      env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
      env.AZURE_DOCUMENT_INTELLIGENCE_KEY
    );
  }
  return new LocalBackendOcrProvider();
}
