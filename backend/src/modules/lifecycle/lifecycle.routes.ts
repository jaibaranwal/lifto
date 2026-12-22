import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  addDays,
  addMonths,
  COVERAGE_KINDS,
  calendarDateSchema,
  currencySchema,
  getTodayInTimezone,
  minorUnitsSchema,
  REMINDER_KINDS,
  SERVICE_LOG_TYPES,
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
  ReminderLogModel,
  ServiceLogModel,
  TimelineEventModel,
} from '../../models/index.js';
import { asyncHandler, BadRequestError, NotFoundError } from '../../utils/errors.js';
import {
  assertAssetAccessible,
  getHiddenPrivateAssetIdSet,
  recomputeAndPersistAssetHealth,
} from '../../utils/privacy.js';

export function createLifecycleRouter(): Router {
  const router = Router();

  // ---- Coverages ----
  router.get(
    '/workspaces/:wid/coverages',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const rows = await CoverageModel.find({
        workspaceId,
        deletedAt: null,
        ...(typeof req.query.assetId === 'string' ? { assetId: req.query.assetId } : {}),
      }).lean();

      res.json({
        data: rows.filter((c) => !hiddenPrivateIds.has(c.assetId)),
      });
    })
  );

  router.post(
    '/workspaces/:wid/coverages',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        clientId: uuidSchema.optional(),
        assetId: uuidSchema,
        kind: z.enum(COVERAGE_KINDS),
        provider: z.string().trim().max(120).optional(),
        policyNumber: z.string().trim().max(80).optional(),
        startDate: calendarDateSchema.optional(),
        endDate: calendarDateSchema.optional(),
        durationMonths: z.number().int().min(0).max(240).optional(),
        source: z.enum(['user', 'invoice', 'computed', 'verified-external']).default('user'),
        documentId: uuidSchema.nullable().default(null),
        termsSummary: z.string().max(1000).optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as {
        clientId?: string;
        assetId: string;
        kind: (typeof COVERAGE_KINDS)[number];
        provider?: string;
        policyNumber?: string;
        startDate?: string;
        endDate?: string;
        durationMonths?: number;
        source: 'user' | 'invoice' | 'computed' | 'verified-external';
        documentId: string | null;
        termsSummary?: string;
      };
      await assertAssetAccessible(workspaceId, body.assetId, req.user!.objectId);

      if (body.documentId) {
        const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
        const doc = await DocumentModel.findOne({
          workspaceId,
          clientId: body.documentId,
          deletedAt: null,
          uploadState: 'active',
        }).lean();
        if (!doc || doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
          throw new BadRequestError(
            'Referenced document does not belong to this workspace or is inaccessible',
            'INVALID_DOCUMENT_REF'
          );
        }
      }

      const clientId = body.clientId ?? crypto.randomUUID();
      const cov = await CoverageModel.create({
        ...body,
        clientId,
        workspaceId,
        status: 'active',
      });

      await TimelineEventModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        assetId: cov.assetId,
        type: 'coverage-added',
        occurredAt: new Date(),
        actorUserId: req.user!.objectId,
        title: `Added ${cov.kind}`,
        refType: 'coverage',
        refId: cov.clientId,
        system: true,
      });

      await recomputeAndPersistAssetHealth(workspaceId, cov.assetId);
      res.status(201).json({ data: cov });
    })
  );

  router.delete(
    '/workspaces/:wid/coverages/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const cov = await CoverageModel.findOne({ workspaceId, clientId: req.params.id, deletedAt: null });
      if (!cov) throw new NotFoundError('Coverage not found');
      await assertAssetAccessible(workspaceId, cov.assetId, req.user!.objectId);
      cov.deletedAt = new Date();
      await cov.save();
      await recomputeAndPersistAssetHealth(workspaceId, cov.assetId);
      res.status(204).end();
    })
  );

  // ---- Maintenance Plans ----
  router.get(
    '/workspaces/:wid/maintenance-plans',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const rows = await MaintenancePlanModel.find({ workspaceId, deletedAt: null })
        .sort({ nextDueDate: 1 })
        .lean();

      res.json({
        data: rows.filter((p) => !p.assetId || !hiddenPrivateIds.has(p.assetId)),
      });
    })
  );

  router.post(
    '/workspaces/:wid/maintenance-plans',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z
        .object({
          clientId: uuidSchema.optional(),
          assetId: uuidSchema.nullable().default(null),
          propertyId: uuidSchema.nullable().default(null),
          title: z.string().trim().min(1).max(120),
          kind: z.enum(['recurring', 'one-time']).default('recurring'),
          intervalMonths: z.number().int().min(1).max(120).optional(),
          nextDueDate: calendarDateSchema,
          assignedMemberLabel: z.string().trim().max(80).optional(),
          estimatedCostMinor: minorUnitsSchema.optional(),
          currency: currencySchema.default('INR'),
          notes: z.string().max(1000).optional(),
        })
        .refine((v) => Boolean(v.assetId || v.propertyId), {
          message: 'Maintenance plan must reference an asset or a property',
        })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as {
        clientId?: string;
        assetId: string | null;
        propertyId: string | null;
        title: string;
        kind: 'recurring' | 'one-time';
        intervalMonths?: number;
        nextDueDate: string;
        assignedMemberLabel?: string;
        estimatedCostMinor?: number;
        currency: string;
        notes?: string;
      };
      if (body.assetId) {
        await assertAssetAccessible(workspaceId, body.assetId, req.user!.objectId);
      }

      const plan = await MaintenancePlanModel.create({
        ...body,
        clientId: body.clientId ?? crypto.randomUUID(),
        workspaceId,
        active: true,
      });

      if (plan.assetId) {
        await recomputeAndPersistAssetHealth(workspaceId, plan.assetId);
      }

      res.status(201).json({ data: plan });
    })
  );

  router.delete(
    '/workspaces/:wid/maintenance-plans/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const plan = await MaintenancePlanModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!plan) throw new NotFoundError('Maintenance plan not found');
      if (plan.assetId) await assertAssetAccessible(workspaceId, plan.assetId, req.user!.objectId);
      plan.active = false;
      plan.deletedAt = new Date();
      await plan.save();
      if (plan.assetId) await recomputeAndPersistAssetHealth(workspaceId, plan.assetId);
      res.status(204).end();
    })
  );

  // ---- Service Logs (Asset-level AND Property-level) ----
  router.get(
    '/workspaces/:wid/service-logs',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      const rows = await ServiceLogModel.find({ workspaceId, deletedAt: null })
        .sort({ serviceDate: -1 })
        .lean();

      res.json({
        data: rows.filter((s) => !s.assetId || !hiddenPrivateIds.has(s.assetId)),
      });
    })
  );

  router.post(
    '/workspaces/:wid/service-logs',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z
        .object({
          clientId: uuidSchema.optional(),
          assetId: uuidSchema.nullable().default(null),
          propertyId: uuidSchema.nullable().default(null),
          maintenancePlanId: uuidSchema.nullable().default(null),
          type: z.enum(SERVICE_LOG_TYPES).default('maintenance'),
          serviceDate: calendarDateSchema,
          provider: z.string().trim().max(120).optional(),
          performedByLabel: z.string().trim().max(80).optional(),
          description: z.string().trim().min(1).max(1000),
          costMinor: minorUnitsSchema.optional(),
          currency: currencySchema.default('INR'),
          coveredByCoverageId: uuidSchema.nullable().default(null),
          outcome: z.enum(['resolved', 'pending', 'replaced', 'rejected']).default('resolved'),
          documentIds: z.array(uuidSchema).default([]),
        })
        .refine((v) => Boolean(v.assetId || v.propertyId), {
          message: 'Service log must reference an asset or a property',
        })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as {
        clientId?: string;
        assetId: string | null;
        propertyId: string | null;
        maintenancePlanId: string | null;
        type: (typeof SERVICE_LOG_TYPES)[number];
        serviceDate: string;
        provider?: string;
        performedByLabel?: string;
        description: string;
        costMinor?: number;
        currency: string;
        coveredByCoverageId: string | null;
        outcome: 'resolved' | 'pending' | 'replaced' | 'rejected';
        documentIds: string[];
      };

      if (body.assetId) {
        await assertAssetAccessible(workspaceId, body.assetId, req.user!.objectId);
      }
      if (body.documentIds.length > 0) {
        const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
        const docs = await DocumentModel.find({
          workspaceId,
          clientId: { $in: body.documentIds },
          deletedAt: null,
          uploadState: 'active',
        }).lean();
        const accessibleDocs = docs.filter(
          (d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id))
        );
        if (accessibleDocs.length !== new Set(body.documentIds).size) {
          throw new BadRequestError(
            'Referenced document does not belong to this workspace or is inaccessible',
            'INVALID_DOCUMENT_REF'
          );
        }
      }

      const log = await ServiceLogModel.create({
        ...body,
        clientId: body.clientId ?? crypto.randomUUID(),
        workspaceId,
        performedByMemberUserId: req.user!.objectId,
      });

      if (log.maintenancePlanId) {
        const plan = await MaintenancePlanModel.findOne({
          workspaceId,
          clientId: log.maintenancePlanId,
          deletedAt: null,
        });
        if (plan) {
          plan.lastCompletedDate = log.serviceDate;
          if (plan.kind === 'recurring' && plan.intervalMonths) {
            plan.nextDueDate = addMonths(log.serviceDate, plan.intervalMonths);
            plan.active = true;
          } else {
            plan.active = false;
          }
          await plan.save();
        }
      }

      await TimelineEventModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        assetId: log.assetId,
        propertyId: log.propertyId,
        type: log.type,
        occurredAt: new Date(),
        actorUserId: req.user!.objectId,
        title: log.description.slice(0, 120),
        detail: { costMinor: log.costMinor, currency: log.currency },
        refType: 'service-log',
        refId: log.clientId,
        system: true,
      });

      if (log.assetId) {
        await recomputeAndPersistAssetHealth(workspaceId, log.assetId);
      }

      res.status(201).json({ data: log });
    })
  );

  // ---- Timeline & Audit History ----
  router.get(
    '/workspaces/:wid/assets/:id/timeline',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      await assertAssetAccessible(workspaceId, String(req.params.id), req.user!.objectId);
      const events = await TimelineEventModel.find({
        workspaceId,
        assetId: req.params.id,
      })
        .sort({ occurredAt: -1 })
        .limit(100)
        .lean();
      res.json({ data: events });
    })
  );

  router.get(
    '/workspaces/:wid/audit',
    requireAuth,
    requireWorkspaceRole('admin'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const logs = await AuditLogModel.find({ workspaceId })
        .sort({ at: -1 })
        .limit(200)
        .lean();
      res.json({ data: logs });
    })
  );

  // ---- Reminders (Derived Live + ReminderLogs State) ----
  router.get(
    '/workspaces/:wid/reminders',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const ws = req.workspace!;
      const workspaceId = ws.clientId;
      const today = getTodayInTimezone(ws.timezone);
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);

      const [assets, coverages, plans, logs] = await Promise.all([
        AssetModel.find({
          workspaceId,
          deletedAt: null,
          $or: [
            { visibility: { $ne: 'private' } },
            { visibility: 'private', createdByUserId: req.user!.objectId },
          ],
        }).lean(),
        CoverageModel.find({ workspaceId, deletedAt: null, status: 'active' }).lean(),
        MaintenancePlanModel.find({ workspaceId, deletedAt: null, active: true }).lean(),
        ReminderLogModel.find({ workspaceId, channel: 'in-app' }).lean(),
      ]);

      const assetNameMap = new Map(assets.map((a) => [a.clientId, a.name]));
      const horizonWarranty = addDays(today, ws.settings.health.warrantyExpiringDays);
      const horizonService = addDays(today, ws.settings.health.serviceDueSoonDays);

      const candidates: Array<{
        key: string;
        kind: (typeof REMINDER_KINDS)[number];
        dueDate: string;
        assetId: string | null;
        maintenancePlanId: string | null;
        coverageId: string | null;
        title: string;
      }> = [];

      for (const cov of coverages) {
        if (hiddenPrivateIds.has(cov.assetId)) continue;
        if (!cov.endDate) continue;
        if (cov.kind === 'return-window' && cov.endDate >= today && cov.endDate <= horizonService) {
          candidates.push({
            key: `rw:${cov.clientId}:${cov.endDate}`,
            kind: 'return-window-ending',
            dueDate: cov.endDate,
            assetId: cov.assetId,
            maintenancePlanId: null,
            coverageId: cov.clientId,
            title: `Return window closing for ${assetNameMap.get(cov.assetId) ?? 'asset'}`,
          });
        } else if (cov.endDate >= today && cov.endDate <= horizonWarranty) {
          candidates.push({
            key: `cov:${cov.clientId}:${cov.endDate}`,
            kind: 'warranty-ending',
            dueDate: cov.endDate,
            assetId: cov.assetId,
            maintenancePlanId: null,
            coverageId: cov.clientId,
            title: `Coverage ending soon for ${assetNameMap.get(cov.assetId) ?? 'asset'}`,
          });
        }
      }

      for (const plan of plans) {
        if (plan.assetId && hiddenPrivateIds.has(plan.assetId)) continue;
        if (plan.nextDueDate <= horizonService) {
          candidates.push({
            key: `mp:${plan.clientId}:${plan.nextDueDate}`,
            kind: 'service-due',
            dueDate: plan.nextDueDate,
            assetId: plan.assetId,
            maintenancePlanId: plan.clientId,
            coverageId: null,
            title: `${plan.title}${plan.assetId ? ` (${assetNameMap.get(plan.assetId) ?? 'Asset'})` : ' (Property)'}`,
          });
        }
      }

      const logByKey = new Map(
        logs.map((l) => [
          `${l.kind}:${l.assetId ?? ''}:${l.maintenancePlanId ?? ''}:${l.coverageId ?? ''}:${l.dueDate}`,
          l,
        ])
      );

      const items = candidates.map((c) => {
        const lk = `${c.kind}:${c.assetId ?? ''}:${c.maintenancePlanId ?? ''}:${c.coverageId ?? ''}:${c.dueDate}`;
        const existingLog = logByKey.get(lk);
        return {
          ...c,
          status: existingLog?.status ?? 'shown',
          logClientId: existingLog?.clientId ?? null,
        };
      });

      res.json({ data: items });
    })
  );

  router.post(
    '/workspaces/:wid/reminders/action',
    requireAuth,
    requireWorkspaceRole('viewer'),
    validateBody(
      z.object({
        kind: z.enum(REMINDER_KINDS),
        dueDate: calendarDateSchema,
        title: z.string().min(1).max(200),
        assetId: uuidSchema.nullable().default(null),
        maintenancePlanId: uuidSchema.nullable().default(null),
        coverageId: uuidSchema.nullable().default(null),
        action: z.enum(['snooze', 'dismiss', 'done']),
        snoozeDays: z.number().int().min(1).max(90).optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const body = req.body as {
        kind: (typeof REMINDER_KINDS)[number];
        dueDate: string;
        title: string;
        assetId: string | null;
        maintenancePlanId: string | null;
        coverageId: string | null;
        action: 'snooze' | 'dismiss' | 'done';
        snoozeDays?: number;
      };

      const nextStatus =
        body.action === 'snooze'
          ? 'snoozed'
          : body.action === 'dismiss'
            ? 'dismissed'
            : 'done';

      const doc = await ReminderLogModel.findOneAndUpdate(
        {
          workspaceId,
          targetUserId: req.user!.objectId,
          assetId: body.assetId,
          maintenancePlanId: body.maintenancePlanId,
          coverageId: body.coverageId,
          kind: body.kind,
          dueDate: body.dueDate,
          channel: 'in-app',
        },
        {
          $set: {
            title: body.title,
            status: nextStatus,
            snoozedUntil:
              body.action === 'snooze'
                ? new Date(Date.now() + (body.snoozeDays ?? 3) * 86_400_000)
                : null,
          },
          $setOnInsert: {
            clientId: crypto.randomUUID(),
          },
        },
        { upsert: true, new: true }
      );

      res.json({ data: doc });
    })
  );

  return router;
}
