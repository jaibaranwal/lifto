import mongoose, { Schema, type Document as MongoDoc, type Types } from 'mongoose';
import { COVERAGE_KINDS, SERVICE_LOG_TYPES } from '@lifto/shared';

export interface ICoverage extends MongoDoc {
  clientId: string;
  workspaceId: string;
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
  status: 'active' | 'claimed' | 'expired' | 'cancelled';
  version: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const CoverageSchema = new Schema<ICoverage>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    assetId: { type: String, required: true },
    kind: { type: String, enum: COVERAGE_KINDS, required: true },
    provider: { type: String, trim: true, maxlength: 120 },
    policyNumber: { type: String, trim: true, maxlength: 80 },
    startDate: String,
    endDate: String,
    durationMonths: { type: Number, min: 0, max: 240 },
    source: {
      type: String,
      enum: ['user', 'invoice', 'computed', 'verified-external'],
      default: 'user',
    },
    documentId: { type: String, default: null },
    termsSummary: { type: String, maxlength: 1000 },
    status: { type: String, enum: ['active', 'claimed', 'expired', 'cancelled'], default: 'active' },
    version: { type: Number, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'coverages' }
);

CoverageSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
CoverageSchema.index({ workspaceId: 1, assetId: 1 });
CoverageSchema.index({ workspaceId: 1, endDate: 1 });

export const CoverageModel = mongoose.model<ICoverage>('Coverage', CoverageSchema);

export interface IMaintenancePlan extends MongoDoc {
  clientId: string;
  workspaceId: string;
  assetId: string | null;
  propertyId: string | null;
  title: string;
  kind: 'recurring' | 'one-time';
  intervalMonths?: number;
  nextDueDate: string;
  lastCompletedDate?: string;
  assignedMemberUserId?: Types.ObjectId | null;
  assignedMemberLabel?: string;
  estimatedCostMinor?: number;
  currency: string;
  active: boolean;
  notes?: string;
  version: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const MaintenancePlanSchema = new Schema<IMaintenancePlan>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    assetId: { type: String, default: null },
    propertyId: { type: String, default: null },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    kind: { type: String, enum: ['recurring', 'one-time'], default: 'recurring' },
    intervalMonths: { type: Number, min: 1, max: 120 },
    nextDueDate: { type: String, required: true },
    lastCompletedDate: String,
    assignedMemberUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    assignedMemberLabel: { type: String, trim: true, maxlength: 80 },
    estimatedCostMinor: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true },
    active: { type: Boolean, default: true },
    notes: { type: String, maxlength: 1000 },
    version: { type: Number, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'maintenanceplans' }
);

MaintenancePlanSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
MaintenancePlanSchema.index({ workspaceId: 1, nextDueDate: 1, active: 1 });

export const MaintenancePlanModel = mongoose.model<IMaintenancePlan>(
  'MaintenancePlan',
  MaintenancePlanSchema
);

export interface IServiceLog extends MongoDoc {
  clientId: string;
  workspaceId: string;
  assetId: string | null;
  propertyId: string | null;
  maintenancePlanId: string | null;
  performedByMemberUserId?: Types.ObjectId | null;
  performedByLabel?: string;
  type: (typeof SERVICE_LOG_TYPES)[number];
  serviceDate: string;
  provider?: string;
  description: string;
  costMinor?: number;
  currency: string;
  coveredByCoverageId: string | null;
  outcome: 'resolved' | 'pending' | 'replaced' | 'rejected';
  documentIds: string[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceLogSchema = new Schema<IServiceLog>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    assetId: { type: String, default: null },
    propertyId: { type: String, default: null },
    maintenancePlanId: { type: String, default: null },
    performedByMemberUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    performedByLabel: { type: String, trim: true, maxlength: 80 },
    type: { type: String, enum: SERVICE_LOG_TYPES, default: 'maintenance' },
    serviceDate: { type: String, required: true },
    provider: { type: String, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 1000 },
    costMinor: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true },
    coveredByCoverageId: { type: String, default: null },
    outcome: {
      type: String,
      enum: ['resolved', 'pending', 'replaced', 'rejected'],
      default: 'resolved',
    },
    documentIds: { type: [String], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'servicelogs' }
);

ServiceLogSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
ServiceLogSchema.index({ workspaceId: 1, assetId: 1, serviceDate: -1 });
ServiceLogSchema.index({ workspaceId: 1, propertyId: 1, serviceDate: -1 });

export const ServiceLogModel = mongoose.model<IServiceLog>('ServiceLog', ServiceLogSchema);

export interface ITimelineEvent extends MongoDoc {
  clientId: string;
  workspaceId: string;
  assetId: string | null;
  propertyId: string | null;
  type: string;
  occurredAt: Date;
  actorUserId?: Types.ObjectId | null;
  title: string;
  detail?: Record<string, unknown>;
  refType?: string;
  refId?: string;
  system: boolean;
}

const TimelineEventSchema = new Schema<ITimelineEvent>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    assetId: { type: String, default: null },
    propertyId: { type: String, default: null },
    type: { type: String, required: true },
    occurredAt: { type: Date, default: Date.now },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    title: { type: String, required: true, maxlength: 160 },
    detail: { type: Schema.Types.Mixed },
    refType: String,
    refId: String,
    system: { type: Boolean, default: true },
  },
  { collection: 'timelineevents' }
);

TimelineEventSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
TimelineEventSchema.index({ workspaceId: 1, assetId: 1, occurredAt: -1 });

export const TimelineEventModel = mongoose.model<ITimelineEvent>(
  'TimelineEvent',
  TimelineEventSchema
);

export interface IAuditLog extends MongoDoc {
  clientId: string;
  workspaceId: string;
  entityType: string;
  entityId: string;
  at: Date;
  action: string;
  actorUserId?: Types.ObjectId | null;
  actorLabel: string;
  detail?: string;
}

const AuditLogSchema = new Schema<IAuditLog>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true },
    at: { type: Date, default: Date.now },
    action: { type: String, required: true },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorLabel: { type: String, default: 'user' },
    detail: String,
  },
  { collection: 'auditlogs' }
);

AuditLogSchema.index({ workspaceId: 1, entityType: 1, entityId: 1, at: -1 });

export const AuditLogModel = mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
