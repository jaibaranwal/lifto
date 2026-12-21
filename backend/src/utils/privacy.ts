import { Types } from 'mongoose';
import { evaluateAssetHealth, type HealthEvaluationResult } from '@lifto/shared';
import {
  AssetModel,
  CoverageModel,
  DocumentModel,
  MaintenancePlanModel,
  WorkspaceModel,
  type IAsset,
} from '../models/index.js';
import { NotFoundError } from './errors.js';

export async function getHiddenPrivateAssetIdSet(
  workspaceId: string,
  viewerUserId: Types.ObjectId
): Promise<Set<string>> {
  const hiddenAssets = await AssetModel.find(
    {
      workspaceId,
      deletedAt: null,
      visibility: 'private',
      createdByUserId: { $ne: viewerUserId },
    },
    { clientId: 1 }
  ).lean();

  return new Set(hiddenAssets.map((a) => a.clientId));
}

export async function assertAssetAccessible(
  workspaceId: string,
  assetClientId: string,
  viewerUserId: Types.ObjectId
): Promise<IAsset> {
  const asset = await AssetModel.findOne({
    workspaceId,
    clientId: assetClientId,
    deletedAt: null,
  });
  if (!asset) {
    throw new NotFoundError('Asset not found');
  }
  if (asset.visibility === 'private' && !asset.createdByUserId.equals(viewerUserId)) {
    throw new NotFoundError('Asset not found');
  }
  return asset;
}

export async function recomputeAndPersistAssetHealth(
  workspaceId: string,
  assetClientId: string
): Promise<HealthEvaluationResult | null> {
  const [workspace, asset] = await Promise.all([
    WorkspaceModel.findOne({ clientId: workspaceId, deletedAt: null }),
    AssetModel.findOne({ workspaceId, clientId: assetClientId, deletedAt: null }),
  ]);
  if (!workspace || !asset) return null;

  const [coverages, plans, primaryDocument] = await Promise.all([
    CoverageModel.find({ workspaceId, assetId: assetClientId, deletedAt: null }).lean(),
    MaintenancePlanModel.find({ workspaceId, assetId: assetClientId, deletedAt: null }).lean(),
    asset.primaryDocumentId
      ? DocumentModel.findOne({
          workspaceId,
          clientId: asset.primaryDocumentId,
          deletedAt: null,
          uploadState: 'active',
        }).lean()
      : Promise.resolve(null),
  ]);

  const result = evaluateAssetHealth({
    asset: {
      lifecycleState: asset.lifecycleState,
      verified: asset.verified,
      ocrStatus: asset.ocrStatus,
      primaryDocumentId: asset.primaryDocumentId,
      noWarrantyExpected: asset.noWarrantyExpected,
      noDocumentExpected: asset.noDocumentExpected,
    },
    coverages: coverages.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      deletedAt: null,
    })),
    maintenancePlans: plans.map((p) => ({
      ...p,
      assignedMemberLabel: p.assignedMemberLabel,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      deletedAt: null,
    })),
    primaryDocument: primaryDocument
      ? {
          clientId: primaryDocument.clientId,
          workspaceId: primaryDocument.workspaceId,
          assetIds: primaryDocument.assetIds,
          purchaseIds: primaryDocument.purchaseIds,
          propertyIds: primaryDocument.propertyIds,
          documentType: primaryDocument.documentType,
          originalFilename: primaryDocument.originalFilename,
          mimeType: primaryDocument.mimeType,
          sizeBytes: primaryDocument.sizeBytes,
          sha256: primaryDocument.sha256,
          storageBackend: primaryDocument.storageBackend,
          hasPreview: Boolean(primaryDocument.previewKey),
          hasThumbnail: Boolean(primaryDocument.thumbnailKey),
          ingestedAt: primaryDocument.ingestedAt.toISOString(),
          status: 'active',
          supersedesId: primaryDocument.supersedesId,
          extraction: {
            ocrStatus: primaryDocument.extraction.ocrStatus,
            ocrProvider: primaryDocument.extraction.ocrProvider,
            ocrConfidence: primaryDocument.extraction.ocrConfidence,
            extractedAt: primaryDocument.extraction.extractedAt?.toISOString(),
            rawText: primaryDocument.extraction.rawText,
            rawTextTruncated: primaryDocument.extraction.rawTextTruncated,
            rawTextClearedAt: primaryDocument.extraction.rawTextClearedAt?.toISOString() ?? null,
          },
          integrity: {
            status: primaryDocument.integrity.status,
            lastCheckedAt: primaryDocument.integrity.lastCheckedAt?.toISOString(),
            lastComputedSha256: primaryDocument.integrity.lastComputedSha256,
          },
          authenticity: {
            status: primaryDocument.authenticity.status,
            method: primaryDocument.authenticity.method,
            checkedAt: primaryDocument.authenticity.checkedAt?.toISOString(),
            reference: primaryDocument.authenticity.reference,
          },
          auditRecent: [],
          syncState: 'synced',
          createdAt: primaryDocument.createdAt.toISOString(),
          updatedAt: primaryDocument.updatedAt.toISOString(),
          deletedAt: null,
        }
      : null,
    thresholds: workspace.settings.health,
    timeZone: workspace.timezone,
    mode: 'cloud',
  });

  await AssetModel.updateOne(
    { _id: asset._id },
    {
      $set: {
        healthSnapshot: {
          warranty: result.warranty,
          service: result.service,
          integrity: result.integrity,
          attention: result.attention,
          primaryReasonCode: result.primaryReasonCode,
          primaryReason: result.primaryReason,
          computedForDate: result.computedForDate,
          computedAt: new Date(result.computedAt),
        },
      },
    }
  );

  return result;
}
