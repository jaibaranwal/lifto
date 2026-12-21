import { UserModel } from './User.js';
import {
  SubscriptionEntitlementModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
} from './Workspace.js';
import { LocationModel, PropertyModel } from './PropertyLocation.js';
import {
  AssetModel,
  PlannedPurchaseModel,
  PurchaseModel,
} from './AssetPlannedPurchase.js';
import { DocumentModel } from './Document.js';
import {
  AuditLogModel,
  CoverageModel,
  MaintenancePlanModel,
  ServiceLogModel,
  TimelineEventModel,
} from './Lifecycle.js';
import {
  AIUsageLedgerModel,
  OutboxJobModel,
  QRPassportModel,
  ReminderLogModel,
  StorageUsageModel,
} from './Operations.js';

export * from './User.js';
export * from './Workspace.js';
export * from './PropertyLocation.js';
export * from './AssetPlannedPurchase.js';
export * from './Document.js';
export * from './Lifecycle.js';
export * from './Operations.js';

export const ALL_MODELS = [
  UserModel,
  WorkspaceModel,
  WorkspaceMembershipModel,
  SubscriptionEntitlementModel,
  PropertyModel,
  LocationModel,
  AssetModel,
  PlannedPurchaseModel,
  PurchaseModel,
  DocumentModel,
  CoverageModel,
  MaintenancePlanModel,
  ServiceLogModel,
  TimelineEventModel,
  AuditLogModel,
  ReminderLogModel,
  QRPassportModel,
  AIUsageLedgerModel,
  OutboxJobModel,
  StorageUsageModel,
] as const;

export async function ensureAllIndexes(): Promise<void> {
  // Run sequentially to avoid bursting 19 concurrent index commands on M0 free clusters.
  for (const model of ALL_MODELS) {
    await model.createIndexes();
  }
}
