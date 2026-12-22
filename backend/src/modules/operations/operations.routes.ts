import crypto from 'node:crypto';
import { Router } from 'express';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import {
  addDays,
  ASSET_CATEGORIES,
  ASSET_LIFECYCLE_STATES,
  calendarDateSchema,
  COVERAGE_KINDS,
  getTodayInTimezone,
  LOCATION_KINDS,
  minorUnitsSchema,
  PROPERTY_TYPES,
  purchaseLineItemSchema,
  uuidSchema,
} from '@lifto/shared';
import { env, getIntegrationCapabilities } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireWorkspaceRole, requireVerifiedEmail } from '../../middleware/workspaceAuth.js';
import {
  AssetModel,
  CoverageModel,
  DocumentModel,
  LocationModel,
  MaintenancePlanModel,
  OutboxJobModel,
  PlannedPurchaseModel,
  PropertyModel,
  PurchaseModel,
  ReminderLogModel,
  ServiceLogModel,
  UserModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
} from '../../models/index.js';
import { createMailProvider, type MailProvider } from '../../providers/mail/MailProvider.js';
import { createWebPushProvider, type WebPushProvider } from '../../providers/push/WebPushProvider.js';
import { createStorageProvider, type StorageProvider } from '../../providers/storage/StorageProvider.js';
import { escapeRegex } from '../../utils/crypto.js';
import { asyncHandler, UnauthorizedError } from '../../utils/errors.js';
import { getHiddenPrivateAssetIdSet, recomputeAndPersistAssetHealth } from '../../utils/privacy.js';

export function createOperationsRouter(
  storage: StorageProvider = createStorageProvider(),
  mailProvider: MailProvider = createMailProvider(),
  pushProvider: WebPushProvider = createWebPushProvider()
): Router {
  const router = Router();

  // ---- Storage Usage & ₹0 Hard-Stop Status ----
  router.get(
    '/storage/usage',
    requireAuth,
    requireVerifiedEmail,
    asyncHandler(async (_req, res) => {
      const caps = getIntegrationCapabilities(env);
      const snapshot = storage.getUsageSnapshot ? await storage.getUsageSnapshot() : null;
      res.json({
        data: {
          storageBackend: storage.backend,
          filebaseConfigured: caps.filebaseConfigured,
          r2Configured: caps.r2Configured,
          r2Status: caps.r2Status,
          usage: snapshot,
          limits: {
            maxStoredBytes: env.STORAGE_MAX_BYTES,
            maxMonthlyDownloadBytes: env.STORAGE_MAX_MONTHLY_DOWNLOAD_BYTES,
            maxMonthlyClassAOps: env.STORAGE_MAX_MONTHLY_CLASS_A_OPS,
            maxMonthlyClassBOps: env.STORAGE_MAX_MONTHLY_CLASS_B_OPS,
          },
        },
      });
    })
  );

  // ---- Global Search ----
  router.get(
    '/workspaces/:wid/search',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);

      if (!q) {
        res.json({
          data: { assets: [], properties: [], locations: [], purchases: [], documents: [], serviceLogs: [] },
        });
        return;
      }

      const re = new RegExp(escapeRegex(q), 'i');
      const [assets, properties, locations, purchases, documents, serviceLogs] = await Promise.all([
        AssetModel.find({
          workspaceId,
          deletedAt: null,
          $or: [
            { visibility: { $ne: 'private' } },
            { visibility: 'private', createdByUserId: req.user!.objectId },
          ],
          $and: [
            {
              $or: [
                { name: re },
                { brand: re },
                { model: re },
                { serialNumber: re },
                { notes: re },
                { tags: re },
              ],
            },
          ],
        }).lean(),
        PropertyModel.find({ workspaceId, deletedAt: null, $or: [{ name: re }, { address: re }] }).lean(),
        LocationModel.find({ workspaceId, deletedAt: null, name: re }).lean(),
        PurchaseModel.find({
          workspaceId,
          deletedAt: null,
          $or: [{ sellerName: re }, { invoiceNumber: re }, { 'lineItems.description': re }],
        }).lean(),
        DocumentModel.find({
          workspaceId,
          deletedAt: null,
          uploadState: 'active',
          $or: [{ originalFilename: re }, { 'extraction.rawText': re }, { documentType: re }],
        }).lean(),
        ServiceLogModel.find({
          workspaceId,
          deletedAt: null,
          $or: [{ description: re }, { provider: re }],
        }).lean(),
      ]);

      res.json({
        data: {
          assets,
          properties,
          locations,
          purchases: purchases.filter(
            (p) => !p.lineItems.some((li) => li.linkedAssetIds.some((id) => hiddenPrivateIds.has(id)))
          ),
          documents: documents.filter((d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id))),
          serviceLogs: serviceLogs.filter((s) => !s.assetId || !hiddenPrivateIds.has(s.assetId)),
        },
      });
    })
  );

  // ---- Idempotent Stage A -> Stage B Cloud Migration Batch ----
  router.post(
    '/workspaces/:wid/sync/import/batch',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        properties: z
          .array(
            z.object({
              clientId: uuidSchema,
              name: z.string().min(1).max(80),
              type: z.enum(PROPERTY_TYPES).default('primary-home'),
              address: z.string().max(300).optional(),
              notes: z.string().max(2000).optional(),
            })
          )
          .default([]),
        locations: z
          .array(
            z.object({
              clientId: uuidSchema,
              propertyId: uuidSchema,
              parentLocationId: uuidSchema.nullable().default(null),
              name: z.string().min(1).max(80),
              kind: z.enum(LOCATION_KINDS).default('room'),
            })
          )
          .default([]),
        assets: z
          .array(
            z.object({
              clientId: uuidSchema,
              visibility: z.enum(['workspace', 'private']).default('workspace'),
              propertyId: uuidSchema.nullable().default(null),
              locationId: uuidSchema.nullable().default(null),
              name: z.string().min(1).max(120),
              brand: z.string().max(80).optional(),
              model: z.string().max(80).optional(),
              serialNumber: z.string().max(80).optional(),
              category: z.enum(ASSET_CATEGORIES),
              lifecycleState: z.enum(ASSET_LIFECYCLE_STATES).default('owned'),
              acquisitionDate: calendarDateSchema,
              purchasePriceMinor: minorUnitsSchema.optional(),
              currency: z.string().default('INR'),
              noWarrantyExpected: z.boolean().default(false),
              noDocumentExpected: z.boolean().default(false),
              verified: z.boolean().default(false),
              notes: z.string().max(2000).optional(),
            })
          )
          .default([]),
        purchases: z
          .array(
            z.object({
              clientId: uuidSchema,
              sellerName: z.string().max(120).optional(),
              sellerTaxId: z.string().max(40).optional(),
              invoiceNumber: z.string().max(60).optional(),
              purchaseDate: calendarDateSchema,
              totalAmountMinor: minorUnitsSchema.optional(),
              currency: z.string().default('INR'),
              documentIds: z.array(uuidSchema).default([]),
              lineItems: z.array(purchaseLineItemSchema).default([]),
            })
          )
          .default([]),
        coverages: z
          .array(
            z.object({
              clientId: uuidSchema,
              assetId: uuidSchema,
              kind: z.enum(COVERAGE_KINDS),
              provider: z.string().max(120).optional(),
              startDate: calendarDateSchema.optional(),
              endDate: calendarDateSchema.optional(),
              durationMonths: z.number().int().min(0).optional(),
            })
          )
          .default([]),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as {
        properties: Array<{ clientId: string; name: string; type: (typeof PROPERTY_TYPES)[number]; address?: string; notes?: string }>;
        locations: Array<{ clientId: string; propertyId: string; parentLocationId: string | null; name: string; kind: (typeof LOCATION_KINDS)[number] }>;
        assets: Array<{ clientId: string; visibility: 'workspace' | 'private'; propertyId: string | null; locationId: string | null; name: string; brand?: string; model?: string; serialNumber?: string; category: (typeof ASSET_CATEGORIES)[number]; lifecycleState: (typeof ASSET_LIFECYCLE_STATES)[number]; acquisitionDate: string; purchasePriceMinor?: number; currency: string; noWarrantyExpected: boolean; noDocumentExpected: boolean; verified: boolean; notes?: string }>;
        purchases: Array<{ clientId: string; sellerName?: string; sellerTaxId?: string; invoiceNumber?: string; purchaseDate: string; totalAmountMinor?: number; currency: string; documentIds: string[]; lineItems: unknown[] }>;
        coverages: Array<{ clientId: string; assetId: string; kind: (typeof COVERAGE_KINDS)[number]; provider?: string; startDate?: string; endDate?: string; durationMonths?: number }>;
      };

      let created = 0;
      let skipped = 0;

      for (const p of body.properties) {
        const resOp = await PropertyModel.updateOne(
          { workspaceId, clientId: p.clientId },
          { $setOnInsert: { ...p, workspaceId, deletedAt: null } },
          { upsert: true }
        );
        if (resOp.upsertedCount > 0) created += 1;
        else skipped += 1;
      }

      for (const l of body.locations) {
        const resOp = await LocationModel.updateOne(
          { workspaceId, clientId: l.clientId },
          { $setOnInsert: { ...l, workspaceId, deletedAt: null } },
          { upsert: true }
        );
        if (resOp.upsertedCount > 0) created += 1;
        else skipped += 1;
      }

      for (const a of body.assets) {
        const resOp = await AssetModel.updateOne(
          { workspaceId, clientId: a.clientId },
          {
            $setOnInsert: {
              ...a,
              workspaceId,
              createdByUserId: req.user!.objectId,
              verifiedAt: a.verified ? new Date() : null,
              deletedAt: null,
            },
          },
          { upsert: true }
        );
        if (resOp.upsertedCount > 0) {
          created += 1;
          await recomputeAndPersistAssetHealth(workspaceId, a.clientId);
        } else {
          skipped += 1;
        }
      }

      for (const pur of body.purchases) {
        const resOp = await PurchaseModel.updateOne(
          { workspaceId, clientId: pur.clientId },
          {
            $setOnInsert: {
              ...pur,
              workspaceId,
              createdByUserId: req.user!.objectId,
              deletedAt: null,
            },
          },
          { upsert: true }
        );
        if (resOp.upsertedCount > 0) created += 1;
        else skipped += 1;
      }

      for (const cov of body.coverages) {
        const resOp = await CoverageModel.updateOne(
          { workspaceId, clientId: cov.clientId },
          { $setOnInsert: { ...cov, workspaceId, status: 'active', deletedAt: null } },
          { upsert: true }
        );
        if (resOp.upsertedCount > 0) {
          created += 1;
          await recomputeAndPersistAssetHealth(workspaceId, cov.assetId);
        } else {
          skipped += 1;
        }
      }

      res.json({ created, skipped, failed: [] });
    })
  );

  // ---- Cloud Export (ZIP v4 with Privacy Filtering + Real Bytes) ----
  router.get(
    '/workspaces/:wid/export',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const ws = req.workspace!;
      const workspaceId = ws.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);

      const [properties, locations, assets, planned, purchases, documents, coverages, plans, logs] =
        await Promise.all([
          PropertyModel.find({ workspaceId, deletedAt: null }).lean(),
          LocationModel.find({ workspaceId, deletedAt: null }).lean(),
          AssetModel.find({
            workspaceId,
            deletedAt: null,
            $or: [
              { visibility: { $ne: 'private' } },
              { visibility: 'private', createdByUserId: req.user!.objectId },
            ],
          }).lean(),
          PlannedPurchaseModel.find({
            workspaceId,
            deletedAt: null,
            $or: [
              { visibility: { $ne: 'private' } },
              { visibility: 'private', createdByUserId: req.user!.objectId },
            ],
          }).lean(),
          PurchaseModel.find({ workspaceId, deletedAt: null }).lean(),
          DocumentModel.find({ workspaceId, deletedAt: null, uploadState: 'active' }).lean(),
          CoverageModel.find({ workspaceId, deletedAt: null }).lean(),
          MaintenancePlanModel.find({ workspaceId, deletedAt: null }).lean(),
          ServiceLogModel.find({ workspaceId, deletedAt: null }).lean(),
        ]);

      const visibleDocs = documents.filter((d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id)));
      const visiblePurchases = purchases.filter(
        (p) => !p.lineItems.some((li) => li.linkedAssetIds.some((id) => hiddenPrivateIds.has(id)))
      );
      const visibleCovs = coverages.filter((c) => !hiddenPrivateIds.has(c.assetId));
      const visiblePlans = plans.filter((p) => !p.assetId || !hiddenPrivateIds.has(p.assetId));
      const visibleLogs = logs.filter((s) => !s.assetId || !hiddenPrivateIds.has(s.assetId));

      const zipEntries: Zippable = {};
      let totalOriginalBytes = 0;

      for (const doc of visibleDocs) {
        try {
          const orig = await storage.getObjectBuffer(doc.storageKey);
          totalOriginalBytes += orig.byteLength;
          zipEntries[`files/${doc.clientId}/original`] = [new Uint8Array(orig), { level: 0 }];
        } catch {
          // Document metadata retained cleanly even if object storage is unavailable
        }
      }

      const manifest = {
        app: 'lifto',
        schemaVersion: 4,
        exportedAt: new Date().toISOString(),
        workspace: { clientId: ws.clientId, name: ws.name },
        counts: {
          properties: properties.length,
          locations: locations.length,
          assets: assets.length,
          plannedPurchases: planned.length,
          purchases: visiblePurchases.length,
          documents: visibleDocs.length,
          coverages: visibleCovs.length,
          maintenancePlans: visiblePlans.length,
          serviceLogs: visibleLogs.length,
        },
        totalOriginalBytes,
      };

      zipEntries['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
      zipEntries['workspace.json'] = strToU8(JSON.stringify(ws.toObject(), null, 2));
      zipEntries['properties.json'] = strToU8(JSON.stringify(properties, null, 2));
      zipEntries['locations.json'] = strToU8(JSON.stringify(locations, null, 2));
      zipEntries['assets.json'] = strToU8(JSON.stringify(assets, null, 2));
      zipEntries['plannedPurchases.json'] = strToU8(JSON.stringify(planned, null, 2));
      zipEntries['purchases.json'] = strToU8(JSON.stringify(visiblePurchases, null, 2));
      zipEntries['documents.json'] = strToU8(JSON.stringify(visibleDocs, null, 2));
      zipEntries['coverages.json'] = strToU8(JSON.stringify(visibleCovs, null, 2));
      zipEntries['maintenancePlans.json'] = strToU8(JSON.stringify(visiblePlans, null, 2));
      zipEntries['serviceLogs.json'] = strToU8(JSON.stringify(visibleLogs, null, 2));

      const zipped = zipSync(zipEntries);
      const slug = ws.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="lifto-cloud-backup-${slug}.zip"`
      );
      res.send(Buffer.from(zipped));
    })
  );

  // ---- Internal Scheduled Jobs ----
  function assertInternalSecret(reqHeader: string | undefined): void {
    const provided = reqHeader ?? '';
    const expected = env.INTERNAL_JOB_SECRET;
    if (
      provided.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
    ) {
      throw new UnauthorizedError('Invalid internal job secret', 'INTERNAL_SECRET_INVALID');
    }
  }

  router.post(
    '/internal/health/recompute',
    asyncHandler(async (req, res) => {
      assertInternalSecret(req.get('x-internal-secret'));
      const assets = await AssetModel.find({ deletedAt: null }, { workspaceId: 1, clientId: 1 }).lean();
      let processed = 0;
      for (const a of assets) {
        await recomputeAndPersistAssetHealth(a.workspaceId, a.clientId);
        processed += 1;
      }
      res.json({ processed, errors: 0 });
    })
  );

  router.post(
    '/internal/reminders/run',
    asyncHandler(async (req, res) => {
      assertInternalSecret(req.get('x-internal-secret'));
      const workspaces = await WorkspaceModel.find({ deletedAt: null }).lean();
      let processed = 0;
      let errors = 0;

      // Mark stale processing locks (>15m) as uncertain-delivery instead of auto-double-sending
      const staleCutoff = new Date(Date.now() - 15 * 60 * 1000);
      await ReminderLogModel.updateMany(
        { status: 'processing', lastAttemptAt: { $lt: staleCutoff } },
        { $set: { status: 'uncertain-delivery', error: 'Previous worker lock expired (>15m)' } }
      );

      for (const ws of workspaces) {
        const today = getTodayInTimezone(ws.timezone);
        const horizon = addDays(today, ws.settings.health.serviceDueSoonDays);
        const plans = await MaintenancePlanModel.find({
          workspaceId: ws.clientId,
          deletedAt: null,
          active: true,
          nextDueDate: { $lte: horizon },
        }).lean();

        const ownerMembership = await WorkspaceMembershipModel.findOne({
          workspaceId: ws.clientId,
          role: 'owner',
          status: 'active',
        });
        const ownerUser = ownerMembership
          ? await UserModel.findById(ownerMembership.userId)
          : null;
        if (!ownerUser) continue;

        for (const plan of plans) {
          // Idempotent atomic claim
          const existing = await ReminderLogModel.findOne({
            workspaceId: ws.clientId,
            targetUserId: ownerUser._id,
            assetId: plan.assetId,
            maintenancePlanId: plan.clientId,
            coverageId: null,
            kind: 'service-due',
            dueDate: plan.nextDueDate,
            channel: 'email',
          });
          if (
            existing &&
            ['sent', 'dismissed', 'done', 'snoozed', 'processing', 'uncertain-delivery'].includes(
              existing.status
            )
          ) {
            continue;
          }

          const claimed = await ReminderLogModel.findOneAndUpdate(
            {
              workspaceId: ws.clientId,
              targetUserId: ownerUser._id,
              assetId: plan.assetId,
              maintenancePlanId: plan.clientId,
              coverageId: null,
              kind: 'service-due',
              dueDate: plan.nextDueDate,
              channel: 'email',
            },
            {
              $set: {
                title: plan.title,
                status: 'processing',
                lastAttemptAt: new Date(),
              },
              $inc: { attemptCount: 1 },
              $setOnInsert: { clientId: crypto.randomUUID() },
            },
            { upsert: true, new: true }
          );

          const sent = await mailProvider.send({
            to: ownerUser.email,
            subject: `LIFTO Reminder: ${plan.title}`,
            text: `Maintenance task "${plan.title}" is due on ${plan.nextDueDate} in workspace "${ws.name}".`,
            html: `<p>Maintenance task <strong>${plan.title}</strong> is due on <strong>${plan.nextDueDate}</strong>.</p>`,
          });

          if (sent.delivered) {
            claimed.status = 'sent';
            claimed.sentAt = new Date();
            claimed.providerMessageId = sent.messageId ?? null;
            processed += 1;
          } else {
            claimed.status = 'failed';
            claimed.error = sent.error ?? 'Mail provider unconfigured or failed';
            claimed.nextRetryAt = new Date(Date.now() + 60 * 60 * 1000);
            errors += 1;
          }
          await claimed.save();

          // Web Push reminder delivery when user has subscriptions & VAPID is configured
          if (pushProvider.isConfigured() && ownerUser.pushSubscriptions.length > 0) {
            for (const sub of ownerUser.pushSubscriptions) {
              const pushRes = await pushProvider.send(sub, {
                title: `LIFTO Reminder: ${plan.title}`,
                body: `Due ${plan.nextDueDate} in "${ws.name}"`,
                url: '/maintenance',
              });
              if (pushRes.expired) {
                await UserModel.updateOne(
                  { _id: ownerUser._id },
                  { $pull: { pushSubscriptions: { endpoint: sub.endpoint } } }
                );
              }
            }
          }
        }
      }

      res.json({ processed, errors });
    })
  );

  router.post(
    '/internal/storage/reconcile',
    asyncHandler(async (req, res) => {
      assertInternalSecret(req.get('x-internal-secret'));
      const staleCutoff = new Date(Date.now() - 15 * 60 * 1000);
      const staleDocs = await DocumentModel.find({
        uploadState: 'pending-upload',
        createdAt: { $lt: staleCutoff },
      });

      let processed = 0;
      for (const doc of staleDocs) {
        await storage
          .deleteObjects(
            [doc.storageKey, doc.previewKey ?? '', doc.thumbnailKey ?? ''].filter(Boolean)
          )
          .catch(() => undefined);
        await DocumentModel.deleteOne({ _id: doc._id });
        processed += 1;
      }

      const orphanJobs = await OutboxJobModel.find({
        jobType: { $in: ['storage-orphan-delete', 'r2-orphan-delete'] },
        status: 'pending',
      }).limit(25);
      for (const job of orphanJobs) {
        const keys = Array.isArray(job.payload.keys)
          ? job.payload.keys.filter((k): k is string => typeof k === 'string')
          : [];
        try {
          await storage.deleteObjects(keys);
          job.status = 'done';
        } catch (err) {
          job.attempts += 1;
          job.lastError = err instanceof Error ? err.message : 'Orphan delete failed';
          if (job.attempts >= 5) job.status = 'dead';
        }
        await job.save();
        processed += 1;
      }

      res.json({ processed, errors: 0 });
    })
  );

  return router;
}
