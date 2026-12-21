import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { ALLOWED_DOCUMENT_MIME_TYPES, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from '@lifto/shared';
import { env } from '../../config/env.js';
import { requireAuth } from '../../middleware/auth.js';
import { documentUploadMiddleware } from '../../middleware/upload.js';
import { validateBody } from '../../middleware/validate.js';
import { requireWorkspaceRole } from '../../middleware/workspaceAuth.js';
import {
  AssetModel,
  AuditLogModel,
  DocumentModel,
  OutboxJobModel,
  PurchaseModel,
  ServiceLogModel,
} from '../../models/index.js';
import {
  createStorageProvider,
  LocalDiskStorageProvider,
  type StorageProvider,
} from '../../providers/storage/StorageProvider.js';
import { hmacVerify, sha256Hex } from '../../utils/crypto.js';
import {
  ApiError,
  asyncHandler,
  BadRequestError,
  ConflictError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  UnprocessableError,
} from '../../utils/errors.js';
import { detectMagicMimeType, isAllowedImageDerivativeMime } from '../../utils/magicBytes.js';
import { getHiddenPrivateAssetIdSet, recomputeAndPersistAssetHealth } from '../../utils/privacy.js';

function parseUuidArrayField(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string' && v.length > 0);
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

export function createDocumentsRouter(
  storage: StorageProvider = createStorageProvider()
): Router {
  const router = Router();
  const localDiskFallback =
    storage.backend === 'local-disk' ? storage : new LocalDiskStorageProvider(env.LOCAL_STORAGE_DIR);

  function resolveDocumentStorage(docBackend: string): StorageProvider {
    if (docBackend === storage.backend) {
      return storage;
    }
    if (docBackend === 'local-disk') {
      return localDiskFallback;
    }
    throw new ServiceUnavailableError(
      `Document is safely stored in "${docBackend}" storage which is currently unconfigured or paused. Original files remain preserved.`,
      'STORAGE_BACKEND_UNAVAILABLE'
    );
  }

  router.get(
    '/workspaces/:wid/documents',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);

      const docs = await DocumentModel.find({
        workspaceId,
        deletedAt: null,
        uploadState: 'active',
      })
        .sort({ ingestedAt: -1 })
        .lean();

      const visibleDocs = docs.filter(
        (d) => !d.assetIds.some((id) => hiddenPrivateIds.has(id))
      );

      res.json({
        data: visibleDocs.map((d) => ({
          ...d,
          uploadedByUserId: String(d.uploadedByUserId),
          hasPreview: Boolean(d.previewKey),
          hasThumbnail: Boolean(d.thumbnailKey),
          ingestedAt: d.ingestedAt.toISOString(),
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
          deletedAt: null,
        })),
      });
    })
  );

  router.post(
    '/workspaces/:wid/documents',
    requireAuth,
    requireWorkspaceRole('editor'),
    documentUploadMiddleware,
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const mainFile = files?.file?.[0];
      if (!mainFile) {
        throw new BadRequestError('Multipart field "file" is required', 'FILE_REQUIRED');
      }
      if (mainFile.size <= 0 || mainFile.size > MAX_DOCUMENT_BYTES) {
        throw new ApiError(413, 'FILE_TOO_LARGE', 'File must be between 1 byte and 10 MB');
      }

      const detectedMime = detectMagicMimeType(mainFile.buffer);
      if (!detectedMime || !(ALLOWED_DOCUMENT_MIME_TYPES as readonly string[]).includes(detectedMime)) {
        throw new ApiError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Rejected file: only verified JPEG, PNG, WebP, HEIC/HEIF, or PDF files are permitted (SVG/HTML prohibited)'
        );
      }

      const serverSha256 = sha256Hex(mainFile.buffer);
      const expectedSha256 = typeof req.body?.sha256 === 'string' ? req.body.sha256.toLowerCase() : undefined;
      if (expectedSha256 && expectedSha256 !== serverSha256) {
        throw new UnprocessableError('Uploaded file bytes do not match client SHA-256 hash', 'HASH_MISMATCH');
      }

      // Independent validation for optional preview & thumbnail derivatives
      const previewFile = files?.preview?.[0];
      let previewMime: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
      let previewSha256: string | null = null;
      if (previewFile) {
        if (previewFile.size > 2 * 1024 * 1024) {
          throw new ApiError(413, 'PREVIEW_TOO_LARGE', 'Preview image exceeds 2 MB limit');
        }
        const detectedPrev = detectMagicMimeType(previewFile.buffer);
        if (!isAllowedImageDerivativeMime(detectedPrev)) {
          throw new ApiError(415, 'INVALID_PREVIEW_TYPE', 'Preview must be a valid JPEG, PNG, or WebP image');
        }
        previewMime = detectedPrev;
        previewSha256 = sha256Hex(previewFile.buffer);
      }

      const thumbFile = files?.thumbnail?.[0];
      let thumbnailSha256: string | null = null;
      if (thumbFile) {
        if (thumbFile.size > 256 * 1024) {
          throw new ApiError(413, 'THUMBNAIL_TOO_LARGE', 'Thumbnail image exceeds 256 KB limit');
        }
        const detectedThumb = detectMagicMimeType(thumbFile.buffer);
        if (!isAllowedImageDerivativeMime(detectedThumb)) {
          throw new ApiError(415, 'INVALID_THUMBNAIL_TYPE', 'Thumbnail must be a valid JPEG, PNG, or WebP image');
        }
        thumbnailSha256 = sha256Hex(thumbFile.buffer);
      }

      const clientId = typeof req.body?.clientId === 'string' && req.body.clientId
        ? req.body.clientId
        : crypto.randomUUID();

      // Idempotency check
      const existing = await DocumentModel.findOne({ workspaceId, clientId, deletedAt: null });
      if (existing && existing.uploadState === 'active') {
        res.status(200).json({ data: existing });
        return;
      }

      const docTypeRaw = typeof req.body?.documentType === 'string' ? req.body.documentType : 'invoice';
      const documentType = (DOCUMENT_TYPES as readonly string[]).includes(docTypeRaw)
        ? (docTypeRaw as (typeof DOCUMENT_TYPES)[number])
        : 'invoice';

      const assetIds = parseUuidArrayField(req.body?.assetIds);
      const purchaseIds = parseUuidArrayField(req.body?.purchaseIds);
      const propertyIds = parseUuidArrayField(req.body?.propertyIds);

      let extraction: Record<string, unknown> = { ocrStatus: 'none' };
      if (typeof req.body?.extraction === 'string') {
        try {
          extraction = JSON.parse(req.body.extraction) as Record<string, unknown>;
        } catch {
          // ignore malformed extraction json
        }
      }

      const baseKey = `workspaces/${workspaceId}/documents/${clientId}`;
      const storageKey = `${baseKey}/original`;
      const previewKey = previewFile ? `${baseKey}/preview` : null;
      const thumbnailKey = thumbFile ? `${baseKey}/thumb` : null;

      // Phase 1: Insert pending-upload record in MongoDB BEFORE writing bytes to object storage
      const docRecord = await DocumentModel.create({
        clientId,
        workspaceId,
        uploadedByUserId: req.user!.objectId,
        assetIds,
        purchaseIds,
        propertyIds,
        documentType,
        originalFilename: mainFile.originalname || `document-${clientId}`,
        mimeType: detectedMime,
        sizeBytes: mainFile.size,
        sha256: serverSha256,
        storageBackend: storage.backend,
        storageKey,
        previewKey,
        previewMimeType: previewMime,
        previewSha256,
        thumbnailKey,
        thumbnailSha256,
        uploadState: 'pending-upload',
        extraction,
        integrity: {
          status: 'unchecked',
          lastCheckedAt: new Date(),
        },
        auditRecent: [
          {
            at: new Date(),
            action: 'ingested',
            actor: req.user!.name,
            detail: `${mainFile.originalname} (${mainFile.size} bytes)`,
          },
        ],
      });

      const uploadedKeys: string[] = [];
      try {
        // Phase 2: Upload bytes to R2 or local-disk adapter
        await storage.putObject({
          key: storageKey,
          body: mainFile.buffer,
          contentType: detectedMime,
        });
        uploadedKeys.push(storageKey);

        if (previewFile && previewKey && previewMime) {
          await storage.putObject({
            key: previewKey,
            body: previewFile.buffer,
            contentType: previewMime,
          });
          uploadedKeys.push(previewKey);
        }

        if (thumbFile && thumbnailKey) {
          await storage.putObject({
            key: thumbnailKey,
            body: thumbFile.buffer,
            contentType: 'image/jpeg',
          });
          uploadedKeys.push(thumbnailKey);
        }

        // Phase 3: Transition MongoDB Document to active
        docRecord.uploadState = 'active';
        docRecord.uploadedAt = new Date();
        await docRecord.save();

        await AuditLogModel.create({
          clientId: crypto.randomUUID(),
          workspaceId,
          entityType: 'document',
          entityId: clientId,
          at: new Date(),
          action: 'ingested',
          actorUserId: req.user!.objectId,
          actorLabel: req.user!.name,
          detail: `${mainFile.originalname} (${serverSha256.slice(0, 12)})`,
        });

        for (const aId of assetIds) {
          await recomputeAndPersistAssetHealth(workspaceId, aId);
        }

        res.status(201).json({
          data: {
            ...docRecord.toObject(),
            hasPreview: Boolean(docRecord.previewKey),
            hasThumbnail: Boolean(docRecord.thumbnailKey),
            ingestedAt: docRecord.ingestedAt.toISOString(),
            createdAt: docRecord.createdAt.toISOString(),
            updatedAt: docRecord.updatedAt.toISOString(),
          },
        });
      } catch (err) {
        // Compensate on failure: clean up storage keys + mark or delete pending DB row
        await storage.deleteObjects(uploadedKeys).catch(async () => {
          await OutboxJobModel.create({
            jobType: 'storage-orphan-delete',
            payload: { keys: uploadedKeys, workspaceId, documentClientId: clientId },
            status: 'pending',
          }).catch(() => undefined);
        });
        await DocumentModel.deleteOne({ _id: docRecord._id }).catch(() => undefined);
        throw err;
      }
    })
  );

  router.get(
    '/workspaces/:wid/documents/:id/download-url',
    requireAuth,
    requireWorkspaceRole('viewer'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      if (doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
        throw new NotFoundError('Document not found');
      }

      const variant =
        req.query.variant === 'preview' && doc.previewKey
          ? 'preview'
          : req.query.variant === 'thumbnail' && doc.thumbnailKey
            ? 'thumbnail'
            : 'original';
      const disposition = req.query.disposition === 'attachment' ? 'attachment' : 'inline';
      const key =
        variant === 'preview'
          ? doc.previewKey!
          : variant === 'thumbnail'
            ? doc.thumbnailKey!
            : doc.storageKey;
      const contentType =
        variant === 'preview'
          ? doc.previewMimeType ?? 'image/jpeg'
          : variant === 'thumbnail'
            ? 'image/jpeg'
            : doc.mimeType;

      const targetStorage = resolveDocumentStorage(doc.storageBackend);
      const signed = await targetStorage.getDownloadUrl({
        workspaceId,
        documentId: doc.clientId,
        variant,
        key,
        contentType,
        filename: doc.originalFilename,
        disposition,
        expiresSeconds: 300,
        sizeBytes: variant === 'original' ? doc.sizeBytes : undefined,
      });

      res.json(signed);
    })
  );

  // Local-disk dev/test signed streaming route (R2 bypasses this using direct Cloudflare presigned URLs)
  router.get(
    '/workspaces/:wid/documents/:id/stream',
    asyncHandler(async (req, res) => {
      const workspaceId = req.params.wid;
      const docId = req.params.id;
      const variant = String(req.query.variant ?? 'original');
      const disposition = req.query.disposition === 'attachment' ? 'attachment' : 'inline';
      const exp = Number(req.query.exp ?? 0);
      const sig = String(req.query.sig ?? '');

      if (!exp || Math.floor(Date.now() / 1000) > exp) {
        throw new UnauthorizedError('Download signature expired', 'URL_EXPIRED');
      }
      const payload = `${workspaceId}:${docId}:${variant}:${disposition}:${exp}`;
      if (!hmacVerify(payload, sig, env.JWT_ACCESS_SECRET)) {
        throw new UnauthorizedError('Invalid download signature', 'INVALID_SIGNATURE');
      }

      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: docId,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const key =
        variant === 'preview' && doc.previewKey
          ? doc.previewKey
          : variant === 'thumbnail' && doc.thumbnailKey
            ? doc.thumbnailKey
            : doc.storageKey;
      const contentType =
        variant === 'preview'
          ? doc.previewMimeType ?? 'image/jpeg'
          : variant === 'thumbnail'
            ? 'image/jpeg'
            : doc.mimeType;

      const targetStorage = resolveDocumentStorage(doc.storageBackend);
      const buffer = await targetStorage.getObjectBuffer(key);
      const safeName = doc.originalFilename.replace(/["\\\r\n;]/g, '_');
      res.removeHeader('X-Frame-Options');
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; frame-ancestors 'self' ${env.CLIENT_URL};`
      );
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(buffer);
    })
  );

  router.post(
    '/workspaces/:wid/documents/:id/verify-integrity',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      if (doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
        throw new NotFoundError('Document not found');
      }

      let status: 'verified' | 'mismatch' | 'file-missing' = 'verified';
      let computedSha: string | undefined;

      try {
        const targetStorage = resolveDocumentStorage(doc.storageBackend);
        const bytes = await targetStorage.getObjectBuffer(doc.storageKey);
        computedSha = sha256Hex(bytes);
        if (computedSha !== doc.sha256) {
          status = 'mismatch';
        }
      } catch {
        status = 'file-missing';
      }

      const now = new Date();
      doc.integrity = {
        status,
        lastCheckedAt: now,
        lastComputedSha256: computedSha,
      };
      doc.auditRecent = [
        ...doc.auditRecent.slice(-49),
        {
          at: now,
          action:
            status === 'verified'
              ? 'integrity-verified'
              : status === 'mismatch'
                ? 'integrity-mismatch'
                : 'integrity-file-missing',
          actor: req.user!.name,
          detail: computedSha ? `SHA-256 ${computedSha.slice(0, 12)}` : undefined,
        },
      ];
      await doc.save();

      await AuditLogModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        entityType: 'document',
        entityId: doc.clientId,
        at: now,
        action:
          status === 'verified'
            ? 'integrity-verified'
            : status === 'mismatch'
              ? 'integrity-mismatch'
              : 'integrity-file-missing',
        actorUserId: req.user!.objectId,
        actorLabel: req.user!.name,
      });

      for (const aId of doc.assetIds) {
        await recomputeAndPersistAssetHealth(workspaceId, aId);
      }

      res.json({ data: doc.integrity });
    })
  );

  router.patch(
    '/workspaces/:wid/documents/:id/links',
    requireAuth,
    requireWorkspaceRole('editor'),
    validateBody(
      z.object({
        linkAssetIds: z.array(z.string()).optional(),
        unlinkAssetIds: z.array(z.string()).optional(),
        linkPurchaseIds: z.array(z.string()).optional(),
        unlinkPurchaseIds: z.array(z.string()).optional(),
      })
    ),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      if (doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
        throw new NotFoundError('Document not found');
      }

      const body = req.body as {
        linkAssetIds?: string[];
        unlinkAssetIds?: string[];
        linkPurchaseIds?: string[];
        unlinkPurchaseIds?: string[];
      };

      const nextAssets = new Set(doc.assetIds);
      (body.linkAssetIds ?? []).forEach((id) => nextAssets.add(id));
      (body.unlinkAssetIds ?? []).forEach((id) => nextAssets.delete(id));
      doc.assetIds = [...nextAssets];

      const nextPurchases = new Set(doc.purchaseIds);
      (body.linkPurchaseIds ?? []).forEach((id) => nextPurchases.add(id));
      (body.unlinkPurchaseIds ?? []).forEach((id) => nextPurchases.delete(id));
      doc.purchaseIds = [...nextPurchases];

      await doc.save();
      res.json({ data: doc });
    })
  );

  router.delete(
    '/workspaces/:wid/documents/:id/extracted-text',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      if (doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
        throw new NotFoundError('Document not found');
      }

      doc.extraction.rawText = null;
      doc.extraction.rawTextClearedAt = new Date();
      await doc.save();

      await AuditLogModel.create({
        clientId: crypto.randomUUID(),
        workspaceId,
        entityType: 'document',
        entityId: doc.clientId,
        at: new Date(),
        action: 'raw-text-cleared',
        actorUserId: req.user!.objectId,
        actorLabel: req.user!.name,
      });

      res.json({ data: doc });
    })
  );

  router.delete(
    '/workspaces/:wid/documents/:id',
    requireAuth,
    requireWorkspaceRole('editor'),
    asyncHandler(async (req, res) => {
      const workspaceId = req.workspace!.clientId;
      const doc = await DocumentModel.findOne({
        workspaceId,
        clientId: req.params.id,
        deletedAt: null,
        uploadState: 'active',
      });
      if (!doc) throw new NotFoundError('Document not found');

      const hiddenPrivateIds = await getHiddenPrivateAssetIdSet(workspaceId, req.user!.objectId);
      if (doc.assetIds.some((id) => hiddenPrivateIds.has(id))) {
        throw new NotFoundError('Document not found');
      }

      const activeAssetsCount = await AssetModel.countDocuments({
        workspaceId,
        clientId: { $in: doc.assetIds },
        deletedAt: null,
      });
      if (activeAssetsCount > 0 && req.query.force !== 'true') {
        throw new ConflictError(
          'Document is still linked to active assets. Pass ?force=true to unlink and delete.',
          'STILL_REFERENCED'
        );
      }

      await AssetModel.updateMany(
        { workspaceId, primaryDocumentId: doc.clientId },
        { $set: { primaryDocumentId: null } }
      );
      await PurchaseModel.updateMany(
        { workspaceId, documentIds: doc.clientId },
        { $pull: { documentIds: doc.clientId } }
      );
      await ServiceLogModel.updateMany(
        { workspaceId, documentIds: doc.clientId },
        { $pull: { documentIds: doc.clientId } }
      );

      const ts = new Date();
      doc.uploadState = 'deleted';
      doc.deletedAt = ts;
      await doc.save();

      const targetStorage = resolveDocumentStorage(doc.storageBackend);
      await targetStorage
        .deleteObjects(
          [doc.storageKey, doc.previewKey ?? '', doc.thumbnailKey ?? ''].filter(Boolean),
          { releasedBytes: doc.sizeBytes }
        )
        .catch(() => undefined);

      res.status(204).end();
    })
  );

  return router;
}
