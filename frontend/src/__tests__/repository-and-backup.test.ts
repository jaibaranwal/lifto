import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { LiftoDexieDb } from '../data/local/db';
import { LocalDataStore } from '../data/local/LocalRepository';
import { exportWorkspaceZip, isSafeZipPath, restoreWorkspaceZip } from '../lib/backupZip';
import { sha256Bytes } from '../lib/sha256';

describe('LocalDataStore & ZIP Backup Integration (IndexedDB)', () => {
  let db: LiftoDexieDb;
  let store: LocalDataStore;

  beforeEach(async () => {
    db = new LiftoDexieDb(`lifto-test-${Math.random().toString(36).slice(2)}`);
    await db.open();
    store = new LocalDataStore(db);
  });

  it('executes the end-to-end ownership lifecycle, preserves shared invoices, and round-trips ZIP backup with SHA-256 checks', async () => {
    // 1. Create Workspace
    const ws = await store.createWorkspace({
      name: 'Test Household',
      type: 'household',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    });

    // 2. Add Property (with rooms)
    const prop = await store.createProperty({
      workspaceId: ws.clientId,
      name: 'Primary Residence',
      type: 'primary-home',
      createDefaultRooms: true,
    });
    const rooms = await store.listLocations(ws.clientId, prop.clientId);
    const livingRoom = rooms.find((r) => r.name === 'Living Room');
    expect(livingRoom).toBeTruthy();

    // 3. Upload original invoice bytes & compute SHA-256
    const invoiceBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x65]);
    const expectedHash = await sha256Bytes(invoiceBytes);
    const invoiceBlob = new Blob([invoiceBytes], { type: 'application/pdf' });

    const doc = await store.createDocument({
      workspaceId: ws.clientId,
      documentType: 'invoice',
      originalFilename: 'multi-item-invoice.pdf',
      mimeType: 'application/pdf',
      originalBlob: invoiceBlob,
      extraction: {
        ocrStatus: 'succeeded',
        ocrProvider: 'pdfjs-text',
        ocrConfidence: 0.9,
        rawText: 'Multi Item Electronics Bill LG OLED TV and Soundbar 99400',
      },
    });
    expect(doc.sha256).toBe(expectedHash);

    // 4. Create Purchase linked to two assets sharing the same Document
    const asset1 = await store.createAsset({
      workspaceId: ws.clientId,
      visibility: 'workspace',
      propertyId: prop.clientId,
      locationId: livingRoom!.clientId,
      name: 'OLED Television',
      brand: 'LG',
      model: 'C4',
      serialNumber: 'LG-C4-001',
      category: 'electronics',
      lifecycleState: 'owned',
      acquisitionDate: '2026-05-10',
      purchasePriceMinor: 8990000,
      currency: 'INR',
      noWarrantyExpected: false,
      noDocumentExpected: false,
      primaryDocumentId: doc.clientId,
      photoDocumentId: null,
      ocrStatus: 'succeeded',
      ocrConfidence: 0.9,
      verified: true,
      verifiedAt: new Date().toISOString(),
      editedAfterOcr: [],
      tags: ['tv'],
      purchaseId: null,
      purchaseLineItemId: null,
    });

    const asset2 = await store.createAsset({
      workspaceId: ws.clientId,
      visibility: 'workspace',
      propertyId: prop.clientId,
      locationId: livingRoom!.clientId,
      name: 'Dolby Soundbar',
      brand: 'LG',
      model: 'S60T',
      serialNumber: 'LG-SB-002',
      category: 'electronics',
      lifecycleState: 'owned',
      acquisitionDate: '2026-05-10',
      purchasePriceMinor: 950000,
      currency: 'INR',
      noWarrantyExpected: true,
      noDocumentExpected: false,
      primaryDocumentId: doc.clientId,
      photoDocumentId: null,
      ocrStatus: 'succeeded',
      ocrConfidence: 0.9,
      verified: true,
      verifiedAt: new Date().toISOString(),
      editedAfterOcr: [],
      tags: [],
      purchaseId: null,
      purchaseLineItemId: null,
    });

    const purchase = await store.createPurchase({
      workspaceId: ws.clientId,
      sellerName: 'Metro Electronics',
      invoiceNumber: 'ME-4410',
      purchaseDate: '2026-05-10',
      subtotalMinor: 9940000,
      totalAmountMinor: 9940000,
      currency: 'INR',
      documentIds: [doc.clientId],
      lineItems: [
        {
          lineItemId: 'l1',
          description: 'OLED Television',
          quantity: 1,
          unitPriceMinor: 8990000,
          totalMinor: 8990000,
          linkedAssetIds: [asset1.clientId],
        },
        {
          lineItemId: 'l2',
          description: 'Dolby Soundbar',
          quantity: 1,
          unitPriceMinor: 950000,
          totalMinor: 950000,
          linkedAssetIds: [asset2.clientId],
        },
      ],
    });
    expect(purchase.clientId).toBeTruthy();

    // 5. Add Warranty + Property Maintenance Plan + Service Log
    await store.createCoverage({
      workspaceId: ws.clientId,
      assetId: asset1.clientId,
      kind: 'manufacturer-warranty',
      provider: 'LG India',
      startDate: '2026-05-10',
      endDate: '2028-05-10',
      durationMonths: 24,
      termsSummary: 'Panel & parts',
      documentId: doc.clientId,
      source: 'user',
      status: 'active',
    });

    const propertyPlan = await store.createMaintenancePlan({
      workspaceId: ws.clientId,
      assetId: null,
      propertyId: prop.clientId,
      title: 'Water Tank Cleaning',
      kind: 'recurring',
      intervalMonths: 6,
      nextDueDate: '2026-11-10',
      estimatedCostMinor: 150000,
      currency: 'INR',
      active: true,
    });
    await store.createServiceLog({
      workspaceId: ws.clientId,
      assetId: null,
      propertyId: prop.clientId,
      maintenancePlanId: propertyPlan.clientId,
      type: 'maintenance',
      serviceDate: '2026-05-20',
      provider: 'CleanWater Co',
      description: 'Semi-annual overhead tank disinfection',
      costMinor: 150000,
      currency: 'INR',
      coveredByCoverageId: null,
      outcome: 'resolved',
      documentIds: [],
    });

    // 6. Verify deleting one asset does NOT delete shared document!
    await store.deleteAsset(ws.clientId, asset2.clientId);
    const remainingDoc = await store.getDocument(ws.clientId, doc.clientId);
    expect(remainingDoc).not.toBeNull();
    expect(remainingDoc?.assetIds).not.toContain(asset2.clientId);
    expect(remainingDoc?.assetIds).toContain(asset1.clientId);

    // 7. Search extracted text, then clear extracted text without deleting file
    const hit = await store.searchWorkspace(ws.clientId, 'Soundbar');
    expect(hit.documents.map((d) => d.clientId)).toContain(doc.clientId);
    await store.clearDocumentExtractedText(ws.clientId, doc.clientId);
    const blobsAfterClear = await store.getDocumentBlobs(doc.clientId);
    expect(blobsAfterClear?.originalBlob.size).toBe(invoiceBytes.byteLength);

    // 8. Export ZIP -> Clear Local DB -> Restore ZIP & verify bytes/hashes
    const { blob: zipBlob, manifest } = await exportWorkspaceZip(store, ws.clientId);
    expect(manifest.counts.assets).toBe(1);
    expect(manifest.counts.documents).toBe(1);

    await store.clearAllLocalData();
    expect(await store.listWorkspaces()).toHaveLength(0);

    const restoreSummary = await restoreWorkspaceZip(store, zipBlob);
    expect(restoreSummary.verifiedFiles).toBe(1);
    expect(restoreSummary.restoredCounts.assets).toBe(1);

    const restoredAsset = await store.getAssetWithHealth(ws.clientId, asset1.clientId);
    expect(restoredAsset?.asset.name).toBe('OLED Television');
    const restoredBlobs = await store.getDocumentBlobs(doc.clientId);
    expect(await sha256Bytes(new Uint8Array(await restoredBlobs!.originalBlob.arrayBuffer()))).toBe(
      expectedHash
    );
  });

  it('rejects zip-slip traversal paths', async () => {
    expect(isSafeZipPath('manifest.json')).toBe(true);
    expect(isSafeZipPath('../evil.json')).toBe(false);
    expect(isSafeZipPath('/etc/passwd')).toBe(false);
    expect(isSafeZipPath('files/../../evil')).toBe(false);

    const maliciousZip = zipSync({
      '../escape.txt': strToU8('bad'),
    });
    await expect(
      restoreWorkspaceZip(store, new Blob([new Uint8Array(maliciousZip)]))
    ).rejects.toThrow(/unsafe ZIP path/i);
  });

  it('rejects tampered ZIP document bytes on SHA-256 mismatch and enforces private-asset filtering', async () => {
    const ws = await store.createWorkspace({
      name: 'Privacy Workspace',
      type: 'household',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    });
    const privateDoc = await store.createDocument({
      workspaceId: ws.clientId,
      documentType: 'invoice',
      originalFilename: 'private-watch.pdf',
      mimeType: 'application/pdf',
      originalBlob: new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46])], {
        type: 'application/pdf',
      }),
      extraction: {
        ocrStatus: 'succeeded',
        ocrProvider: 'pdfjs-text',
        rawText: 'Secret Luxury Watch Purchase',
      },
    });
    const privateAsset = await store.createAsset({
      workspaceId: ws.clientId,
      visibility: 'private',
      propertyId: null,
      locationId: null,
      name: 'Heritage Chronograph',
      category: 'collectible',
      lifecycleState: 'owned',
      acquisitionDate: '2026-04-01',
      purchasePriceMinor: 5500000,
      currency: 'INR',
      noWarrantyExpected: false,
      noDocumentExpected: false,
      primaryDocumentId: privateDoc.clientId,
      photoDocumentId: null,
      ocrStatus: 'succeeded',
      verified: true,
      verifiedAt: new Date().toISOString(),
      editedAfterOcr: [],
      tags: [],
      purchaseId: null,
      purchaseLineItemId: null,
    });

    // Exclude private assets in household view/search
    expect(await store.listAssetsWithHealth(ws.clientId, { includePrivate: false })).toHaveLength(0);
    const hiddenSearch = await store.searchWorkspace(ws.clientId, 'Chronograph', {
      includePrivate: false,
    });
    expect(hiddenSearch.assets).toHaveLength(0);
    const hiddenDocSearch = await store.searchWorkspace(ws.clientId, 'Luxury', {
      includePrivate: false,
    });
    expect(hiddenDocSearch.documents).toHaveLength(0);
    expect(
      (await store.listAssetsWithHealth(ws.clientId, { includePrivate: true })).map(
        (x) => x.asset.clientId
      )
    ).toContain(privateAsset.clientId);

    // Export, then tamper stored bytes inside ZIP
    const { blob: cleanZip } = await exportWorkspaceZip(store, ws.clientId);
    const { unzipSync } = await import('fflate');
    const unzipped = unzipSync(new Uint8Array(await cleanZip.arrayBuffer()));
    unzipped[`files/${privateDoc.clientId}/original`] = strToU8('TAMPERED_BYTES');
    const tamperedBlob = new Blob([new Uint8Array(zipSync(unzipped))]);

    await store.clearAllLocalData();
    await expect(restoreWorkspaceZip(store, tamperedBlob)).rejects.toThrow(
      /Integrity verification failed/i
    );
  });
});
