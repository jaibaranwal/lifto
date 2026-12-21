import { addDays, addMonths, getTodayInTimezone } from '@lifto/shared';
import type { LocalDataStore } from './LocalRepository';

/**
 * Populates clearly fictional sample household data ONLY when explicitly triggered by the user.
 */
export async function loadSampleHousehold(store: LocalDataStore, workspaceId: string): Promise<void> {
  const ws = await store.db.workspaces.get(workspaceId);
  const tz = ws?.timezone ?? 'Asia/Kolkata';
  const today = getTodayInTimezone(tz);

  const home = await store.createProperty({
    workspaceId,
    name: 'Indiranagar Apartment',
    type: 'primary-home',
    address: '100 Feet Road, Bengaluru',
    createDefaultRooms: true,
  });
  const rooms = await store.listLocations(workspaceId, home.clientId);
  const livingRoom = rooms.find((r) => r.name === 'Living Room');
  const kitchen = rooms.find((r) => r.name === 'Kitchen');

  // Create a fictional sample invoice blob (plain text receipt snapshot as PDF-like or PNG)
  const sampleSvgFreePngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ]);
  const sampleBlob = new Blob([sampleSvgFreePngBytes], { type: 'image/png' });

  const doc = await store.createDocument({
    workspaceId,
    documentType: 'invoice',
    originalFilename: 'sample-retail-invoice.png',
    mimeType: 'image/png',
    originalBlob: sampleBlob,
    extraction: {
      ocrStatus: 'succeeded',
      ocrProvider: 'sample-fixture',
      ocrConfidence: 0.9,
      rawText: 'Sample Retail Pvt Ltd Invoice INV-20417 Air Purifier AP-300 Total INR 12999.00',
    },
  });

  const asset1 = await store.createAsset({
    workspaceId,
    visibility: 'workspace',
    custodianLabel: 'Meera',
    propertyId: home.clientId,
    locationId: livingRoom?.clientId ?? null,
    purchaseId: null,
    purchaseLineItemId: null,
    name: 'Air Purifier AP-300',
    brand: 'AeroPure',
    model: 'AP-300',
    serialNumber: 'AP300-88412',
    category: 'appliance',
    lifecycleState: 'owned',
    acquisitionDate: addMonths(today, -6),
    purchasePriceMinor: 1299900,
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
    tags: ['air-care', 'living-room'],
    notes: 'HEPA H13 unit placed near balcony door.',
  });

  const purchase = await store.createPurchase({
    workspaceId,
    sellerName: 'Sample Electronics Pvt Ltd',
    sellerTaxId: '29ABCDE1234F1Z5',
    invoiceNumber: 'INV-20417',
    purchaseDate: addMonths(today, -6),
    subtotalMinor: 1101610,
    taxAmountMinor: 198290,
    totalAmountMinor: 1299900,
    currency: 'INR',
    documentIds: [doc.clientId],
    lineItems: [
      {
        lineItemId: 'line-1',
        description: 'Air Purifier AP-300',
        quantity: 1,
        unitPriceMinor: 1299900,
        totalMinor: 1299900,
        linkedAssetIds: [asset1.clientId],
      },
    ],
  });

  await store.updateAsset(workspaceId, asset1.clientId, {
    purchaseId: purchase.clientId,
    purchaseLineItemId: 'line-1',
  });
  await store.updateDocumentLinks(workspaceId, doc.clientId, {
    assetIds: [asset1.clientId],
    purchaseIds: [purchase.clientId],
  });

  await store.createCoverage({
    workspaceId,
    assetId: asset1.clientId,
    kind: 'manufacturer-warranty',
    provider: 'AeroPure India',
    startDate: addMonths(today, -6),
    endDate: addMonths(today, 18),
    durationMonths: 24,
    source: 'invoice',
    documentId: doc.clientId,
    status: 'active',
  });

  await store.createMaintenancePlan({
    workspaceId,
    assetId: asset1.clientId,
    propertyId: home.clientId,
    title: 'Replace HEPA H13 Filter',
    kind: 'recurring',
    intervalMonths: 6,
    nextDueDate: addDays(today, 5),
    assignedMemberLabel: 'Meera',
    estimatedCostMinor: 249900,
    currency: 'INR',
    active: true,
  });

  // Asset 2: Expiring warranty & return window demo
  const asset2 = await store.createAsset({
    workspaceId,
    visibility: 'workspace',
    custodianLabel: 'Rohan',
    propertyId: home.clientId,
    locationId: kitchen?.clientId ?? null,
    purchaseId: null,
    purchaseLineItemId: null,
    name: 'Espresso Coffee Maker Barista Pro',
    brand: 'CremaCraft',
    model: 'CC-88',
    category: 'appliance',
    lifecycleState: 'owned',
    acquisitionDate: addDays(today, -3),
    purchasePriceMinor: 2450000,
    currency: 'INR',
    noWarrantyExpected: false,
    noDocumentExpected: true,
    primaryDocumentId: null,
    photoDocumentId: null,
    ocrStatus: 'none',
    verified: true,
    verifiedAt: new Date().toISOString(),
    editedAfterOcr: [],
    tags: ['coffee', 'kitchen'],
  });

  await store.createCoverage({
    workspaceId,
    assetId: asset2.clientId,
    kind: 'return-window',
    provider: 'Retail Return Policy',
    startDate: addDays(today, -3),
    endDate: addDays(today, 4),
    source: 'user',
    documentId: null,
    status: 'active',
  });

  await store.createCoverage({
    workspaceId,
    assetId: asset2.clientId,
    kind: 'manufacturer-warranty',
    provider: 'CremaCraft Care',
    startDate: addDays(today, -3),
    endDate: addDays(today, 362),
    durationMonths: 12,
    source: 'computed',
    documentId: null,
    status: 'active',
  });

  // Property-level maintenance plan
  await store.createMaintenancePlan({
    workspaceId,
    assetId: null,
    propertyId: home.clientId,
    title: 'Quarterly Chimney & Kitchen Exhaust Deep Clean',
    kind: 'recurring',
    intervalMonths: 3,
    nextDueDate: addDays(today, -4), // Overdue sample
    assignedMemberLabel: 'Rohan',
    estimatedCostMinor: 150000,
    currency: 'INR',
    active: true,
  });

  // Planned purchase
  await store.createPlannedPurchase({
    workspaceId,
    visibility: 'workspace',
    targetPropertyId: home.clientId,
    targetLocationId: livingRoom?.clientId ?? null,
    name: '65-inch OLED Television',
    category: 'electronics',
    priority: 'medium',
    expectedPriceMinor: 13500000,
    budgetMinor: 14000000,
    currency: 'INR',
    status: 'researching',
    notes: 'Compare extended 3-year panel warranty options before Diwali sale.',
  });
}
