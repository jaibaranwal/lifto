import Dexie, { type Table } from 'dexie';
import type {
  AssetRecord,
  AuditLogRecord,
  CoverageRecord,
  DocumentRecord,
  LocationRecord,
  MaintenancePlanRecord,
  PlannedPurchaseRecord,
  PropertyRecord,
  PurchaseRecord,
  ServiceLogRecord,
  TimelineEventRecord,
  WorkspaceRecord,
} from '@lifto/shared';

export interface DocumentBlobRow {
  documentClientId: string;
  originalBlob: Blob;
  previewBlob?: Blob;
  thumbnailBlob?: Blob;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export class LiftoDexieDb extends Dexie {
  workspaces!: Table<WorkspaceRecord, string>;
  properties!: Table<PropertyRecord, string>;
  locations!: Table<LocationRecord, string>;
  assets!: Table<AssetRecord, string>;
  plannedPurchases!: Table<PlannedPurchaseRecord, string>;
  purchases!: Table<PurchaseRecord, string>;
  documents!: Table<DocumentRecord, string>;
  documentBlobs!: Table<DocumentBlobRow, string>;
  coverages!: Table<CoverageRecord, string>;
  maintenancePlans!: Table<MaintenancePlanRecord, string>;
  serviceLogs!: Table<ServiceLogRecord, string>;
  timelineEvents!: Table<TimelineEventRecord, string>;
  auditLogs!: Table<AuditLogRecord, string>;
  meta!: Table<MetaRow, string>;

  constructor(name = 'lifto_local_v1') {
    super(name);
    this.version(1).stores({
      workspaces: 'clientId, deletedAt, updatedAt',
      properties: 'clientId, workspaceId, deletedAt, [workspaceId+deletedAt]',
      locations: 'clientId, workspaceId, propertyId, parentLocationId, deletedAt',
      assets:
        'clientId, workspaceId, propertyId, locationId, purchaseId, category, lifecycleState, acquisitionDate, deletedAt, updatedAt',
      plannedPurchases: 'clientId, workspaceId, targetPropertyId, status, priority, deletedAt',
      purchases: 'clientId, workspaceId, purchaseDate, deletedAt',
      documents:
        'clientId, workspaceId, *assetIds, *purchaseIds, *propertyIds, sha256, documentType, status, deletedAt',
      documentBlobs: 'documentClientId',
      coverages: 'clientId, workspaceId, assetId, kind, endDate, deletedAt',
      maintenancePlans: 'clientId, workspaceId, assetId, propertyId, nextDueDate, active, deletedAt',
      serviceLogs: 'clientId, workspaceId, assetId, propertyId, maintenancePlanId, serviceDate, deletedAt',
      timelineEvents: 'clientId, workspaceId, assetId, propertyId, occurredAt',
      auditLogs: 'clientId, workspaceId, entityType, entityId, at',
      meta: 'key',
    });
  }
}

export const db = new LiftoDexieDb();
