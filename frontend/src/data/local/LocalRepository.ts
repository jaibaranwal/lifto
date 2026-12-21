import {
  addMonths,
  assetRecordSchema,
  auditLogRecordSchema,
  coverageRecordSchema,
  documentRecordSchema,
  evaluateAssetHealth,
  getBrowserTimezone,
  getTodayInTimezone,
  locationRecordSchema,
  maintenancePlanRecordSchema,
  plannedPurchaseRecordSchema,
  propertyRecordSchema,
  purchaseRecordSchema,
  serviceLogRecordSchema,
  timelineEventRecordSchema,
  workspaceRecordSchema,
  type AssetRecord,
  type AuditLogRecord,
  type CoverageRecord,
  type DocumentRecord,
  type HealthEvaluationResult,
  type LocationRecord,
  type MaintenancePlanRecord,
  type PlannedPurchaseRecord,
  type PropertyRecord,
  type PurchaseRecord,
  type ServiceLogRecord,
  type TimelineEventRecord,
  type WorkspaceRecord,
} from '@lifto/shared';
import { db, type DocumentBlobRow, type LiftoDexieDb } from './db';
import { isQuotaExceeded, NotFoundError, StorageQuotaError, ValidationError } from '../errors';
import { generateUuid } from '../../lib/uuid';
import { sha256Blob } from '../../lib/sha256';

export interface AssetWithHealth {
  asset: AssetRecord;
  health: HealthEvaluationResult;
  coverages: CoverageRecord[];
  maintenancePlans: MaintenancePlanRecord[];
  primaryDocument: DocumentRecord | null;
}

export interface GlobalSearchResult {
  assets: AssetRecord[];
  properties: PropertyRecord[];
  locations: LocationRecord[];
  purchases: PurchaseRecord[];
  documents: DocumentRecord[];
  serviceLogs: ServiceLogRecord[];
}

export interface CreateDocumentInput {
  clientId?: string;
  workspaceId: string;
  documentType: DocumentRecord['documentType'];
  originalFilename: string;
  mimeType: DocumentRecord['mimeType'];
  originalBlob: Blob;
  previewBlob?: Blob;
  thumbnailBlob?: Blob;
  sha256?: string;
  assetIds?: string[];
  purchaseIds?: string[];
  propertyIds?: string[];
  supersedesId?: string | null;
  extraction?: DocumentRecord['extraction'];
}

function nowIso(): string {
  return new Date().toISOString();
}

function wrapStorageError(err: unknown): never {
  if (isQuotaExceeded(err)) {
    throw new StorageQuotaError();
  }
  throw err;
}

export class LocalDataStore {
  private database: LiftoDexieDb;

  constructor(database: LiftoDexieDb = db) {
    this.database = database;
  }

  get db(): LiftoDexieDb {
    return this.database;
  }

  // ---- Workspaces ----
  async listWorkspaces(): Promise<WorkspaceRecord[]> {
    const all = await this.database.workspaces.toArray();
    return all.filter((w) => !w.deletedAt).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async ensureDefaultWorkspace(): Promise<WorkspaceRecord> {
    const existing = await this.listWorkspaces();
    if (existing.length > 0) return existing[0];
    return this.createWorkspace({
      name: 'My Household',
      type: 'household',
      currency: 'INR',
      timezone: getBrowserTimezone(),
    });
  }

  async createWorkspace(input: {
    clientId?: string;
    name: string;
    type?: 'personal' | 'household';
    currency?: string;
    locale?: string;
    timezone?: string;
  }): Promise<WorkspaceRecord> {
    const ts = nowIso();
    const record = workspaceRecordSchema.parse({
      clientId: input.clientId ?? generateUuid(),
      name: input.name,
      type: input.type ?? 'household',
      currency: input.currency ?? 'INR',
      locale: input.locale ?? (input.currency === 'USD' ? 'en-US' : 'en-IN'),
      timezone: input.timezone ?? getBrowserTimezone(),
      ownerUserId: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    try {
      await this.database.workspaces.put(record);
      return record;
    } catch (e) {
      wrapStorageError(e);
    }
  }

  async updateWorkspace(
    clientId: string,
    patch: Partial<Pick<WorkspaceRecord, 'name' | 'type' | 'currency' | 'locale' | 'timezone' | 'settings'>>
  ): Promise<WorkspaceRecord> {
    const current = await this.database.workspaces.get(clientId);
    if (!current || current.deletedAt) throw new NotFoundError('Workspace not found');
    const updated = workspaceRecordSchema.parse({
      ...current,
      ...patch,
      updatedAt: nowIso(),
    });
    await this.database.workspaces.put(updated);
    return updated;
  }

  // ---- Properties & Locations ----
  async listProperties(workspaceId: string): Promise<PropertyRecord[]> {
    const rows = await this.database.properties.where('workspaceId').equals(workspaceId).toArray();
    return rows.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name));
  }

  async getProperty(workspaceId: string, clientId: string): Promise<PropertyRecord | null> {
    const p = await this.database.properties.get(clientId);
    if (!p || p.workspaceId !== workspaceId || p.deletedAt) return null;
    return p;
  }

  async createProperty(input: {
    clientId?: string;
    workspaceId: string;
    name: string;
    type?: PropertyRecord['type'];
    address?: string;
    notes?: string;
    createDefaultRooms?: boolean;
  }): Promise<PropertyRecord> {
    const ts = nowIso();
    const record = propertyRecordSchema.parse({
      clientId: input.clientId ?? generateUuid(),
      workspaceId: input.workspaceId,
      name: input.name,
      type: input.type ?? 'primary-home',
      address: input.address,
      notes: input.notes,
      documentIds: [],
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    try {
      await this.database.transaction(
        'rw',
        [this.database.properties, this.database.locations],
        async () => {
          await this.database.properties.put(record);
          if (input.createDefaultRooms) {
            const defaults: Array<{ name: string; kind: LocationRecord['kind'] }> = [
              { name: 'Living Room', kind: 'room' },
              { name: 'Kitchen', kind: 'room' },
              { name: 'Bedroom', kind: 'room' },
              { name: 'Storage', kind: 'storage' },
            ];
            for (const room of defaults) {
              const loc = locationRecordSchema.parse({
                clientId: generateUuid(),
                workspaceId: input.workspaceId,
                propertyId: record.clientId,
                parentLocationId: null,
                name: room.name,
                kind: room.kind,
                createdAt: ts,
                updatedAt: ts,
                deletedAt: null,
              });
              await this.database.locations.put(loc);
            }
          }
        }
      );
      return record;
    } catch (e) {
      wrapStorageError(e);
    }
  }

  async updateProperty(
    workspaceId: string,
    clientId: string,
    patch: Partial<Pick<PropertyRecord, 'name' | 'type' | 'address' | 'notes'>>
  ): Promise<PropertyRecord> {
    const current = await this.getProperty(workspaceId, clientId);
    if (!current) throw new NotFoundError('Property not found');
    const updated = propertyRecordSchema.parse({
      ...current,
      ...patch,
      updatedAt: nowIso(),
    });
    await this.database.properties.put(updated);
    return updated;
  }

  async deleteProperty(workspaceId: string, clientId: string): Promise<void> {
    const current = await this.getProperty(workspaceId, clientId);
    if (!current) throw new NotFoundError('Property not found');
    const ts = nowIso();
    await this.database.transaction(
      'rw',
      [this.database.properties, this.database.locations, this.database.assets],
      async () => {
        await this.database.properties.put({ ...current, deletedAt: ts, updatedAt: ts });
        const locs = await this.database.locations.where('propertyId').equals(clientId).toArray();
        for (const loc of locs) {
          if (!loc.deletedAt) {
            await this.database.locations.put({ ...loc, deletedAt: ts, updatedAt: ts });
          }
        }
        // Detach property/location from assets so they remain accessible as unassigned/portable
        const assets = await this.database.assets.where('propertyId').equals(clientId).toArray();
        for (const asset of assets) {
          if (!asset.deletedAt) {
            await this.database.assets.put({
              ...asset,
              propertyId: null,
              locationId: null,
              updatedAt: ts,
            });
          }
        }
      }
    );
  }

  async listLocations(workspaceId: string, propertyId?: string): Promise<LocationRecord[]> {
    const rows = propertyId
      ? await this.database.locations.where('propertyId').equals(propertyId).toArray()
      : await this.database.locations.where('workspaceId').equals(workspaceId).toArray();
    return rows
      .filter((l) => l.workspaceId === workspaceId && !l.deletedAt)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async createLocation(input: {
    clientId?: string;
    workspaceId: string;
    propertyId: string;
    parentLocationId?: string | null;
    name: string;
    kind?: LocationRecord['kind'];
  }): Promise<LocationRecord> {
    const prop = await this.getProperty(input.workspaceId, input.propertyId);
    if (!prop) throw new ValidationError('Target property does not exist');
    const ts = nowIso();
    const record = locationRecordSchema.parse({
      clientId: input.clientId ?? generateUuid(),
      workspaceId: input.workspaceId,
      propertyId: input.propertyId,
      parentLocationId: input.parentLocationId ?? null,
      name: input.name,
      kind: input.kind ?? 'room',
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    await this.database.locations.put(record);
    return record;
  }

  async deleteLocation(workspaceId: string, clientId: string): Promise<void> {
    const loc = await this.database.locations.get(clientId);
    if (!loc || loc.workspaceId !== workspaceId || loc.deletedAt) {
      throw new NotFoundError('Location not found');
    }
    const ts = nowIso();
    await this.database.transaction('rw', [this.database.locations, this.database.assets], async () => {
      await this.database.locations.put({ ...loc, deletedAt: ts, updatedAt: ts });
      const children = await this.database.locations.where('parentLocationId').equals(clientId).toArray();
      for (const ch of children) {
        if (!ch.deletedAt) {
          await this.database.locations.put({ ...ch, parentLocationId: loc.parentLocationId, updatedAt: ts });
        }
      }
      const assets = await this.database.assets.where('locationId').equals(clientId).toArray();
      for (const asset of assets) {
        if (!asset.deletedAt) {
          await this.database.assets.put({ ...asset, locationId: null, updatedAt: ts });
        }
      }
    });
  }

  // ---- Assets & Health ----
  async listAssetsWithHealth(
    workspaceId: string,
    options?: { includePrivate?: boolean }
  ): Promise<AssetWithHealth[]> {
    const includePrivate = options?.includePrivate ?? true;
    const workspace = await this.database.workspaces.get(workspaceId);
    const thresholds = workspace?.settings.health;
    const timeZone = workspace?.timezone ?? 'Asia/Kolkata';
    const today = getTodayInTimezone(timeZone);

    const [assets, coverages, plans, docs] = await Promise.all([
      this.database.assets.where('workspaceId').equals(workspaceId).toArray(),
      this.database.coverages.where('workspaceId').equals(workspaceId).toArray(),
      this.database.maintenancePlans.where('workspaceId').equals(workspaceId).toArray(),
      this.database.documents.where('workspaceId').equals(workspaceId).toArray(),
    ]);

    const docMap = new Map(docs.filter((d) => !d.deletedAt).map((d) => [d.clientId, d]));

    return assets
      .filter((a) => !a.deletedAt && (includePrivate || a.visibility !== 'private'))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((asset) => {
        const assetCoverages = coverages.filter((c) => !c.deletedAt && c.assetId === asset.clientId);
        const assetPlans = plans.filter((p) => !p.deletedAt && p.assetId === asset.clientId);
        const primaryDocument = asset.primaryDocumentId
          ? docMap.get(asset.primaryDocumentId) ?? null
          : null;
        const health = evaluateAssetHealth({
          asset,
          coverages: assetCoverages,
          maintenancePlans: assetPlans,
          primaryDocument,
          thresholds,
          today,
          timeZone,
          mode: 'local',
        });
        return {
          asset,
          health,
          coverages: assetCoverages,
          maintenancePlans: assetPlans,
          primaryDocument,
        };
      });
  }

  async getAssetWithHealth(workspaceId: string, clientId: string): Promise<AssetWithHealth | null> {
    const list = await this.listAssetsWithHealth(workspaceId, { includePrivate: true });
    return list.find((item) => item.asset.clientId === clientId) ?? null;
  }

  async createAsset(
    input: Omit<
      AssetRecord,
      'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version' | 'syncState' | 'locationHistory'
    > & { clientId?: string }
  ): Promise<AssetRecord> {
    const ts = nowIso();
    const record = assetRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      locationHistory: input.locationId || input.propertyId
        ? [
            {
              toPropertyId: input.propertyId ?? null,
              toLocationId: input.locationId ?? null,
              movedAt: ts,
              movedByLabel: input.custodianLabel || 'Owner',
            },
          ]
        : [],
      version: 1,
      syncState: 'local',
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });

    try {
      await this.database.transaction(
        'rw',
        [this.database.assets, this.database.documents, this.database.timelineEvents, this.database.auditLogs],
        async () => {
          await this.database.assets.put(record);
          const docRefs = [record.primaryDocumentId, record.photoDocumentId].filter(
            (id): id is string => Boolean(id)
          );
          for (const docId of new Set(docRefs)) {
            const doc = await this.database.documents.get(docId);
            if (doc && !doc.deletedAt && !doc.assetIds.includes(record.clientId)) {
              await this.database.documents.put({
                ...doc,
                assetIds: [...doc.assetIds, record.clientId],
                updatedAt: ts,
              });
            }
          }
          await this.database.timelineEvents.put(
            timelineEventRecordSchema.parse({
              clientId: generateUuid(),
              workspaceId: record.workspaceId,
              assetId: record.clientId,
              propertyId: record.propertyId,
              type: 'created',
              occurredAt: ts,
              title: `Added ${record.name}`,
              detail: { verified: record.verified, ocrStatus: record.ocrStatus },
              refType: 'asset',
              refId: record.clientId,
              system: true,
            })
          );
        }
      );
      return record;
    } catch (e) {
      wrapStorageError(e);
    }
  }

  async updateAsset(
    workspaceId: string,
    clientId: string,
    patch: Partial<AssetRecord>
  ): Promise<AssetRecord> {
    const current = await this.database.assets.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Asset not found');
    }
    const ts = nowIso();
    const locationChanged =
      (patch.propertyId !== undefined && patch.propertyId !== current.propertyId) ||
      (patch.locationId !== undefined && patch.locationId !== current.locationId);

    const nextHistory = locationChanged
      ? [
          ...current.locationHistory.slice(-49),
          {
            fromPropertyId: current.propertyId,
            fromLocationId: current.locationId,
            toPropertyId: patch.propertyId !== undefined ? patch.propertyId : current.propertyId,
            toLocationId: patch.locationId !== undefined ? patch.locationId : current.locationId,
            movedAt: ts,
            movedByLabel: patch.custodianLabel ?? current.custodianLabel ?? 'Owner',
          },
        ]
      : current.locationHistory;

    const updated = assetRecordSchema.parse({
      ...current,
      ...patch,
      clientId: current.clientId,
      workspaceId: current.workspaceId,
      locationHistory: nextHistory,
      version: current.version + 1,
      updatedAt: ts,
    });

    await this.database.transaction(
      'rw',
      [this.database.assets, this.database.timelineEvents],
      async () => {
        await this.database.assets.put(updated);
        if (locationChanged) {
          await this.database.timelineEvents.put(
            timelineEventRecordSchema.parse({
              clientId: generateUuid(),
              workspaceId,
              assetId: clientId,
              propertyId: updated.propertyId,
              type: 'moved',
              occurredAt: ts,
              title: 'Location updated',
              refType: 'asset',
              refId: clientId,
              system: true,
            })
          );
        }
        if (patch.lifecycleState && patch.lifecycleState !== current.lifecycleState) {
          await this.database.timelineEvents.put(
            timelineEventRecordSchema.parse({
              clientId: generateUuid(),
              workspaceId,
              assetId: clientId,
              propertyId: updated.propertyId,
              type: 'lifecycle-changed',
              occurredAt: ts,
              title: `Lifecycle marked ${patch.lifecycleState}`,
              refType: 'asset',
              refId: clientId,
              system: true,
            })
          );
        }
      }
    );

    return updated;
  }

  /**
   * Unlinks this asset from any shared documents & purchase line items.
   * Only deletes a Document + its Blobs if zero active assets, purchases, properties, or service logs reference it.
   */
  async deleteAsset(workspaceId: string, clientId: string): Promise<void> {
    const current = await this.database.assets.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Asset not found');
    }
    const ts = nowIso();
    await this.database.transaction(
      'rw',
      [
        this.database.assets,
        this.database.documents,
        this.database.documentBlobs,
        this.database.purchases,
        this.database.coverages,
        this.database.maintenancePlans,
        this.database.serviceLogs,
        this.database.auditLogs,
      ],
      async () => {
        await this.database.assets.put({ ...current, deletedAt: ts, updatedAt: ts });

        // Soft-delete asset coverages & asset-only plans
        const covs = await this.database.coverages.where('assetId').equals(clientId).toArray();
        for (const cov of covs) {
          if (!cov.deletedAt) {
            await this.database.coverages.put({ ...cov, deletedAt: ts, updatedAt: ts });
          }
        }
        const plans = await this.database.maintenancePlans.where('assetId').equals(clientId).toArray();
        for (const p of plans) {
          if (!p.deletedAt) {
            await this.database.maintenancePlans.put({ ...p, active: false, deletedAt: ts, updatedAt: ts });
          }
        }

        // Unlink from purchases lineItems (preserving historical Purchase record!)
        if (current.purchaseId) {
          const purchase = await this.database.purchases.get(current.purchaseId);
          if (purchase && !purchase.deletedAt) {
            const updatedLines = purchase.lineItems.map((li) => ({
              ...li,
              linkedAssetIds: li.linkedAssetIds.filter((id) => id !== clientId),
            }));
            await this.database.purchases.put({
              ...purchase,
              lineItems: updatedLines,
              updatedAt: ts,
            });
          }
        }

        // Unlink from shared Documents and delete ONLY orphaned documents
        const linkedDocs = await this.database.documents.where('assetIds').equals(clientId).toArray();
        const activeLogs = (await this.database.serviceLogs.where('workspaceId').equals(workspaceId).toArray())
          .filter((l) => !l.deletedAt);

        for (const doc of linkedDocs) {
          if (doc.deletedAt) continue;
          const remainingAssets = doc.assetIds.filter((id) => id !== clientId);
          const referencedByLogs = activeLogs.some((l) => l.documentIds.includes(doc.clientId));
          const hasOtherRefs =
            remainingAssets.length > 0 ||
            doc.purchaseIds.length > 0 ||
            doc.propertyIds.length > 0 ||
            referencedByLogs;

          const auditEntry = {
            at: ts,
            action: 'unlinked' as const,
            actor: 'user',
            detail: `Unlinked deleted asset ${current.name}`,
          };

          await this.database.auditLogs.put(
            auditLogRecordSchema.parse({
              clientId: generateUuid(),
              workspaceId,
              entityType: 'document',
              entityId: doc.clientId,
              ...auditEntry,
            })
          );

          if (hasOtherRefs) {
            await this.database.documents.put({
              ...doc,
              assetIds: remainingAssets,
              auditRecent: [...doc.auditRecent.slice(-49), auditEntry],
              updatedAt: ts,
            });
          } else {
            await this.database.documents.put({
              ...doc,
              assetIds: [],
              status: 'deleted',
              deletedAt: ts,
              auditRecent: [...doc.auditRecent.slice(-49), { at: ts, action: 'deleted', actor: 'user' }],
              updatedAt: ts,
            });
            await this.database.documentBlobs.delete(doc.clientId);
          }
        }
      }
    );
  }

  // ---- Planned Purchases ----
  async listPlannedPurchases(workspaceId: string): Promise<PlannedPurchaseRecord[]> {
    const rows = await this.database.plannedPurchases
      .where('workspaceId')
      .equals(workspaceId)
      .toArray();
    return rows.filter((r) => !r.deletedAt).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createPlannedPurchase(
    input: Omit<PlannedPurchaseRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'convertedAssetId'> & {
      clientId?: string;
    }
  ): Promise<PlannedPurchaseRecord> {
    const ts = nowIso();
    const record = plannedPurchaseRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      convertedAssetId: null,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    await this.database.plannedPurchases.put(record);
    return record;
  }

  async updatePlannedPurchase(
    workspaceId: string,
    clientId: string,
    patch: Partial<PlannedPurchaseRecord>
  ): Promise<PlannedPurchaseRecord> {
    const current = await this.database.plannedPurchases.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Planned purchase not found');
    }
    const updated = plannedPurchaseRecordSchema.parse({
      ...current,
      ...patch,
      updatedAt: nowIso(),
    });
    await this.database.plannedPurchases.put(updated);
    return updated;
  }

  async deletePlannedPurchase(workspaceId: string, clientId: string): Promise<void> {
    const current = await this.database.plannedPurchases.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Planned purchase not found');
    }
    const ts = nowIso();
    await this.database.plannedPurchases.put({ ...current, deletedAt: ts, updatedAt: ts });
  }

  // ---- Purchases ----
  async listPurchases(workspaceId: string): Promise<PurchaseRecord[]> {
    const rows = await this.database.purchases.where('workspaceId').equals(workspaceId).toArray();
    return rows.filter((r) => !r.deletedAt).sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
  }

  async getPurchase(workspaceId: string, clientId: string): Promise<PurchaseRecord | null> {
    const p = await this.database.purchases.get(clientId);
    if (!p || p.workspaceId !== workspaceId || p.deletedAt) return null;
    return p;
  }

  async createPurchase(
    input: Omit<PurchaseRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'version'> & {
      clientId?: string;
    }
  ): Promise<PurchaseRecord> {
    const ts = nowIso();
    const record = purchaseRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      version: 1,
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    await this.database.transaction(
      'rw',
      [this.database.purchases, this.database.documents],
      async () => {
        await this.database.purchases.put(record);
        for (const docId of new Set(record.documentIds)) {
          const doc = await this.database.documents.get(docId);
          if (doc && !doc.deletedAt && !doc.purchaseIds.includes(record.clientId)) {
            await this.database.documents.put({
              ...doc,
              purchaseIds: [...doc.purchaseIds, record.clientId],
              updatedAt: ts,
            });
          }
        }
      }
    );
    return record;
  }

  async updatePurchase(
    workspaceId: string,
    clientId: string,
    patch: Partial<PurchaseRecord>
  ): Promise<PurchaseRecord> {
    const current = await this.getPurchase(workspaceId, clientId);
    if (!current) throw new NotFoundError('Purchase not found');
    const updated = purchaseRecordSchema.parse({
      ...current,
      ...patch,
      version: current.version + 1,
      updatedAt: nowIso(),
    });
    await this.database.purchases.put(updated);
    return updated;
  }

  // ---- Documents & Blobs ----
  async listDocuments(workspaceId: string): Promise<DocumentRecord[]> {
    const rows = await this.database.documents.where('workspaceId').equals(workspaceId).toArray();
    return rows.filter((d) => !d.deletedAt).sort((a, b) => b.ingestedAt.localeCompare(a.ingestedAt));
  }

  async getDocument(workspaceId: string, clientId: string): Promise<DocumentRecord | null> {
    const doc = await this.database.documents.get(clientId);
    if (!doc || doc.workspaceId !== workspaceId || doc.deletedAt) return null;
    return doc;
  }

  async getDocumentBlobs(documentClientId: string): Promise<DocumentBlobRow | null> {
    const row = await this.database.documentBlobs.get(documentClientId);
    return row ?? null;
  }

  async createDocument(input: CreateDocumentInput): Promise<DocumentRecord> {
    const ts = nowIso();
    const clientId = input.clientId ?? generateUuid();
    const hash = input.sha256 ?? (await sha256Blob(input.originalBlob));

    const ingestedAudit = {
      at: ts,
      action: 'ingested' as const,
      actor: 'user',
      detail: `${input.originalFilename} (${input.originalBlob.size} bytes)`,
    };

    const record = documentRecordSchema.parse({
      clientId,
      workspaceId: input.workspaceId,
      assetIds: input.assetIds ?? [],
      purchaseIds: input.purchaseIds ?? [],
      propertyIds: input.propertyIds ?? [],
      documentType: input.documentType,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      sizeBytes: input.originalBlob.size,
      sha256: hash,
      storageBackend: 'indexeddb',
      hasPreview: Boolean(input.previewBlob),
      hasThumbnail: Boolean(input.thumbnailBlob),
      ingestedAt: ts,
      status: 'active',
      supersedesId: input.supersedesId ?? null,
      extraction: input.extraction ?? { ocrStatus: 'none' },
      integrity: { status: 'unchecked' },
      authenticity: { status: 'not-verified' },
      auditRecent: [
        {
          at: ts,
          action: 'ingested',
          actor: 'user',
          detail: ingestedAudit.detail,
        },
      ],
      syncState: 'local',
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });

    try {
      await this.database.transaction(
        'rw',
        [this.database.documents, this.database.documentBlobs, this.database.auditLogs],
        async () => {
          await this.database.documentBlobs.put({
            documentClientId: clientId,
            originalBlob: input.originalBlob,
            previewBlob: input.previewBlob,
            thumbnailBlob: input.thumbnailBlob,
          });
          await this.database.documents.put(record);
          await this.database.auditLogs.put(
            auditLogRecordSchema.parse({
              clientId: generateUuid(),
              workspaceId: input.workspaceId,
              entityType: 'document',
              entityId: clientId,
              at: ts,
              action: 'ingested',
              actor: 'user',
              detail: ingestedAudit.detail,
            })
          );
          if (input.supersedesId) {
            const oldDoc = await this.database.documents.get(input.supersedesId);
            if (oldDoc && !oldDoc.deletedAt) {
              await this.database.documents.put({
                ...oldDoc,
                status: 'superseded',
                auditRecent: [
                  ...oldDoc.auditRecent.slice(-49),
                  { at: ts, action: 'superseded', actor: 'user', detail: `Replaced by ${clientId}` },
                ],
                updatedAt: ts,
              });
            }
          }
        }
      );
      return record;
    } catch (e) {
      wrapStorageError(e);
    }
  }

  async verifyDocumentIntegrity(workspaceId: string, clientId: string): Promise<DocumentRecord> {
    const doc = await this.getDocument(workspaceId, clientId);
    if (!doc) throw new NotFoundError('Document not found');
    const blobs = await this.getDocumentBlobs(clientId);
    const ts = nowIso();

    let status: DocumentRecord['integrity']['status'] = 'file-missing';
    let lastComputedSha256: string | undefined;
    let action: 'integrity-verified' | 'integrity-mismatch' | 'integrity-file-missing' =
      'integrity-file-missing';

    if (blobs?.originalBlob) {
      lastComputedSha256 = await sha256Blob(blobs.originalBlob);
      if (lastComputedSha256 === doc.sha256) {
        status = 'verified';
        action = 'integrity-verified';
      } else {
        status = 'mismatch';
        action = 'integrity-mismatch';
      }
    }

    const auditEntry = {
      at: ts,
      action,
      actor: 'user',
      detail: lastComputedSha256 ? `Computed ${lastComputedSha256.slice(0, 12)}...` : 'Blob missing',
    };

    const updated = documentRecordSchema.parse({
      ...doc,
      integrity: {
        status,
        lastCheckedAt: ts,
        lastComputedSha256,
      },
      auditRecent: [...doc.auditRecent.slice(-49), auditEntry],
      updatedAt: ts,
    });

    await this.database.transaction('rw', [this.database.documents, this.database.auditLogs], async () => {
      await this.database.documents.put(updated);
      await this.database.auditLogs.put(
        auditLogRecordSchema.parse({
          clientId: generateUuid(),
          workspaceId,
          entityType: 'document',
          entityId: clientId,
          ...auditEntry,
        })
      );
    });

    return updated;
  }

  async clearDocumentExtractedText(workspaceId: string, clientId: string): Promise<DocumentRecord> {
    const doc = await this.getDocument(workspaceId, clientId);
    if (!doc) throw new NotFoundError('Document not found');
    const ts = nowIso();
    const auditEntry = {
      at: ts,
      action: 'raw-text-cleared' as const,
      actor: 'user',
      detail: 'Extracted search text cleared; original file preserved',
    };

    const updated = documentRecordSchema.parse({
      ...doc,
      extraction: {
        ...doc.extraction,
        rawText: null,
        rawTextClearedAt: ts,
      },
      auditRecent: [...doc.auditRecent.slice(-49), auditEntry],
      updatedAt: ts,
    });

    await this.database.transaction('rw', [this.database.documents, this.database.auditLogs], async () => {
      await this.database.documents.put(updated);
      await this.database.auditLogs.put(
        auditLogRecordSchema.parse({
          clientId: generateUuid(),
          workspaceId,
          entityType: 'document',
          entityId: clientId,
          ...auditEntry,
        })
      );
    });

    return updated;
  }

  async updateDocumentLinks(
    workspaceId: string,
    clientId: string,
    links: { assetIds?: string[]; purchaseIds?: string[]; propertyIds?: string[] }
  ): Promise<DocumentRecord> {
    const doc = await this.getDocument(workspaceId, clientId);
    if (!doc) throw new NotFoundError('Document not found');
    const ts = nowIso();
    const auditEntry = { at: ts, action: 'linked' as const, actor: 'user', detail: 'Updated links' };
    const updated = documentRecordSchema.parse({
      ...doc,
      assetIds: links.assetIds ?? doc.assetIds,
      purchaseIds: links.purchaseIds ?? doc.purchaseIds,
      propertyIds: links.propertyIds ?? doc.propertyIds,
      auditRecent: [...doc.auditRecent.slice(-49), auditEntry],
      updatedAt: ts,
    });
    await this.database.documents.put(updated);
    return updated;
  }

  async deleteDocument(workspaceId: string, clientId: string): Promise<void> {
    const doc = await this.getDocument(workspaceId, clientId);
    if (!doc) throw new NotFoundError('Document not found');
    const ts = nowIso();
    await this.database.transaction(
      'rw',
      [this.database.documents, this.database.documentBlobs, this.database.assets, this.database.auditLogs],
      async () => {
        await this.database.documents.put({
          ...doc,
          status: 'deleted',
          deletedAt: ts,
          auditRecent: [...doc.auditRecent.slice(-49), { at: ts, action: 'deleted', actor: 'user' }],
          updatedAt: ts,
        });
        await this.database.documentBlobs.delete(clientId);
        // Clear primary/photo pointers on referencing assets
        for (const assetId of doc.assetIds) {
          const asset = await this.database.assets.get(assetId);
          if (asset && !asset.deletedAt) {
            await this.database.assets.put({
              ...asset,
              primaryDocumentId: asset.primaryDocumentId === clientId ? null : asset.primaryDocumentId,
              photoDocumentId: asset.photoDocumentId === clientId ? null : asset.photoDocumentId,
              updatedAt: ts,
            });
          }
        }
      }
    );
  }

  // ---- Coverages ----
  async listCoverages(workspaceId: string, assetId?: string): Promise<CoverageRecord[]> {
    const rows = assetId
      ? await this.database.coverages.where('assetId').equals(assetId).toArray()
      : await this.database.coverages.where('workspaceId').equals(workspaceId).toArray();
    return rows.filter((c) => c.workspaceId === workspaceId && !c.deletedAt);
  }

  async createCoverage(
    input: Omit<CoverageRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<CoverageRecord> {
    const ts = nowIso();
    const record = coverageRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    await this.database.transaction('rw', [this.database.coverages, this.database.timelineEvents], async () => {
      await this.database.coverages.put(record);
      await this.database.timelineEvents.put(
        timelineEventRecordSchema.parse({
          clientId: generateUuid(),
          workspaceId: record.workspaceId,
          assetId: record.assetId,
          type: 'coverage-added',
          occurredAt: ts,
          title: `Added ${record.kind.replace('-', ' ')}`,
          refType: 'coverage',
          refId: record.clientId,
          system: true,
        })
      );
    });
    return record;
  }

  async deleteCoverage(workspaceId: string, clientId: string): Promise<void> {
    const current = await this.database.coverages.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Coverage not found');
    }
    const ts = nowIso();
    await this.database.coverages.put({ ...current, deletedAt: ts, updatedAt: ts });
  }

  // ---- Maintenance Plans & Service Logs (Asset-level AND Property-level) ----
  async listMaintenancePlans(workspaceId: string): Promise<MaintenancePlanRecord[]> {
    const rows = await this.database.maintenancePlans
      .where('workspaceId')
      .equals(workspaceId)
      .toArray();
    return rows
      .filter((p) => !p.deletedAt)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  }

  async createMaintenancePlan(
    input: Omit<MaintenancePlanRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<MaintenancePlanRecord> {
    const ts = nowIso();
    const record = maintenancePlanRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
    await this.database.maintenancePlans.put(record);
    return record;
  }

  async deleteMaintenancePlan(workspaceId: string, clientId: string): Promise<void> {
    const current = await this.database.maintenancePlans.get(clientId);
    if (!current || current.workspaceId !== workspaceId || current.deletedAt) {
      throw new NotFoundError('Maintenance plan not found');
    }
    const ts = nowIso();
    await this.database.maintenancePlans.put({ ...current, active: false, deletedAt: ts, updatedAt: ts });
  }

  async listServiceLogs(workspaceId: string): Promise<ServiceLogRecord[]> {
    const rows = await this.database.serviceLogs.where('workspaceId').equals(workspaceId).toArray();
    return rows
      .filter((s) => !s.deletedAt)
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
  }

  async createServiceLog(
    input: Omit<ServiceLogRecord, 'clientId' | 'createdAt' | 'updatedAt' | 'deletedAt'> & {
      clientId?: string;
    }
  ): Promise<ServiceLogRecord> {
    const ts = nowIso();
    const record = serviceLogRecordSchema.parse({
      ...input,
      clientId: input.clientId ?? generateUuid(),
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });

    await this.database.transaction(
      'rw',
      [this.database.serviceLogs, this.database.maintenancePlans, this.database.timelineEvents],
      async () => {
        await this.database.serviceLogs.put(record);

        if (record.maintenancePlanId) {
          const plan = await this.database.maintenancePlans.get(record.maintenancePlanId);
          if (plan && !plan.deletedAt) {
            const nextDueDate =
              plan.kind === 'recurring' && plan.intervalMonths
                ? addMonths(record.serviceDate, plan.intervalMonths)
                : plan.nextDueDate;
            await this.database.maintenancePlans.put({
              ...plan,
              lastCompletedDate: record.serviceDate,
              nextDueDate,
              active: plan.kind === 'recurring',
              updatedAt: ts,
            });
          }
        }

        await this.database.timelineEvents.put(
          timelineEventRecordSchema.parse({
            clientId: generateUuid(),
            workspaceId: record.workspaceId,
            assetId: record.assetId,
            propertyId: record.propertyId,
            type: record.type,
            occurredAt: ts,
            title: record.description.slice(0, 80),
            detail: { costMinor: record.costMinor, currency: record.currency },
            refType: 'service-log',
            refId: record.clientId,
            system: true,
          })
        );
      }
    );

    return record;
  }

  // ---- Timeline & Audit Logs ----
  async listTimelineEvents(workspaceId: string, assetId?: string): Promise<TimelineEventRecord[]> {
    const rows = assetId
      ? await this.database.timelineEvents.where('assetId').equals(assetId).toArray()
      : await this.database.timelineEvents.where('workspaceId').equals(workspaceId).toArray();
    return rows
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  }

  async listAuditLogs(workspaceId: string, entityId?: string): Promise<AuditLogRecord[]> {
    const rows = entityId
      ? await this.database.auditLogs.where('entityId').equals(entityId).toArray()
      : await this.database.auditLogs.where('workspaceId').equals(workspaceId).toArray();
    return rows
      .filter((e) => e.workspaceId === workspaceId)
      .sort((a, b) => b.at.localeCompare(a.at));
  }

  // ---- Global Search ----
  async searchWorkspace(
    workspaceId: string,
    rawQuery: string,
    options?: { includePrivate?: boolean }
  ): Promise<GlobalSearchResult> {
    const q = rawQuery.trim().toLowerCase();
    const includePrivate = options?.includePrivate ?? true;

    const [assets, properties, locations, purchases, documents, serviceLogs] = await Promise.all([
      this.database.assets.where('workspaceId').equals(workspaceId).toArray(),
      this.database.properties.where('workspaceId').equals(workspaceId).toArray(),
      this.database.locations.where('workspaceId').equals(workspaceId).toArray(),
      this.database.purchases.where('workspaceId').equals(workspaceId).toArray(),
      this.database.documents.where('workspaceId').equals(workspaceId).toArray(),
      this.database.serviceLogs.where('workspaceId').equals(workspaceId).toArray(),
    ]);

    const visibleAssets = assets.filter(
      (a) => !a.deletedAt && (includePrivate || a.visibility !== 'private')
    );
    const privateAssetIds = new Set(
      assets.filter((a) => !a.deletedAt && a.visibility === 'private').map((a) => a.clientId)
    );
    const visibleAssetIds = new Set(visibleAssets.map((a) => a.clientId));

    if (!q) {
      return {
        assets: visibleAssets,
        properties: properties.filter((p) => !p.deletedAt),
        locations: locations.filter((l) => !l.deletedAt),
        purchases: purchases.filter((p) => !p.deletedAt),
        documents: documents.filter((d) => !d.deletedAt),
        serviceLogs: serviceLogs.filter((s) => !s.deletedAt),
      };
    }

    const matchingDocs = documents.filter((d) => {
      if (d.deletedAt) return false;
      // Privacy guard: exclude documents attached exclusively or partially to hidden private assets
      if (!includePrivate && d.assetIds.some((id) => privateAssetIds.has(id))) {
        return false;
      }
      return (
        d.originalFilename.toLowerCase().includes(q) ||
        (d.extraction.rawText ?? '').toLowerCase().includes(q) ||
        d.documentType.toLowerCase().includes(q)
      );
    });
    const docMatchingAssetIds = new Set(matchingDocs.flatMap((d) => d.assetIds));

    return {
      assets: visibleAssets.filter(
        (a) =>
          a.name.toLowerCase().includes(q) ||
          (a.brand ?? '').toLowerCase().includes(q) ||
          (a.model ?? '').toLowerCase().includes(q) ||
          (a.serialNumber ?? '').toLowerCase().includes(q) ||
          (a.notes ?? '').toLowerCase().includes(q) ||
          a.tags.some((t) => t.toLowerCase().includes(q)) ||
          docMatchingAssetIds.has(a.clientId)
      ),
      properties: properties.filter(
        (p) =>
          !p.deletedAt &&
          (p.name.toLowerCase().includes(q) || (p.address ?? '').toLowerCase().includes(q))
      ),
      locations: locations.filter((l) => !l.deletedAt && l.name.toLowerCase().includes(q)),
      purchases: purchases.filter((p) => {
        if (p.deletedAt) return false;
        if (
          !includePrivate &&
          p.lineItems.some((li) => li.linkedAssetIds.some((id) => privateAssetIds.has(id)))
        ) {
          return false;
        }
        return (
          (p.sellerName ?? '').toLowerCase().includes(q) ||
          (p.invoiceNumber ?? '').toLowerCase().includes(q) ||
          p.lineItems.some((li) => li.description.toLowerCase().includes(q))
        );
      }),
      documents: matchingDocs,
      serviceLogs: serviceLogs.filter((s) => {
        if (s.deletedAt) return false;
        if (!includePrivate && s.assetId && !visibleAssetIds.has(s.assetId)) return false;
        return (
          s.description.toLowerCase().includes(q) ||
          (s.provider ?? '').toLowerCase().includes(q)
        );
      }),
    };
  }

  async clearAllLocalData(): Promise<void> {
    await this.database.transaction('rw', this.database.tables, async () => {
      for (const table of this.database.tables) {
        await table.clear();
      }
    });
  }
}

export const localStore = new LocalDataStore();
