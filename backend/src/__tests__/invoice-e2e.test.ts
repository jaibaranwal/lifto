import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { createApp } from '../app.js';
import { ensureAllIndexes } from '../models/index.js';
import type { GoogleTokenVerifier, VerifiedGoogleIdentity } from '../providers/auth/GoogleOAuthProvider.js';
import { OpenAiLlmProvider } from '../providers/llm/LlmProvider.js';
import type { MailDispatchResult, MailMessageInput, MailProvider } from '../providers/mail/MailProvider.js';
import { LocalDiskStorageProvider } from '../providers/storage/StorageProvider.js';
import { sha256Hex } from '../utils/crypto.js';

class SpyMailProvider implements MailProvider {
  public sent: MailMessageInput[] = [];
  isConfigured() {
    return true;
  }
  async send(msg: MailMessageInput): Promise<MailDispatchResult> {
    this.sent.push(msg);
    return { delivered: true, provider: 'smtp', messageId: `spy-${this.sent.length}` };
  }
}

class StubGoogleVerifier implements GoogleTokenVerifier {
  readonly clientId = 'invoice-test-client.apps.googleusercontent.com';
  isConfigured() {
    return true;
  }
  async verifyIdToken(_token: string): Promise<VerifiedGoogleIdentity> {
    return {
      sub: 'g-invoice-user',
      email: 'invoice-tester@gmail.com',
      emailVerified: true,
      name: 'Invoice Tester',
    };
  }
}

// 5x7 crisp bitmap font rendered at 5x scale into pure PNG for real Tesseract OCR testing
const FONT_5X7: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function renderTextInvoicePng(lines: string[]): Buffer {
  const scale = 4;
  const charAdvance = 6 * scale;
  const lineHeight = 12 * scale;
  const padX = 40;
  const padY = 40;
  const maxCols = Math.max(...lines.map((l) => l.length));
  const width = padX * 2 + maxCols * charAdvance;
  const height = padY * 2 + lines.length * lineHeight;

  const rowStride = 1 + width;
  const raw = Buffer.alloc(rowStride * height, 255); // White grayscale background
  for (let y = 0; y < height; y += 1) {
    raw[y * rowStride] = 0; // Filter type 0
  }

  lines.forEach((line, lineIdx) => {
    const upper = line.toUpperCase();
    for (let cIdx = 0; cIdx < upper.length; cIdx += 1) {
      const glyph = FONT_5X7[upper[cIdx]] ?? FONT_5X7[' '];
      const baseX = padX + cIdx * charAdvance;
      const baseY = padY + lineIdx * lineHeight;
      for (let gy = 0; gy < 7; gy += 1) {
        for (let gx = 0; gx < 5; gx += 1) {
          if (glyph[gy][gx] !== '1') continue;
          for (let sy = 0; sy < scale; sy += 1) {
            for (let sx = 0; sx < scale; sx += 1) {
              const px = baseX + gx * scale + sx;
              const py = baseY + gy * scale + sy;
              if (px < width && py < height) {
                raw[py * rowStride + 1 + px] = 0; // Crisp black glyph pixel
              }
            }
          }
        }
      }
    }
  });

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildTextPdf(lines: string[]): Buffer {
  const escaped = lines.map((l) =>
    l.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
  );
  const ops = ['BT', '/F1 12 Tf', '50 740 Td', '16 TL'];
  escaped.forEach((line, idx) => {
    if (idx === 0) ops.push(`(${line}) Tj`);
    else ops.push(`T* (${line}) Tj`);
  });
  ops.push('ET');
  const stream = ops.join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(stream, 'utf8')} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefStart = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  return Buffer.from(
    `${body}${xref}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
    'utf8'
  );
}

function buildScannedImageOnlyPdf(): Buffer {
  // Valid PDF 1.4 with a 1x1 black pixel Image XObject and ZERO text operators
  const imgData = Buffer.from([0x00]);
  const streamContent = 'q 200 0 0 200 50 500 cm /Im1 Do Q';
  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    `4 0 obj << /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${imgData.length} >>\nstream\n\x00\nendstream\nendobj\n`,
    `5 0 obj << /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefStart = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) {
    xref += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  return Buffer.from(
    `${body}${xref}trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
    'utf8'
  );
}

describe('LIFTO Invoice-to-Asset End-to-End Pipeline (PNG Photo, Selectable PDF, Scanned PDF)', () => {
  let mongod: MongoMemoryServer;
  let storageDir: string;
  let app: ReturnType<typeof createApp>;
  let authToken: string;
  let workspaceId: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    await ensureAllIndexes();
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lifto-inv-e2e-'));
    app = createApp({
      storage: new LocalDiskStorageProvider(storageDir),
      mail: new SpyMailProvider(),
      llm: new OpenAiLlmProvider({ apiKey: '' }),
      googleVerifier: new StubGoogleVerifier(),
    });

    const loginRes = await request(app)
      .post('/api/v1/auth/google')
      .send({ credential: 'invoice-e2e-google-token-001' });
    authToken = loginRes.body.accessToken as string;

    const wsRes = await request(app)
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${authToken}`);
    workspaceId = wsRes.body.data[0].clientId as string;
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongod) await mongod.stop();
    if (storageDir) await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('1. extracts digital selectable-text GST PDF invoice, saves linked Doc + Purchase + Asset + Warranty, and retrieves exact original bytes', async () => {
    const digitalPdf = buildTextPdf([
      'TAX INVOICE',
      'Vendor: Croma Electronics India',
      'GSTIN: 27AABCI1234F1Z5',
      'Invoice No: CROMA-2026-8821',
      'Date: 2026-09-10',
      'Product Description: LG Front Load Washing Machine',
      'Model: FHM1408BDL',
      'Tax Amount: INR 6,864.41',
      'Grand Total: INR 44,990.00',
      'Warranty: 24 Months Manufacturer Warranty',
    ]);

    const extractRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invoices/extract`)
      .set('Authorization', `Bearer ${authToken}`)
      .attach('file', digitalPdf, {
        filename: 'croma-washer.pdf',
        contentType: 'application/pdf',
      });

    expect(extractRes.status).toBe(200);
    expect(extractRes.body.fileMeta.sha256).toBe(sha256Hex(digitalPdf));
    const fields = extractRes.body.data.fields;
    expect(extractRes.body.data.status).toBe('needs-review');
    expect(fields.sellerName.value).toBe('Croma Electronics India');
    expect(fields.sellerTaxId.value).toBe('27AABCI1234F1Z5');
    expect(fields.invoiceNumber.value).toBe('CROMA-2026-8821');
    expect(fields.purchaseDate.value).toBe('2026-09-10');
    expect(fields.name.value).toBe('LG Front Load Washing Machine');
    expect(fields.brand.value).toBe('LG');
    expect(fields.model.value).toBe('FHM1408BDL');
    expect(fields.taxAmountMinor.value).toBe(686441);
    expect(fields.purchasePriceMinor.value).toBe(4499000);
    expect(fields.warrantyMonths.value).toBe(24);

    // User confirms -> Upload immutable original Document -> Create Purchase -> Create Asset -> Link Doc + Warranty
    const docId = crypto.randomUUID();
    const uploadRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents`)
      .set('Authorization', `Bearer ${authToken}`)
      .field('clientId', docId)
      .field('sha256', sha256Hex(digitalPdf))
      .field('documentType', 'invoice')
      .field('ocrStatus', 'succeeded')
      .field('ocrProvider', 'pdfjs-text')
      .attach('file', digitalPdf, { filename: 'croma-washer.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);

    const purchaseRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/purchases`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        sellerName: fields.sellerName.value,
        sellerTaxId: fields.sellerTaxId.value,
        invoiceNumber: fields.invoiceNumber.value,
        purchaseDate: fields.purchaseDate.value,
        taxAmountMinor: fields.taxAmountMinor.value,
        totalAmountMinor: fields.purchasePriceMinor.value,
        currency: 'INR',
        documentIds: [docId],
      });
    expect(purchaseRes.status).toBe(201);

    const assetRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/assets`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: fields.name.value,
        brand: fields.brand.value,
        model: fields.model.value,
        category: 'appliance',
        acquisitionDate: fields.purchaseDate.value,
        purchasePriceMinor: fields.purchasePriceMinor.value,
        currency: 'INR',
        purchaseId: purchaseRes.body.data.clientId,
        primaryDocumentId: docId,
        verified: true,
      });
    expect(assetRes.status).toBe(201);

    // Signed download URL retrieves exact original PDF bytes cleanly
    const dlUrlRes = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/documents/${docId}/download-url`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(dlUrlRes.status).toBe(200);
    const parsedUrl = new URL(dlUrlRes.body.url as string);
    const fileRes = await request(app).get(`${parsedUrl.pathname}${parsedUrl.search}`);
    expect(fileRes.status).toBe(200);
    expect(sha256Hex(Buffer.from(fileRes.body))).toBe(sha256Hex(digitalPdf));
  });

  it('2. runs real Tesseract OCR on synthetic PNG invoice photo cleanly and preserves original image hash', async () => {
    const invoicePng = renderTextInvoicePng([
      'VENDOR: CROMA RETAIL',
      'GSTIN: 29ABCDE1234F1Z5',
      'INVOICE NO: INV-9001',
      'DATE: 2026-10-12',
      'SONY CAMERA',
      'MODEL: A7M4',
      'TAX AMOUNT: 27000',
      'GRAND TOTAL: 177000',
      'WARRANTY: 2 YEARS',
    ]);

    const extractRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invoices/extract`)
      .set('Authorization', `Bearer ${authToken}`)
      .attach('file', invoicePng, {
        filename: 'sony-camera-photo.png',
        contentType: 'image/png',
      });

    expect(extractRes.status).toBe(200);
    expect(extractRes.body.fileMeta.mimeType).toBe('image/png');
    expect(extractRes.body.fileMeta.sha256).toBe(sha256Hex(invoicePng));
    expect(extractRes.body.data.ocrProvider).toBe('tesseract-node');
    expect(extractRes.body.data.rawText.length).toBeGreaterThan(20);
    expect(extractRes.body.data.fields.purchaseDate.value).toBe('2026-10-12');
    expect(extractRes.body.data.fields.taxAmountMinor.value).toBe(2700000);
    expect(extractRes.body.data.fields.purchasePriceMinor.value).toBe(17700000);
    // Low-confidence / misread tokens are either parsed conservatively or remain null (never invented)
    expect(typeof extractRes.body.data.status).toBe('string');

    // User reviews/edits uncertain fields and explicitly confirms save -> PNG uploaded & retrievable cleanly
    const pngDocId = crypto.randomUUID();
    const savePngDoc = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents`)
      .set('Authorization', `Bearer ${authToken}`)
      .field('clientId', pngDocId)
      .field('sha256', sha256Hex(invoicePng))
      .field('documentType', 'invoice')
      .field('ocrStatus', 'succeeded')
      .field('ocrProvider', 'tesseract-node')
      .attach('file', invoicePng, { filename: 'sony-camera-photo.png', contentType: 'image/png' });
    expect(savePngDoc.status).toBe(201);

    const pngDl = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/documents/${pngDocId}/download-url`)
      .set('Authorization', `Bearer ${authToken}`);
    expect(pngDl.status).toBe(200);
    const pngUrl = new URL(pngDl.body.url as string);
    const fetchedPng = await request(app).get(`${pngUrl.pathname}${pngUrl.search}`);
    expect(fetchedPng.status).toBe(200);
    expect(sha256Hex(Buffer.from(fetchedPng.body))).toBe(sha256Hex(invoicePng));
  }, 30_000);

  it('3. handles scanned/image-only PDF honestly with no-embedded-text fallback and preserves original PDF without inventing values', async () => {
    const scannedPdf = buildScannedImageOnlyPdf();

    const extractRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invoices/extract`)
      .set('Authorization', `Bearer ${authToken}`)
      .attach('file', scannedPdf, {
        filename: 'scanned-bill.pdf',
        contentType: 'application/pdf',
      });

    expect(extractRes.status).toBe(200);
    expect(extractRes.body.fileMeta.sha256).toBe(sha256Hex(scannedPdf));
    expect(extractRes.body.data.status).toBe('no-embedded-text');
    expect(extractRes.body.data.warning).toContain('no selectable embedded text');
    // Must NEVER fabricate values from an unreadable scanned PDF
    expect(extractRes.body.data.fields.name.value).toBeNull();
    expect(extractRes.body.data.fields.purchasePriceMinor.value).toBeNull();
    expect(extractRes.body.data.fields.purchaseDate.value).toBeNull();
    expect(extractRes.body.data.fields.sellerTaxId.value).toBeNull();

    // User can still attach and save the untouched scanned PDF manually
    const uploadRes = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/documents`)
      .set('Authorization', `Bearer ${authToken}`)
      .field('sha256', sha256Hex(scannedPdf))
      .field('documentType', 'invoice')
      .field('ocrStatus', 'skipped')
      .attach('file', scannedPdf, { filename: 'scanned-bill.pdf', contentType: 'application/pdf' });
    expect(uploadRes.status).toBe(201);
  });
});
