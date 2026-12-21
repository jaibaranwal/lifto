import mongoose, { Schema, type Document as MongoDoc, type Types } from 'mongoose';
import { REMINDER_KINDS } from '@lifto/shared';

export interface IReminderLog extends MongoDoc {
  clientId: string;
  workspaceId: string;
  targetUserId?: Types.ObjectId | null;
  assetId: string | null;
  maintenancePlanId: string | null;
  coverageId: string | null;
  kind: (typeof REMINDER_KINDS)[number];
  dueDate: string;
  title: string;
  channel: 'in-app' | 'email' | 'web-push';
  status:
    | 'shown'
    | 'processing'
    | 'sent'
    | 'snoozed'
    | 'dismissed'
    | 'done'
    | 'failed'
    | 'uncertain-delivery';
  snoozedUntil?: Date | null;
  sentAt?: Date | null;
  attemptCount: number;
  lastAttemptAt?: Date | null;
  nextRetryAt?: Date | null;
  providerMessageId?: string | null;
  error?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ReminderLogSchema = new Schema<IReminderLog>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    targetUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assetId: { type: String, default: null },
    maintenancePlanId: { type: String, default: null },
    coverageId: { type: String, default: null },
    kind: { type: String, enum: REMINDER_KINDS, required: true },
    dueDate: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    channel: { type: String, enum: ['in-app', 'email', 'web-push'], required: true },
    status: {
      type: String,
      enum: [
        'shown',
        'processing',
        'sent',
        'snoozed',
        'dismissed',
        'done',
        'failed',
        'uncertain-delivery',
      ],
      default: 'shown',
    },
    snoozedUntil: { type: Date, default: null },
    sentAt: { type: Date, default: null },
    attemptCount: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    nextRetryAt: { type: Date, default: null },
    providerMessageId: { type: String, default: null },
    error: { type: String, default: null },
  },
  { timestamps: true, collection: 'reminderlogs' }
);

ReminderLogSchema.index(
  {
    workspaceId: 1,
    targetUserId: 1,
    assetId: 1,
    maintenancePlanId: 1,
    coverageId: 1,
    kind: 1,
    dueDate: 1,
    channel: 1,
  },
  { unique: true }
);

export const ReminderLogModel = mongoose.model<IReminderLog>('ReminderLog', ReminderLogSchema);

export interface IQRPassport extends MongoDoc {
  clientId: string;
  workspaceId: string;
  assetId: string;
  tokenHash: string;
  tokenPrefix: string;
  visibility: 'private' | 'link';
  sharedFields: string[];
  expiresAt?: Date | null;
  revokedAt?: Date | null;
  lastViewedAt?: Date | null;
  viewCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const QRPassportSchema = new Schema<IQRPassport>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    assetId: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    tokenPrefix: { type: String, required: true },
    visibility: { type: String, enum: ['private', 'link'], default: 'private' },
    sharedFields: { type: [String], default: ['name', 'brand', 'model'] },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    lastViewedAt: { type: Date, default: null },
    viewCount: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'qrpassports' }
);

export const QRPassportModel = mongoose.model<IQRPassport>('QRPassport', QRPassportSchema);

export interface IAIUsageLedger extends Omit<MongoDoc, 'model'> {
  clientId: string;
  workspaceId: string;
  userId: Types.ObjectId;
  requestId: string;
  monthKey: string;
  feature: 'ocr-cloud' | 'assistant-chat' | 'photo-identify' | 'doc-summarize';
  provider: string;
  model: string;
  status: 'reserved' | 'settled' | 'released';
  inputTokens: number;
  outputTokens: number;
  creditsCharged: number;
  estimatedCostUsdMicros: number;
  createdAt: Date;
  updatedAt: Date;
}

const AIUsageLedgerSchema = new Schema<IAIUsageLedger>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    requestId: { type: String, required: true, unique: true },
    monthKey: { type: String, required: true },
    feature: {
      type: String,
      enum: ['ocr-cloud', 'assistant-chat', 'photo-identify', 'doc-summarize'],
      required: true,
    },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    status: { type: String, enum: ['reserved', 'settled', 'released'], default: 'reserved' },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    creditsCharged: { type: Number, default: 0 },
    estimatedCostUsdMicros: { type: Number, default: 0 },
  },
  { timestamps: true, collection: 'aiusageledgers' }
);

AIUsageLedgerSchema.index({ workspaceId: 1, monthKey: 1, status: 1 });

export const AIUsageLedgerModel = mongoose.model<IAIUsageLedger>(
  'AIUsageLedger',
  AIUsageLedgerSchema
);

export interface IOutboxJob extends MongoDoc {
  jobType: 'r2-orphan-delete' | 'storage-orphan-delete' | 'email-send' | 'health-recompute';
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'done' | 'dead';
  runAfter: Date;
  attempts: number;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const OutboxJobSchema = new Schema<IOutboxJob>(
  {
    jobType: {
      type: String,
      enum: ['r2-orphan-delete', 'storage-orphan-delete', 'email-send', 'health-recompute'],
      required: true,
    },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'processing', 'done', 'dead'], default: 'pending' },
    runAfter: { type: Date, default: Date.now },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: null },
  },
  { timestamps: true, collection: 'outboxjobs' }
);

OutboxJobSchema.index({ status: 1, runAfter: 1 });

export const OutboxJobModel = mongoose.model<IOutboxJob>('OutboxJob', OutboxJobSchema);

export interface IStorageUsage extends MongoDoc {
  provider: 'filebase' | 'local-disk' | 'r2' | 's3';
  periodKey: string;
  storedBytes: number;
  downloadBytes: number;
  classAOps: number;
  classBOps: number;
  rejectedCount: number;
  lastRejectedReason?: string | null;
  lastRejectedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const StorageUsageSchema = new Schema<IStorageUsage>(
  {
    provider: { type: String, enum: ['filebase', 'local-disk', 'r2', 's3'], required: true },
    periodKey: { type: String, required: true },
    storedBytes: { type: Number, default: 0, min: 0 },
    downloadBytes: { type: Number, default: 0, min: 0 },
    classAOps: { type: Number, default: 0, min: 0 },
    classBOps: { type: Number, default: 0, min: 0 },
    rejectedCount: { type: Number, default: 0, min: 0 },
    lastRejectedReason: { type: String, default: null },
    lastRejectedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'storageusages' }
);

StorageUsageSchema.index({ provider: 1, periodKey: 1 }, { unique: true });

export const StorageUsageModel = mongoose.model<IStorageUsage>(
  'StorageUsage',
  StorageUsageSchema
);
