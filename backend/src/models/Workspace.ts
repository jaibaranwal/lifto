import mongoose, { Schema, type Document as MongoDoc, type Types } from 'mongoose';

export interface IWorkspace extends MongoDoc {
  clientId: string;
  name: string;
  type: 'personal' | 'household';
  ownerUserId: Types.ObjectId;
  currency: string;
  locale: string;
  timezone: string;
  settings: {
    health: {
      warrantyExpiringDays: number;
      returnWindowAlertDays: number;
      serviceDueSoonDays: number;
    };
    ai: {
      cloudOcrEnabled: boolean;
      assistantEnabled: boolean;
      monthlyCreditCap: number;
    };
  };
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceSchema = new Schema<IWorkspace>(
  {
    clientId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: ['personal', 'household'], default: 'household' },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    currency: { type: String, default: 'INR', uppercase: true, minlength: 3, maxlength: 3 },
    locale: { type: String, default: 'en-IN' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    settings: {
      health: {
        warrantyExpiringDays: { type: Number, default: 30 },
        returnWindowAlertDays: { type: Number, default: 7 },
        serviceDueSoonDays: { type: Number, default: 14 },
      },
      ai: {
        cloudOcrEnabled: { type: Boolean, default: false },
        assistantEnabled: { type: Boolean, default: false },
        monthlyCreditCap: { type: Number, default: 100 },
      },
    },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'workspaces' }
);

export const WorkspaceModel = mongoose.model<IWorkspace>('Workspace', WorkspaceSchema);

export interface IWorkspaceMembership extends MongoDoc {
  clientId: string;
  workspaceId: string; // Workspace.clientId (UUIDv4)
  userId: Types.ObjectId | null;
  invitedEmail: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  status: 'invited' | 'active' | 'revoked';
  inviteTokenHash: string | null;
  inviteExpiresAt: Date | null;
  invitedByUserId: Types.ObjectId;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceMembershipSchema = new Schema<IWorkspaceMembership>(
  {
    clientId: { type: String, required: true, unique: true },
    workspaceId: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    invitedEmail: { type: String, required: true, lowercase: true, trim: true },
    role: { type: String, enum: ['owner', 'admin', 'editor', 'viewer'], required: true },
    status: { type: String, enum: ['invited', 'active', 'revoked'], default: 'invited' },
    inviteTokenHash: { type: String, default: null, select: false },
    inviteExpiresAt: { type: Date, default: null },
    invitedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    acceptedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'workspacememberships' }
);

// Partial unique indexes (V1.0.1 P0.3) allowing multiple pending invites while guaranteeing unique active membership per user & unique pending invite per email
WorkspaceMembershipSchema.index(
  { workspaceId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      userId: { $type: 'objectId' },
      status: { $in: ['active', 'invited'] },
    },
  }
);
WorkspaceMembershipSchema.index(
  { workspaceId: 1, invitedEmail: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'invited' },
  }
);
WorkspaceMembershipSchema.index({ workspaceId: 1, status: 1 });
WorkspaceMembershipSchema.index({ userId: 1, status: 1 });

export const WorkspaceMembershipModel = mongoose.model<IWorkspaceMembership>(
  'WorkspaceMembership',
  WorkspaceMembershipSchema
);

export interface ISubscriptionEntitlement extends MongoDoc {
  workspaceId: string;
  planTier: 'local-free' | 'cloud-individual' | 'household-plus';
  status: 'active' | 'past-due' | 'grace-readonly' | 'cancelled';
  billingProvider?: string | null;
  providerCustomerId?: string | null;
  providerSubId?: string | null;
  storageQuotaBytes: number;
  maxMembers: number;
  maxProperties: number;
  monthlyAiCredits: number;
  currentPeriodEnd?: Date | null;
  gracePeriodEndsAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SubscriptionEntitlementSchema = new Schema<ISubscriptionEntitlement>(
  {
    workspaceId: { type: String, required: true, unique: true },
    planTier: {
      type: String,
      enum: ['local-free', 'cloud-individual', 'household-plus'],
      default: 'cloud-individual',
    },
    status: {
      type: String,
      enum: ['active', 'past-due', 'grace-readonly', 'cancelled'],
      default: 'active',
    },
    billingProvider: { type: String, default: null },
    providerCustomerId: { type: String, default: null },
    providerSubId: { type: String, default: null },
    storageQuotaBytes: { type: Number, default: 2 * 1024 * 1024 * 1024 },
    maxMembers: { type: Number, default: 5 },
    maxProperties: { type: Number, default: 5 },
    monthlyAiCredits: { type: Number, default: 100 },
    currentPeriodEnd: { type: Date, default: null },
    gracePeriodEndsAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'subscriptionentitlements' }
);

export const SubscriptionEntitlementModel = mongoose.model<ISubscriptionEntitlement>(
  'SubscriptionEntitlement',
  SubscriptionEntitlementSchema
);
