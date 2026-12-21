import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import {
  assetRecordSchema,
  auditLogRecordSchema,
  backupManifestSchema,
  coverageRecordSchema,
  documentRecordSchema,
  locationRecordSchema,
  maintenancePlanRecordSchema,
  plannedPurchaseRecordSchema,
  propertyRecordSchema,
  purchaseRecordSchema,
  serviceLogRecordSchema,
  timelineEventRecordSchema,
  workspaceRecordSchema,
  type BackupManifest,
} from '@lifto/shared';
import type { LocalDataStore } from '../data/local/LocalRepository';
import { sha256Bytes } from './sha256';
import { getBrowserStorageStatus } from './storageQuota';

export interface RestoreSummary {
  manifest: BackupManifest;
  restoredCounts: Record<string, number>;
  skippedDuplicates: number;
  verifiedFiles: number;
  warnings: string[];
}

export function isSafeZipPath(entryPath: string): boolean {
  if (!entryPath || entryPath.includes('\0')) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryPath)) return false;
  if (entryPath.includes('\\')) return false;
  const segments = entryPath.split('/');
  return !segments.some((s) => s === '..' || s === '.');
}

export async function exportWorkspaceZip(
  store: LocalDataStore,
  workspaceId: string
): Promise<{ blob: Blob; filename: string; manifest: BackupManifest }> {
  const workspace = await store.db.workspaces.get(workspaceId);
  if (!workspace || workspace.deletedAt) {
    throw new Error('Workspace not found');
  }

  const [
    properties,
    locations,
    assets,
    plannedPurchases,
    purchases,
    documents,
    coverages,
    maintenancePlans,
    serviceLogs,
    timelineEvents,
    auditLogs,
  ] = await Promise.all([
    store.db.properties.where('workspaceId').equals(workspaceId).toArray(),
    store.db.locations.where('workspaceId').equals(workspaceId).toArray(),
    store.db.assets.where('workspaceId').equals(workspaceId).toArray(),
    store.db.plannedPurchases.where('workspaceId').equals(workspaceId).toArray(),
    store.db.purchases.where('workspaceId').equals(workspaceId).toArray(),
    store.db.documents.where('workspaceId').equals(workspaceId).toArray(),
    store.db.coverages.where('workspaceId').equals(workspaceId).toArray(),
    store.db.maintenancePlans.where('workspaceId').equals(workspaceId).toArray(),
    store.db.serviceLogs.where('workspaceId').equals(workspaceId).toArray(),
    store.db.timelineEvents.where('workspaceId').equals(workspaceId).toArray(),
    store.db.auditLogs.where('workspaceId').equals(workspaceId).toArray(),
  ]);

  const activeDocs = documents.filter((d) => !d.deletedAt);
  let totalOriginalBytes = 0;

  const files: Zippable = {};
  for (const doc of activeDocs) {
    const blobs = await store.db.documentBlobs.get(doc.clientId);
    if (blobs?.originalBlob) {
      const arr = new Uint8Array(await blobs.originalBlob.arrayBuffer());
      totalOriginalBytes += arr.byteLength;
      files[`files/${doc.clientId}/original`] = [arr, { level: 0 }];
    }
    if (blobs?.previewBlob) {
      const arr = new Uint8Array(await blobs.previewBlob.arrayBuffer());
      files[`files/${doc.clientId}/preview`] = [arr, { level: 0 }];
    }
    if (blobs?.thumbnailBlob) {
      const arr = new Uint8Array(await blobs.thumbnailBlob.arrayBuffer());
      files[`files/${doc.clientId}/thumb`] = [arr, { level: 0 }];
    }
  }

  const activeProperties = properties.filter((x) => !x.deletedAt);
  const activeLocations = locations.filter((x) => !x.deletedAt);
  const activeAssets = assets.filter((x) => !x.deletedAt);
  const activePlanned = plannedPurchases.filter((x) => !x.deletedAt);
  const activePurchases = purchases.filter((x) => !x.deletedAt);
  const activeCoverages = coverages.filter((x) => !x.deletedAt);
  const activePlans = maintenancePlans.filter((x) => !x.deletedAt);
  const activeLogs = serviceLogs.filter((x) => !x.deletedAt);

  const manifest: BackupManifest = {
    app: 'lifto',
    schemaVersion: 4,
    exportedAt: new Date().toISOString(),
    workspace: { clientId: workspace.clientId, name: workspace.name },
    counts: {
      properties: activeProperties.length,
      locations: activeLocations.length,
      assets: activeAssets.length,
      plannedPurchases: activePlanned.length,
      purchases: activePurchases.length,
      documents: activeDocs.length,
      coverages: activeCoverages.length,
      maintenancePlans: activePlans.length,
      serviceLogs: activeLogs.length,
    },
    totalOriginalBytes,
  };

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['workspace.json'] = strToU8(JSON.stringify(workspace, null, 2));
  files['properties.json'] = strToU8(JSON.stringify(activeProperties, null, 2));
  files['locations.json'] = strToU8(JSON.stringify(activeLocations, null, 2));
  files['assets.json'] = strToU8(JSON.stringify(activeAssets, null, 2));
  files['plannedPurchases.json'] = strToU8(JSON.stringify(activePlanned, null, 2));
  files['purchases.json'] = strToU8(JSON.stringify(activePurchases, null, 2));
  files['documents.json'] = strToU8(JSON.stringify(activeDocs, null, 2));
  files['coverages.json'] = strToU8(JSON.stringify(activeCoverages, null, 2));
  files['maintenancePlans.json'] = strToU8(JSON.stringify(activePlans, null, 2));
  files['serviceLogs.json'] = strToU8(JSON.stringify(activeLogs, null, 2));
  files['timelineEvents.json'] = strToU8(JSON.stringify(timelineEvents, null, 2));
  files['auditLogs.json'] = strToU8(JSON.stringify(auditLogs, null, 2));

  const zipped = zipSync(files, { level: 6 });
  const blob = new Blob([zipped as unknown as BlobPart], { type: 'application/zip' });
  const slug = workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'workspace';
  const datePart = manifest.exportedAt.slice(0, 10);
  const filename = `lifto-backup-${slug}-${datePart}.zip`;

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('lifto.lastBackupAt', manifest.exportedAt);
  }

  return { blob, filename, manifest };
}

function parseJsonEntry<T>(
  entries: Record<string, Uint8Array>,
  name: string,
  required = true
): T | null {
  const bytes = entries[name];
  if (!bytes) {
    if (required) throw new Error(`Backup archive is missing required file: ${name}`);
    return null;
  }
  return JSON.parse(strFromU8(bytes)) as T;
}

export async function restoreWorkspaceZip(
  store: LocalDataStore,
  zipBlob: Blob
): Promise<RestoreSummary> {
  const rawBytes = new Uint8Array(await zipBlob.arrayBuffer());
  const entries = unzipSync(rawBytes);

  // 1. ZIP-slip path safety check on EVERY entry
  for (const path of Object.keys(entries)) {
    if (!isSafeZipPath(path)) {
      throw new Error(`Rejected unsafe ZIP path: ${path}`);
    }
  }

  // 2. Manifest & Quota check
  const manifest = backupManifestSchema.parse(parseJsonEntry(entries, 'manifest.json', true));
  const storageStatus = await getBrowserStorageStatus();
  if (
    storageStatus.supported &&
    storageStatus.quotaBytes > 0 &&
    storageStatus.usageBytes + manifest.totalOriginalBytes * 1.25 > storageStatus.quotaBytes
  ) {
    throw new Error('Insufficient browser storage quota to restore this archive.');
  }

  // 3. Validate all JSON collections with Zod before touching IndexedDB
  const workspace = workspaceRecordSchema.parse(parseJsonEntry(entries, 'workspace.json', true));
  const properties = ((parseJsonEntry(entries, 'properties.json', true) as unknown[]) ?? []).map((x) =>
    propertyRecordSchema.parse(x)
  );
  const locations = ((parseJsonEntry(entries, 'locations.json', true) as unknown[]) ?? []).map((x) =>
    locationRecordSchema.parse(x)
  );
  const assets = ((parseJsonEntry(entries, 'assets.json', true) as unknown[]) ?? []).map((x) =>
    assetRecordSchema.parse(x)
  );
  const plannedPurchases = (
    (parseJsonEntry(entries, 'plannedPurchases.json', false) as unknown[]) ?? []
  ).map((x) => plannedPurchaseRecordSchema.parse(x));
  const purchases = ((parseJsonEntry(entries, 'purchases.json', true) as unknown[]) ?? []).map((x) =>
    purchaseRecordSchema.parse(x)
  );
  const documents = ((parseJsonEntry(entries, 'documents.json', true) as unknown[]) ?? []).map((x) =>
    documentRecordSchema.parse(x)
  );
  const coverages = ((parseJsonEntry(entries, 'coverages.json', true) as unknown[]) ?? []).map((x) =>
    coverageRecordSchema.parse(x)
  );
  const maintenancePlans = (
    (parseJsonEntry(entries, 'maintenancePlans.json', true) as unknown[]) ?? []
  ).map((x) => maintenancePlanRecordSchema.parse(x));
  const serviceLogs = ((parseJsonEntry(entries, 'serviceLogs.json', true) as unknown[]) ?? []).map((x) =>
    serviceLogRecordSchema.parse(x)
  );
  const timelineEvents = (
    (parseJsonEntry(entries, 'timelineEvents.json', false) as unknown[]) ?? []
  ).map((x) => timelineEventRecordSchema.parse(x));
  const auditLogs = ((parseJsonEntry(entries, 'auditLogs.json', false) as unknown[]) ?? []).map((x) =>
    auditLogRecordSchema.parse(x)
  );

  // 4. Verify SHA-256 of EVERY original file before writing anything
  const blobPayloads: Array<{
    documentClientId: string;
    originalBlob: Blob;
    previewBlob?: Blob;
    thumbnailBlob?: Blob;
  }> = [];
  const warnings: string[] = [];

  for (const doc of documents) {
    const fileEntry = entries[`files/${doc.clientId}/original`];
    if (!fileEntry) {
      throw new Error(`Missing original file bytes for document "${doc.originalFilename}" (${doc.clientId})`);
    }
    const computedHash = await sha256Bytes(fileEntry);
    if (computedHash !== doc.sha256) {
      throw new Error(
        `Integrity verification failed for "${doc.originalFilename}": expected SHA-256 ${doc.sha256.slice(
          0,
          12
        )}..., got ${computedHash.slice(0, 12)}...`
      );
    }

    const previewBytes = entries[`files/${doc.clientId}/preview`];
    const thumbBytes = entries[`files/${doc.clientId}/thumb`];
    blobPayloads.push({
      documentClientId: doc.clientId,
      originalBlob: new Blob([fileEntry as unknown as BlobPart], { type: doc.mimeType }),
      previewBlob: previewBytes ? new Blob([previewBytes as unknown as BlobPart], { type: 'image/jpeg' }) : undefined,
      thumbnailBlob: thumbBytes ? new Blob([thumbBytes as unknown as BlobPart], { type: 'image/jpeg' }) : undefined,
    });
  }

  // 5. Idempotent transactional restore
  let skippedDuplicates = 0;

  await store.db.transaction('rw', store.db.tables, async () => {
    await store.db.workspaces.put(workspace);

    for (const row of properties) await store.db.properties.put(row);
    for (const row of locations) await store.db.locations.put(row);

    for (const row of assets) {
      const existing = await store.db.assets.get(row.clientId);
      if (existing && !existing.deletedAt && existing.updatedAt >= row.updatedAt) {
        skippedDuplicates++;
        continue;
      }
      await store.db.assets.put(row);
    }

    for (const row of plannedPurchases) await store.db.plannedPurchases.put(row);
    for (const row of purchases) await store.db.purchases.put(row);

    for (const doc of documents) {
      const existing = await store.db.documents.get(doc.clientId);
      if (existing && !existing.deletedAt && existing.sha256 === doc.sha256) {
        skippedDuplicates++;
      }
      await store.db.documents.put({
        ...doc,
        integrity: {
          status: 'verified',
          lastCheckedAt: new Date().toISOString(),
          lastComputedSha256: doc.sha256,
        },
      });
    }

    for (const bp of blobPayloads) {
      await store.db.documentBlobs.put(bp);
    }

    for (const row of coverages) await store.db.coverages.put(row);
    for (const row of maintenancePlans) await store.db.maintenancePlans.put(row);
    for (const row of serviceLogs) await store.db.serviceLogs.put(row);
    for (const row of timelineEvents) await store.db.timelineEvents.put(row);
    for (const row of auditLogs) await store.db.auditLogs.put(row);
  });

  return {
    manifest,
    restoredCounts: {
      properties: properties.length,
      locations: locations.length,
      assets: assets.length,
      plannedPurchases: plannedPurchases.length,
      purchases: purchases.length,
      documents: documents.length,
      coverages: coverages.length,
      maintenancePlans: maintenancePlans.length,
      serviceLogs: serviceLogs.length,
    },
    skippedDuplicates,
    verifiedFiles: blobPayloads.length,
    warnings,
  };
}
