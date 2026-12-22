import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  ASSET_CATEGORIES,
  ASSET_LIFECYCLE_STATES,
  calendarDateSchema,
  currencySchema,
  minorUnitsSchema,
  plannedPurchaseRecordSchema,
  purchaseLineItemSchema,
  uuidSchema,
} from '@lifto/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireWorkspaceRole } from '../../middleware/workspaceAuth.js';
import {
  AssetModel,
  AuditLogModel,
  CoverageModel,
  DocumentModel,
  MaintenancePlanModel,
  PlannedPurchaseModel,
  PurchaseModel,
  TimelineEventModel,
} from '../../models/index.js';
import { createStorageProvider, type StorageProvider } from '../../providers/storage/StorageProvider.js';
import { escapeRegex } from '../../utils/crypto.js';
import { asyncHandler, BadRequestError, ConflictError, NotFoundError } from '../../utils/errors.js';
import {
  assertAssetAccessible,
  getHiddenPrivateAssetIdSet,
  recomputeAndPersistAssetHealth,
} from '../../utils/privacy.js';

const createAssetSchema = z.object({
  clientId: uuidSchema.optional(),
  visibility: z.enum(['workspace', 'private']).default('workspace'),
  custodianLabel: z.string().trim().max(80).optional(),
  propertyId: uuidSchema.nullable().default(null),
  locationId: uuidSchema.nullable().default(null),
  purchaseId: uuidSchema.nullable().default(null),
  purchaseLineItemId: z.string().nullable().default(null),
  name: z.string().trim().min(1).max(120),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  serialNumber: z.string().trim().max(80).optional(),
  barcode: z.string().trim().max(80).optional(),
  category: z.enum(ASSET_CATEGORIES),
  lifecycleState: z.enum(ASSET_LIFECYCLE_STATES).default('owned'),
  acquisitionDate: calendarDateSchema,
  purchasePriceMinor: minorUnitsSchema.optional(),
  currency: currencySchema.default('INR'),
  noWarrantyExpected: z.boolean().default(false),
  noDocumentExpected: z.boolean().default(false),
  primaryDocumentId: uuidSchema.nullable().default(null),
  photoDocumentId: uuidSchema.nullable().default(null),
  ocrStatus: z.enum(['none', 'pending', 'succeeded', 'failed', 'skipped']).default('none'),
  ocrConfidence: z.number().min(0).max(1).optional(),
  verified: z.boolean().default(false),
  verifiedAt: z.string().nullable().default(null),
  editedAfterOcr: z.array(z.string()).default([]),
  tags: z.array(z.string().trim().max(32)).max(10).default([]),
  notes: z.string().max(2000).optional(),
});

const patchAssetSchema = createAssetSchema.partial().extend({
  version: z.number().int().min(1).optional(),
});

const createPurchaseSchema = z.object({
  clientId: uuidSchema.optional(),
  sellerName: z.string().trim().max(120).optional(),
  sellerTaxId: z.string().trim().max(40).optional(),
  invoiceNumber: z.string().trim().max(60).optional(),
  purchaseDate: calendarDateSchema,
  subtotalMinor: minorUnitsSchema.optional(),
  taxAmountMinor: minorUnitsSchema.optional(),
  totalAmountMinor: minorUnitsSchema.optional(),
  currency: currencySchema.default('INR'),
  paymentMethodHint: z.string().trim().max(60).optional(),
  documentIds: z.array(uuidSchema).default([]),
  lineItems: z.array(purchaseLineItemSchema).default([]),
  notes: z.string().max(2000).optional(),
});

export function createAssetsRouter(
  storage: StorageProvider = createStorageProvider()
): Router {
  const router = Router();

  // ---- Assets ----
  router.get(
    '/workspaces/:wid/assets',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const includePrivate = req.query.includePrivate !== 'false';
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));

      const filter: Record<string, unknown> = {
        workspaceId,
        deletedAt: null,
        ...(includePrivate
          ? {
              $or: [
                { visibility: { $ne: 'private' } },
                { visibility: 'private', createdByUserId: req.user!.objectId },
              ],
            }
          : { visibility: { $ne: 'private' } }),
      };

      if (typeof req.query.propertyId === 'string' && req.query.propertyId !== 'all') {
        filter.propertyId = req.query.propertyId;
      }
      if (typeof req.query.category === 'string' && req.query.category !== 'all') {
        filter.category = req.query.category;
      }
      if (typeof req.query.lifecycleState === 'string' && req.query.lifecycleState !== 'all') {
        filter.lifecycleState = req.query.lifecycleState;
      }
      if (typeof req.query.q === 'string' && req.query.q.trim()) {
        const re = new RegExp(escapeRegex(req.query.q.trim().slice(0, 100)), 'i');
        filter.$and = [
          {
            $or: [{ name: re }, { brand: re }, { model: re }, { serialNumber: re }, { tags: re }],
          },
        ];
      }

      const [assets, total] = await Promise.all([
        AssetModel.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        AssetModel.countDocuments(filter),
      ]);

      const assetIds = assets.map((a) => a.clientId);
      const [coverages, plans, docs] = await Promise.all([
        CoverageModel.find({ workspaceId, assetId: { $in: assetIds }, deletedAt: null }).lean(),
        MaintenancePlanModel.find({ workspaceId, assetId: { $in: assetIds }, deletedAt: null }).lean(),
        DocumentModel.find({
          workspaceId,
          deletedAt: null,
          uploadState: 'active',
          assetIds: { $in: assetIds },
        }).lean(),
      ]);

      const docByClientId = new Map(docs.map((d) => [d.clientId, d]));
      const items = await Promise.all(
        assets.map(async (asset) => {
          const health = await recomputeAndPersistAssetHealth(workspaceId, asset.clientId);
          return {
            asset: {
              ...asset,
              createdByUserId: String(asset.createdByUserId),
              createdAt: asset.createdAt.toISOString(),
              updatedAt: asset.updatedAt.toISOString(),
              verifiedAt: asset.verifiedAt ? asset.verifiedAt.toISOString() : null,
              deletedAt: null,
              syncState: 'synced' as const,
            },
            health,
            coverages: coverages.filter((c) => c.assetId === asset.clientId),
            maintenancePlans: plans.filter((p) => p.assetId === asset.clientId),
            primaryDocument: asset.primaryDocumentId
              ? docByClientId.get(asset.primaryDocumentId) ?? null
              : null,
          };
        })
      );

      res.json({
        data: items,
        pagination: { page, limit, total },
      });
    })
  );

  router.post(
    '/workspaces/:wid/assets',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(createAssetSchema),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as z.infer<typeof createAssetSchema>;
      const clientId = body.clientId ?? crypto.randomUUID();

      const existing = await AssetModel.findOne({ workspaceId, clientId, deletedAt: null });
      if (existing) {
        if (
          existing.visibility === 'private' &&
          !existing.createdByUserId.equals(req.user!.objectId)
        ) {
          throw new ConflictError('Asset identifier conflict');
        }
        res.status(200).json({ data: existing });
        return;
      }

      const docRefs = [body.primaryDocumentId, body.photoDocumentId].filter((id): id is string =>
        Boolean(id)
      );
      if (docRefs.length > 0) {
        const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
        const foundDocs = await DocumentModel.find({
          workspaceId,
          clientId: { $in: docRefs },
          deletedAt: null,
          uploadState: 'active',
        }).lean();
        const accessibleDocs = foundDocs.filter(
          (d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id))
        );
        if (accessibleDocs.length !== new Set(docRefs).size) {
          throw new BadRequestError('Referenced document does not belong to this workspace or is inaccessible', 'INVALID_DOCUMENT_REF');
        }
      }

      const asset = await AssetModel.create({
        ...body,
        clientId,
        workspaceId,
        createdByUserId: req.user!.objectId,
        verifiedAt: body.verifiedAt ? new Date(body.verifiedAt) : body.verified ? new Date() : null,
        locationHistory:
          body.propertyId || body.locationId
            ? [
                {
                  toPropertyId: body.propertyId,
                  toLocationId: body.locationId,
                  movedAt: new Date(),
                  movedByLabel: req.user!.name,
                  movedByUserId: req.user!.objectId,
                },
              ]
            : [],
      });

      if (docRefs.length > 0) {
        await DocumentModel.updateMany(
          { workspaceId, clientId: { $in: docRefs }, deletedAt: null },
          { $addToSet: { assetIds: asset.clientId } }
        );
      }

      await TimelineEventModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        assetId: asset.clientId,
        propertyId: asset.propertyId,
        type: 'created',
        occurredAt: new Date(),
        actorUserId: req.user!.objectId,
        title: `Added ${asset.name}`,
        detail: { verified: asset.verified, ocrStatus: asset.ocrStatus },
        refType: 'asset',
        refId: asset.clientId,
        system: true,
      });

      const health = await recomputeAndPersistAssetHealth(workspaceId, asset.clientId);
      res.status(201).json({
        data: {
          asset: {
            ...asset.toObject(),
            createdByUserId: String(asset.createdByUserId),
            createdAt: asset.createdAt.toISOString(),
            updatedAt: asset.updatedAt.toISOString(),
            verifiedAt: asset.verifiedAt ? asset.verifiedAt.toISOString() : null,
            deletedAt: null,
            syncState: 'synced' as const,
          },
          health,
        },
      });
    })
  );

  router.get(
    '/workspaces/:wid/assets/:id',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const asset = await assertAssetAccessible(workspaceId, String(req.params.id), req.user!.objectId);
      const [health, coverages, plans, docs] = await Promise.all([
        recomputeAndPersistAssetHealth(workspaceId, asset.clientId),
        CoverageModel.find({ workspaceId, assetId: asset.clientId, deletedAt: null }).lean(),
        MaintenancePlanModel.find({ workspaceId, assetId: asset.clientId, deletedAt: null }).lean(),
        DocumentModel.find({
          workspaceId,
          assetIds: asset.clientId,
          deletedAt: null,
          uploadState: 'active',
        }).lean(),
      ]);

      res.json({
        data: {
          asset: {
            ...asset.toObject(),
            createdByUserId: String(asset.createdByUserId),
            createdAt: asset.createdAt.toISOString(),
            updatedAt: asset.updatedAt.toISOString(),
            verifiedAt: asset.verifiedAt ? asset.verifiedAt.toISOString() : null,
            deletedAt: null,
            syncState: 'synced' as const,
          },
          health,
          coverages,
          maintenancePlans: plans,
          documents: docs,
          primaryDocument:
            docs.find((d) => d.clientId === asset.primaryDocumentId) ?? null,
        },
      });
    })
  );

  router.patch(
    '/workspaces/:wid/assets/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(patchAssetSchema),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const asset = await assertAssetAccessible(workspaceId, String(req.params.id), req.user!.objectId);
      const patch = req.body as z.infer<typeof patchAssetSchema>;

      const expectedVersionHeader = req.get('if-match');
      const expectedVersion =
        patch.version ?? (expectedVersionHeader ? Number(expectedVersionHeader) : undefined);
      if (expectedVersion !== undefined && expectedVersion !== asset.version) {
        throw new ConflictError('Asset was updated concurrently by another session', 'VERSION_CONFLICT');
      }

      if (patch.name !== undefined) asset.name = patch.name;
      if (patch.brand !== undefined) asset.brand = patch.brand;
      if (patch.model !== undefined) asset.model = patch.model;
      if (patch.serialNumber !== undefined) asset.serialNumber = patch.serialNumber;
      if (patch.category !== undefined) asset.category = patch.category;
      if (patch.lifecycleState !== undefined && patch.lifecycleState !== asset.lifecycleState) {
        asset.lifecycleState = patch.lifecycleState;
        await TimelineEventModel.create({
          clientId: crypto.randomUUID(),
          workspaceId,
          assetId: asset.clientId,
          propertyId: asset.propertyId,
          type: 'lifecycle-changed',
          occurredAt: new Date(),
          actorUserId: req.user!.objectId,
          title: `Lifecycle marked ${patch.lifecycleState}`,
          refType: 'asset',
          refId: asset.clientId,
          system: true,
        });
      }
      if (patch.visibility !== undefined) asset.visibility = patch.visibility;
      if (patch.custodianLabel !== undefined) asset.custodianLabel = patch.custodianLabel;
      if (patch.acquisitionDate !== undefined) asset.acquisitionDate = patch.acquisitionDate;
      if (patch.purchasePriceMinor !== undefined) asset.purchasePriceMinor = patch.purchasePriceMinor;
      if (patch.currency !== undefined) asset.currency = patch.currency;
      if (patch.notes !== undefined) asset.notes = patch.notes;
      if (patch.noWarrantyExpected !== undefined) asset.noWarrantyExpected = patch.noWarrantyExpected;
      if (patch.noDocumentExpected !== undefined) asset.noDocumentExpected = patch.noDocumentExpected;
      if (patch.verified !== undefined) {
        asset.verified = patch.verified;
        asset.verifiedAt = patch.verified ? new Date() : null;
      }

      const patchDocRefs = [patch.primaryDocumentId, patch.photoDocumentId].filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      if (patchDocRefs.length > 0) {
        const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
        const foundDocs = await DocumentModel.find({
          workspaceId,
          clientId: { $in: patchDocRefs },
          deletedAt: null,
          uploadState: 'active',
        }).lean();
        const accessibleDocs = foundDocs.filter(
          (d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id))
        );
        if (accessibleDocs.length !== new Set(patchDocRefs).size) {
          throw new BadRequestError(
            'Referenced document does not belong to this workspace or is inaccessible',
            'INVALID_DOCUMENT_REF'
          );
        }
      }
      if (patch.primaryDocumentId !== undefined) asset.primaryDocumentId = patch.primaryDocumentId;
      if (patch.photoDocumentId !== undefined) asset.photoDocumentId = patch.photoDocumentId;

      if (
        (patch.propertyId !== undefined && patch.propertyId !== asset.propertyId) ||
        (patch.locationId !== undefined && patch.locationId !== asset.locationId)
      ) {
        const nextProp = patch.propertyId !== undefined ? patch.propertyId : asset.propertyId;
        const nextLoc = patch.locationId !== undefined ? patch.locationId : asset.locationId;
        asset.locationHistory = [
          ...asset.locationHistory.slice(-49),
          {
            fromPropertyId: asset.propertyId,
            fromLocationId: asset.locationId,
            toPropertyId: nextProp,
            toLocationId: nextLoc,
            movedAt: new Date(),
            movedByLabel: req.user!.name,
            movedByUserId: req.user!.objectId,
          },
        ];
        asset.propertyId = nextProp;
        asset.locationId = nextLoc;
      }

      asset.version += 1;
      await asset.save();
      const health = await recomputeAndPersistAssetHealth(workspaceId, asset.clientId);

      res.json({
        data: {
          asset: {
            ...asset.toObject(),
            createdByUserId: String(asset.createdByUserId),
            createdAt: asset.createdAt.toISOString(),
            updatedAt: asset.updatedAt.toISOString(),
            verifiedAt: asset.verifiedAt ? asset.verifiedAt.toISOString() : null,
          },
          health,
        },
      });
    })
  );

  router.delete(
    '/workspaces/:wid/assets/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const asset = await assertAssetAccessible(workspaceId, String(req.params.id), req.user!.objectId);
      const ts = new Date();
      asset.deletedAt = ts;
      await asset.save();

      await CoverageModel.updateMany(
        { workspaceId, assetId: asset.clientId, deletedAt: null },
        { $set: { deletedAt: ts } }
      );
      await MaintenancePlanModel.updateMany(
        { workspaceId, assetId: asset.clientId, deletedAt: null },
        { $set: { active: false, deletedAt: ts } }
      );

      // Unlink from purchases (preserve purchase history)
      if (asset.purchaseId) {
        await PurchaseModel.updateOne(
          { workspaceId, clientId: asset.purchaseId, deletedAt: null },
          { $pull: { 'lineItems.$[].linkedAssetIds': asset.clientId } }
        );
      }

      // Unlink from shared Documents and delete ONLY orphaned documents!
      const linkedDocs = await DocumentModel.find({
        workspaceId,
        assetIds: asset.clientId,
        deletedAt: null,
      });
      for (const doc of linkedDocs) {
        doc.assetIds = doc.assetIds.filter((id) => id !== asset.clientId);
        const stillReferenced =
          doc.assetIds.length > 0 ||
          doc.purchaseIds.length > 0 ||
          doc.propertyIds.length > 0;

        await AuditLogModel.create({
          clientId: crypto.randomUUID(),
          workspaceId,
          entityType: 'document',
          entityId: doc.clientId,
          at: ts,
          action: stillReferenced ? 'unlinked' : 'deleted',
          actorUserId: req.user!.objectId,
          actorLabel: req.user!.name,
          detail: `Unlinked deleted asset ${asset.name}`,
        });

        if (stillReferenced) {
          await doc.save();
        } else {
          doc.uploadState = 'deleted';
          doc.deletedAt = ts;
          await doc.save();
          await storage
            .deleteObjects(
              [doc.storageKey, doc.previewKey ?? '', doc.thumbnailKey ?? ''].filter(Boolean)
            )
            .catch(() => undefined);
        }
      }

      res.status(204).end();
    })
  );

  // ---- Planned Purchases ----
  router.get(
    '/workspaces/:wid/planned',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const rows = await PlannedPurchaseModel.find({
        workspaceId,
        deletedAt: null,
        $or: [
          { visibility: { $ne: 'private' } },
          { visibility: 'private', createdByUserId: req.user!.objectId },
        ],
      })
        .sort({ createdAt: -1 })
        .lean();

      res.json({
        data: rows.map((r) => ({
          ...r,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.post(
    '/workspaces/:wid/planned',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      plannedPurchaseRecordSchema
        .omit({ clientId: true, workspaceId: true, createdAt: true, updatedAt: true, deletedAt: true })
        .extend({ clientId: uuidSchema.optional() })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as Record<string, unknown>;
      const doc = await PlannedPurchaseModel.create({
        ...body,
        clientId: (body.clientId as string | undefined) ?? crypto.randomUUID(),
        workspaceId,
        createdByUserId: req.user!.objectId,
      });
      res.status(201).json({ data: doc });
    })
  );

  const patchPlannedSchema = plannedPurchaseRecordSchema
    .omit({ clientId: true, workspaceId: true, createdAt: true, updatedAt: true, deletedAt: true })
    .partial();

  router.patch(
    '/workspaces/:wid/planned/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(patchPlannedSchema),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const row = await PlannedPurchaseModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!row) throw new NotFoundError('Planned purchase not found');
      if (row.visibility === 'private' && !row.createdByUserId.equals(req.user!.objectId)) {
        throw new NotFoundError('Planned purchase not found');
      }
      const patch = req.body as z.infer<typeof patchPlannedSchema>;
      if (patch.name !== undefined) row.name = patch.name;
      if (patch.category !== undefined) row.category = patch.category;
      if (patch.expectedPriceMinor !== undefined) row.expectedPriceMinor = patch.expectedPriceMinor;
      if (patch.budgetMinor !== undefined) row.budgetMinor = patch.budgetMinor;
      if (patch.currency !== undefined) row.currency = patch.currency;
      if (patch.priority !== undefined) row.priority = patch.priority;
      if (patch.targetPropertyId !== undefined) row.targetPropertyId = patch.targetPropertyId;
      if (patch.targetLocationId !== undefined) row.targetLocationId = patch.targetLocationId;
      if (patch.notes !== undefined) row.notes = patch.notes;
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.visibility !== undefined) row.visibility = patch.visibility;
      row.version += 1;
      await row.save();
      res.json({ data: row });
    })
  );

  router.post(
    '/workspaces/:wid/planned/:id/convert',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        acquisitionDate: calendarDateSchema,
        purchasePriceMinor: minorUnitsSchema.optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const planned = await PlannedPurchaseModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!planned) throw new NotFoundError('Planned purchase not found');
      if (planned.visibility === 'private' && !planned.createdByUserId.equals(req.user!.objectId)) {
        throw new NotFoundError('Planned purchase not found');
      }

      const { acquisitionDate, purchasePriceMinor } = req.body as {
        acquisitionDate: string;
        purchasePriceMinor?: number;
      };

      const asset = await AssetModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        createdByUserId: req.user!.objectId,
        visibility: planned.visibility,
        propertyId: planned.targetPropertyId,
        locationId: planned.targetLocationId,
        name: planned.name,
        category: planned.category,
        lifecycleState: 'owned',
        acquisitionDate,
        purchasePriceMinor: purchasePriceMinor ?? planned.expectedPriceMinor,
        currency: planned.currency,
        verified: true,
        verifiedAt: new Date(),
        notes: planned.notes,
      });

      planned.status = 'purchased';
      planned.convertedAssetId = asset.clientId;
      await planned.save();
      await recomputeAndPersistAssetHealth(workspaceId, asset.clientId);

      res.status(201).json({ data: { planned, asset } });
    })
  );

  const patchPurchaseSchema = createPurchaseSchema.omit({ clientId: true }).partial();

  router.patch(
    '/workspaces/:wid/purchases/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(patchPurchaseSchema),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const purchase = await PurchaseModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!purchase) throw new NotFoundError('Purchase not found');
      if (
        purchase.lineItems.some((li) => li.linkedAssetIds.some((id) => hiddenPrivateIds.has(id)))
      ) {
        throw new NotFoundError('Purchase not found');
      }
      const patch = req.body as z.infer<typeof patchPurchaseSchema>;
      if (patch.sellerName !== undefined) purchase.sellerName = patch.sellerName;
      if (patch.sellerTaxId !== undefined) purchase.sellerTaxId = patch.sellerTaxId;
      if (patch.invoiceNumber !== undefined) purchase.invoiceNumber = patch.invoiceNumber;
      if (patch.purchaseDate !== undefined) purchase.purchaseDate = patch.purchaseDate;
      if (patch.subtotalMinor !== undefined) purchase.subtotalMinor = patch.subtotalMinor;
      if (patch.taxAmountMinor !== undefined) purchase.taxAmountMinor = patch.taxAmountMinor;
      if (patch.totalAmountMinor !== undefined) purchase.totalAmountMinor = patch.totalAmountMinor;
      if (patch.currency !== undefined) purchase.currency = patch.currency;
      if (patch.paymentMethodHint !== undefined) purchase.paymentMethodHint = patch.paymentMethodHint;
      if (patch.documentIds !== undefined) purchase.documentIds = patch.documentIds;
      if (patch.lineItems !== undefined) purchase.lineItems = patch.lineItems;
      if (patch.notes !== undefined) purchase.notes = patch.notes;
      purchase.version += 1;
      await purchase.save();
      res.json({ data: purchase });
    })
  );

  router.delete(
    '/workspaces/:wid/planned/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const row = await PlannedPurchaseModel.findOne({
        workspaceId: req.workspace!.clientId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!row) throw new NotFoundError('Planned purchase not found');
      if (row.visibility === 'private' && !row.createdByUserId.equals(req.user!.objectId)) {
        throw new NotFoundError('Planned purchase not found');
      }
      row.deletedAt = new Date();
      await row.save();
      res.status(204).end();
    })
  );

  // ---- Purchases (with P0.2 Private Asset Leakage Filtering) ----
  router.get(
    '/workspaces/:wid/purchases',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const rows = await PurchaseModel.find({ workspaceId, deletedAt: null })
        .sort({ purchaseDate: -1 })
        .lean();

      const sanitized = rows
        .map((p) => {
          const allLinked = p.lineItems.flatMap((li) => li.linkedAssetIds);
          const hasPrivateLink = allLinked.some((id) => hiddenPrivateIds.has(id));
          if (!hasPrivateLink) {
            return {
              ...p,
              createdAt: p.createdAt.toISOString(),
              updatedAt: p.updatedAt.toISOString(),
              deletedAt: null,
            };
          }

          // Mixed-invoice protection (V1.0.1 P0.2): hide private line items and exclude purchase entirely if only private items exist
          const visibleLines = p.lineItems.filter(
            (li) => !li.linkedAssetIds.some((id) => hiddenPrivateIds.has(id))
          );
          if (visibleLines.length === 0) return null;

          return {
            ...p,
            lineItems: visibleLines,
            documentIds: [], // Prevent leaking mixed invoice download if it contains private line items
            totalAmountMinor: undefined,
            subtotalMinor: undefined,
            taxAmountMinor: undefined,
            createdAt: p.createdAt.toISOString(),
            updatedAt: p.updatedAt.toISOString(),
            deletedAt: null,
          };
        })
        .filter(Boolean);

      res.json({ data: sanitized });
    })
  );

  router.post(
    '/workspaces/:wid/purchases',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(createPurchaseSchema),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as z.infer<typeof createPurchaseSchema>;
      const clientId = body.clientId ?? crypto.randomUUID();

      const existing = await PurchaseModel.findOne({ workspaceId, clientId, deletedAt: null });
      if (existing) {
        res.status(200).json({ data: existing });
        return;
      }

      const purchase = await PurchaseModel.create({
        ...body,
        clientId,
        workspaceId,
        createdByUserId: req.user!.objectId,
      });

      if (purchase.documentIds.length > 0) {
        await DocumentModel.updateMany(
          { workspaceId, clientId: { $in: purchase.documentIds }, deletedAt: null },
          { $addToSet: { purchaseIds: purchase.clientId } }
        );
      }

      res.status(201).json({ data: purchase });
    })
  );

  router.delete(
    '/workspaces/:wid/purchases/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const purchase = await PurchaseModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!purchase) throw new NotFoundError('Purchase not found');
      if (
        purchase.lineItems.some((li) => li.linkedAssetIds.some((id) => hiddenPrivateIds.has(id)))
      ) {
        throw new NotFoundError('Purchase not found');
      }
      purchase.deletedAt = new Date();
      await purchase.save();
      res.status(204).end();
    })
  );

  return router;
}
