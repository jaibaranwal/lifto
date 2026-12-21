import mongoose, { Schema, type Document as MongoDoc, type Types } from 'mongoose';
import { ALLOWED_DOCUMENT_MIME_TYPES, DOCUMENT_TYPES, MAX_DOCUMENT_BYTES } from '@lifto/shared';

export interface IDocument extends MongoDoc {
  clientId: string;
  workspaceId: string;
  uploadedByUserId: Types.ObjectId;
  assetIds: string[];
  purchaseIds: string[];
  propertyIds: string[];
  documentType: (typeof DOCUMENT_TYPES)[number];
  originalFilename: string;
  mimeType: (typeof ALLOWED_DOCUMENT_MIME_TYPES)[number];
  sizeBytes: number;
  sha256: string;
  storageBackend: 'filebase' | 'r2' | 's3' | 'local-disk';
  storageKey: string;
  previewKey?: string | null;
  previewMimeType?: 'image/jpeg' | 'image/png' | 'image/webp' | null;
  previewSha256?: string | null;
  thumbnailKey?: string | null;
  thumbnailSha256?: string | null;
  uploadState: 'pending-upload' | 'active' | 'orphan-cleanup' | 'superseded' | 'deleted';
  ingestedAt: Date;
  uploadedAt?: Date;
  supersedesId: string | null;
  extraction: {
    ocrStatus: 'none' | 'pending' | 'succeeded' | 'failed' | 'skipped';
    ocrProvider?: string;
    ocrConfidence?: number;
    extractedAt?: Date;
    rawText?: string | null;
    rawTextTruncated?: boolean;
    rawTextClearedAt?: Date | null;
  };
  integrity: {
    status: 'unchecked' | 'verified' | 'mismatch' | 'file-missing';
    lastCheckedAt?: Date;
    lastComputedSha256?: string;
  };
  authenticity: {
    status: 'not-verified' | 'verified' | 'failed' | 'not-applicable';
    method?: string;
    checkedAt?: Date;
    reference?: string;
  };
  auditRecent: Array<{
    at: Date;
    action: string;
    actor: string;
    detail?: string;
  }>;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const DocumentSchema = new Schema<IDocument>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    uploadedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assetIds: { type: [String], default: [] },
    purchaseIds: { type: [String], default: [] },
    propertyIds: { type: [String], default: [] },
    documentType: { type: String, enum: DOCUMENT_TYPES, default: 'invoice' },
    originalFilename: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, enum: ALLOWED_DOCUMENT_MIME_TYPES, required: true },
    sizeBytes: { type: Number, required: true, min: 1, max: MAX_DOCUMENT_BYTES },
    sha256: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    storageBackend: { type: String, enum: ['filebase', 'r2', 's3', 'local-disk'], required: true },
    storageKey: { type: String, required: true },
    previewKey: { type: String, default: null },
    previewMimeType: { type: String, enum: ['image/jpeg', 'image/png', 'image/webp', null], default: null },
    previewSha256: { type: String, default: null },
    thumbnailKey: { type: String, default: null },
    thumbnailSha256: { type: String, default: null },
    uploadState: {
      type: String,
      enum: ['pending-upload', 'active', 'orphan-cleanup', 'superseded', 'deleted'],
      default: 'pending-upload',
    },
    ingestedAt: { type: Date, default: Date.now },
    uploadedAt: { type: Date },
    supersedesId: { type: String, default: null },
    extraction: {
      ocrStatus: {
        type: String,
        enum: ['none', 'pending', 'succeeded', 'failed', 'skipped'],
        default: 'none',
      },
      ocrProvider: String,
      ocrConfidence: Number,
      extractedAt: Date,
      rawText: { type: String, maxlength: 65536, default: null },
      rawTextTruncated: Boolean,
      rawTextClearedAt: { type: Date, default: null },
    },
    integrity: {
      status: {
        type: String,
        enum: ['unchecked', 'verified', 'mismatch', 'file-missing'],
        default: 'unchecked',
      },
      lastCheckedAt: Date,
      lastComputedSha256: String,
    },
    authenticity: {
      status: {
        type: String,
        enum: ['not-verified', 'verified', 'failed', 'not-applicable'],
        default: 'not-verified',
      },
      method: String,
      checkedAt: Date,
      reference: String,
    },
    auditRecent: {
      type: [
        {
          at: { type: Date, required: true },
          action: { type: String, required: true },
          actor: { type: String, default: 'user' },
          detail: String,
        },
      ],
      default: [],
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'documents' }
);

DocumentSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
DocumentSchema.index({ workspaceId: 1, assetIds: 1 });
DocumentSchema.index({ workspaceId: 1, sha256: 1 });
DocumentSchema.index({ uploadState: 1, createdAt: 1 });
DocumentSchema.index({ originalFilename: 'text', 'extraction.rawText': 'text' });

export const DocumentModel = mongoose.model<IDocument>('Document', DocumentSchema);
