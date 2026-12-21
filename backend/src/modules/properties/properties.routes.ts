import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { LOCATION_KINDS, PROPERTY_TYPES, uuidSchema } from '@lifto/shared';
import { requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireWorkspaceRole } from '../../middleware/workspaceAuth.js';
import { AssetModel, LocationModel, PropertyModel } from '../../models/index.js';
import { asyncHandler, NotFoundError } from '../../utils/errors.js';

const DEFAULT_ROOMS = [
  { name: 'Living Room', kind: 'room' as const },
  { name: 'Kitchen', kind: 'room' as const },
  { name: 'Bedroom', kind: 'room' as const },
  { name: 'Storage', kind: 'storage' as const },
];

export function createPropertiesRouter(): Router {
  const router = Router();

  router.get(
    '/workspaces/:wid/properties',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const rows = await PropertyModel.find({
        workspaceId: req.workspace!.clientId,
        deletedAt: null,
      })
        .sort({ name: 1 })
        .lean();

      res.json({
        data: rows.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.post(
    '/workspaces/:wid/properties',
    requireAuth,
    requireWorkspaceRole('admin'),
    validateBody(
      z.object({
        clientId: uuidSchema.optional(),
        name: z.string().trim().min(1).max(80),
        type: z.enum(PROPERTY_TYPES).default('primary-home'),
        address: z.string().trim().max(300).optional(),
        notes: z.string().max(2000).optional(),
        createDefaultRooms: z.boolean().optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const body = req.body as {
        clientId?: string;
        name: string;
        type: (typeof PROPERTY_TYPES)[number];
        address?: string;
        notes?: string;
        createDefaultRooms?: boolean;
      };
      const workspaceId = req.workspace!.clientId;
      const clientId = body.clientId ?? crypto.randomUUID();

      const existing = await PropertyModel.findOne({ workspaceId, clientId, deletedAt: null });
      if (existing) {
        res.status(200).json({ data: existing });
        return;
      }

      const property = await PropertyModel.create({
        clientId,
        workspaceId,
        name: body.name,
        type: body.type,
        address: body.address,
        notes: body.notes,
        documentIds: [],
      });

      if (body.createDefaultRooms) {
        await LocationModel.insertMany(
          DEFAULT_ROOMS.map((room) => ({
            clientId: crypto.randomUUID(),
            workspaceId,
            propertyId: property.clientId,
            parentLocationId: null,
            name: room.name,
            kind: room.kind,
          }))
        );
      }

      res.status(201).json({
        data: {
          ...property.toObject(),
          createdAt: property.createdAt.toISOString(),
          updatedAt: property.updatedAt.toISOString(),
          deletedAt: null,
        },
      });
    })
  );

  router.patch(
    '/workspaces/:wid/properties/:id',
    requireAuth,
    requireWorkspaceRole('admin'),
    validateBody(
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        type: z.enum(PROPERTY_TYPES).optional(),
        address: z.string().trim().max(300).optional(),
        notes: z.string().max(2000).optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const prop = await PropertyModel.findOne({
        workspaceId: req.workspace!.clientId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!prop) throw new NotFoundError('Property not found');

      const patch = req.body as {
        name?: string;
        type?: (typeof PROPERTY_TYPES)[number];
        address?: string;
        notes?: string;
      };
      if (patch.name !== undefined) prop.name = patch.name;
      if (patch.type !== undefined) prop.type = patch.type;
      if (patch.address !== undefined) prop.address = patch.address;
      if (patch.notes !== undefined) prop.notes = patch.notes;
      await prop.save();

      res.json({
        data: {
          ...prop.toObject(),
          createdAt: prop.createdAt.toISOString(),
          updatedAt: prop.updatedAt.toISOString(),
        },
      });
    })
  );

  router.delete(
    '/workspaces/:wid/properties/:id',
    requireAuth,
    requireWorkspaceRole('admin'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const prop = await PropertyModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!prop) throw new NotFoundError('Property not found');

      const ts = new Date();
      prop.deletedAt = ts;
      await prop.save();
      await LocationModel.updateMany(
        { workspaceId, propertyId: prop.clientId, deletedAt: null },
        { $set: { deletedAt: ts } }
      );
      await AssetModel.updateMany(
        { workspaceId, propertyId: prop.clientId, deletedAt: null },
        { $set: { propertyId: null, locationId: null } }
      );

      res.status(204).end();
    })
  );

  // ---- Locations ----
  router.get(
    '/workspaces/:wid/locations',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const propertyId = typeof req.query.propertyId === 'string' ? req.query.propertyId : undefined;
      const rows = await LocationModel.find({
        workspaceId: req.workspace!.clientId,
        deletedAt: null,
        ...(propertyId ? { propertyId } : {}),
      })
        .sort({ name: 1 })
        .lean();

      res.json({
        data: rows.map((l) => ({
          ...l,
          createdAt: l.createdAt.toISOString(),
          updatedAt: l.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.get(
    '/workspaces/:wid/properties/:id/locations',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const rows = await LocationModel.find({
        workspaceId: req.workspace!.clientId,
        propertyId: req.params.id,
        deletedAt: null,
      })
        .sort({ name: 1 })
        .lean();

      res.json({
        data: rows.map((l) => ({
          ...l,
          createdAt: l.createdAt.toISOString(),
          updatedAt: l.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.post(
    '/workspaces/:wid/properties/:id/locations',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        clientId: uuidSchema.optional(),
        parentLocationId: uuidSchema.nullable().default(null),
        name: z.string().trim().min(1).max(80),
        kind: z.enum(LOCATION_KINDS).default('room'),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const propertyId = req.params.id;
      const prop = await PropertyModel.findOne({ workspaceId, clientId: propertyId, deletedAt: null });
      if (!prop) throw new NotFoundError('Property not found');

      const body = req.body as {
        clientId?: string;
        parentLocationId: string | null;
        name: string;
        kind: (typeof LOCATION_KINDS)[number];
      };
      const clientId = body.clientId ?? crypto.randomUUID();
      const loc = await LocationModel.create({
        clientId,
        workspaceId,
        propertyId,
        parentLocationId: body.parentLocationId,
        name: body.name,
        kind: body.kind,
      });

      res.status(201).json({
        data: {
          ...loc.toObject(),
          createdAt: loc.createdAt.toISOString(),
          updatedAt: loc.updatedAt.toISOString(),
          deletedAt: null,
        },
      });
    })
  );

  router.patch(
    '/workspaces/:wid/locations/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        name: z.string().trim().min(1).max(80).optional(),
        parentLocationId: uuidSchema.nullable().optional(),
        kind: z.enum(LOCATION_KINDS).optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const loc = await LocationModel.findOne({
        workspaceId: req.workspace!.clientId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!loc) throw new NotFoundError('Location not found');

      const patch = req.body as {
        name?: string;
        parentLocationId?: string | null;
        kind?: (typeof LOCATION_KINDS)[number];
      };
      if (patch.name !== undefined) loc.name = patch.name;
      if (patch.parentLocationId !== undefined) loc.parentLocationId = patch.parentLocationId;
      if (patch.kind !== undefined) loc.kind = patch.kind;
      await loc.save();

      res.json({
        data: {
          ...loc.toObject(),
          createdAt: loc.createdAt.toISOString(),
          updatedAt: loc.updatedAt.toISOString(),
        },
      });
    })
  );

  router.delete(
    '/workspaces/:wid/locations/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const loc = await LocationModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
      });
      if (!loc) throw new NotFoundError('Location not found');

      const ts = new Date();
      loc.deletedAt = ts;
      await loc.save();
      await AssetModel.updateMany(
        { workspaceId, locationId: loc.clientId, deletedAt: null },
        { $set: { locationId: null } }
      );
      res.status(204).end();
    })
  );

  return router;
}
