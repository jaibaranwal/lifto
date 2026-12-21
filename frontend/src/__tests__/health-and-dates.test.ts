import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  computeWarrantyEndDate,
  coverageRecordSchema,
  documentRecordSchema,
  evaluateAssetHealth,
  formatMoney,
  isValidCalendarDate,
  maintenancePlanRecordSchema,
  toMinorUnits,
  type CoverageRecord,
  type DocumentRecord,
  type MaintenancePlanRecord,
} from '@lifto/shared';

function makeDoc(status: DocumentRecord['integrity']['status'] = 'unchecked'): DocumentRecord {
  const ts = '2026-06-01T10:00:00.000Z';
  return documentRecordSchema.parse({
    clientId: '11111111-1111-4111-8111-111111111111',
    workspaceId: '22222222-2222-4222-8222-222222222222',
    documentType: 'invoice',
    originalFilename: 'invoice.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
    sha256: 'a'.repeat(64),
    storageBackend: 'indexeddb',
    hasPreview: false,
    hasThumbnail: false,
    ingestedAt: ts,
    assetIds: ['33333333-3333-4333-8333-333333333333'],
    purchaseIds: [],
    propertyIds: [],
    supersedesId: null,
    status: 'active',
    extraction: {
      ocrStatus: 'succeeded',
      ocrProvider: 'pdfjs-text',
      ocrConfidence: 0.9,
      rawText: 'Invoice sample',
    },
    integrity: {
      status,
      lastCheckedAt: ts,
    },
    auditRecent: [],
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
  });
}

function makeCoverage(overrides: Partial<CoverageRecord>): CoverageRecord {
  const ts = '2026-06-01T10:00:00.000Z';
  return coverageRecordSchema.parse({
    clientId: '44444444-4444-4444-8444-444444444444',
    workspaceId: '22222222-2222-4222-8222-222222222222',
    assetId: '33333333-3333-4333-8333-333333333333',
    kind: 'manufacturer-warranty',
    provider: 'AeroPure',
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    durationMonths: 12,
    source: 'user',
    status: 'active',
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    ...overrides,
  });
}

function makePlan(overrides: Partial<MaintenancePlanRecord>): MaintenancePlanRecord {
  const ts = '2026-06-01T10:00:00.000Z';
  return maintenancePlanRecordSchema.parse({
    clientId: '55555555-5555-4555-8555-555555555555',
    workspaceId: '22222222-2222-4222-8222-222222222222',
    assetId: '33333333-3333-4333-8333-333333333333',
    propertyId: null,
    title: 'Annual filter service',
    kind: 'recurring',
    intervalMonths: 12,
    nextDueDate: '2026-10-01',
    currency: 'INR',
    active: true,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    ...overrides,
  });
}

describe('Calendar date validation & arithmetic', () => {
  it('validates real Gregorian dates and rejects impossible dates', () => {
    expect(isValidCalendarDate('2026-02-28')).toBe(true);
    expect(isValidCalendarDate('2024-02-29')).toBe(true);
    expect(isValidCalendarDate('2026-02-30')).toBe(false);
    expect(isValidCalendarDate('2026-04-31')).toBe(false);
    expect(isValidCalendarDate('2025-02-29')).toBe(false);
  });

  it('clamps end-of-month additions cleanly', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(computeWarrantyEndDate('2026-01-01', 12)).toBe('2027-01-01');
    expect(addDays('2026-02-28', 2)).toBe('2026-03-02');
  });
});

describe('Minor-unit money helpers', () => {
  it('converts major INR values to integer minor units and formats accurately', () => {
    expect(toMinorUnits('12,999.00', 'INR')).toBe(1299900);
    expect(toMinorUnits('49.99', 'USD')).toBe(4999);
    expect(formatMoney(1299900, 'INR', 'en-IN')).toContain('12,999');
  });
});

describe('Deterministic 4-dimension asset health engine', () => {
  const baseAsset = {
    lifecycleState: 'owned' as const,
    verified: true,
    ocrStatus: 'succeeded' as const,
    primaryDocumentId: '11111111-1111-4111-8111-111111111111',
    noWarrantyExpected: false,
    noDocumentExpected: false,
  };

  it('never marks an asset red solely because warranty expired', () => {
    const result = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [makeCoverage({ endDate: '2026-05-01' })],
      maintenancePlans: [],
      primaryDocument: makeDoc('unchecked'),
      today: '2026-06-15',
    });

    expect(result.warranty).toBe('expired');
    expect(result.attention).not.toBe('red');
    expect(result.attention).toBe('green');
    expect(result.primaryReasonCode).toBe('HEALTHY');
    expect(result.primaryReason).toContain('All records healthy');
  });

  it('returns non-green when warranty or expected proof is unknown/missing', () => {
    const missingProof = evaluateAssetHealth({
      asset: { ...baseAsset, primaryDocumentId: null, verified: false },
      coverages: [makeCoverage({ endDate: '2027-12-31' })],
      maintenancePlans: [],
      primaryDocument: null,
      today: '2026-06-15',
    });
    expect(missingProof.integrity).toBe('no-document');
    expect(missingProof.attention).not.toBe('green');

    const unknownWarranty = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [],
      maintenancePlans: [],
      primaryDocument: makeDoc('unchecked'),
      today: '2026-06-15',
    });
    expect(unknownWarranty.warranty).toBe('unknown');
    expect(unknownWarranty.attention).toBe('grey');
  });

  it('returns green only when verified, expected warranty/doc conditions satisfied, and no overdue/expiring issues', () => {
    const healthy = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [makeCoverage({ endDate: '2027-12-31' })],
      maintenancePlans: [makePlan({ nextDueDate: '2026-10-01' })],
      primaryDocument: makeDoc('unchecked'),
      today: '2026-06-15',
    });
    expect(healthy.attention).toBe('green');
  });

  it('flags overdue maintenance, closing return windows, and document integrity mismatch as red', () => {
    const overdueService = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [makeCoverage({ endDate: '2027-12-31' })],
      maintenancePlans: [makePlan({ nextDueDate: '2026-06-10' })],
      primaryDocument: makeDoc('unchecked'),
      today: '2026-06-15',
    });
    expect(overdueService.service).toBe('overdue');
    expect(overdueService.attention).toBe('red');

    const closingReturn = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [
        makeCoverage({ endDate: '2027-12-31' }),
        makeCoverage({
          clientId: '66666666-6666-4666-8666-666666666666',
          kind: 'return-window',
          endDate: '2026-06-18',
        }),
      ],
      maintenancePlans: [],
      primaryDocument: makeDoc('unchecked'),
      today: '2026-06-15',
    });
    expect(closingReturn.returnWindowClosingDays).toBe(3);
    expect(closingReturn.attention).toBe('red');

    const badDoc = evaluateAssetHealth({
      asset: baseAsset,
      coverages: [makeCoverage({ endDate: '2027-12-31' })],
      maintenancePlans: [],
      primaryDocument: makeDoc('mismatch'),
      today: '2026-06-15',
    });
    expect(badDoc.integrity).toBe('mismatch');
    expect(badDoc.attention).toBe('red');
  });
});
