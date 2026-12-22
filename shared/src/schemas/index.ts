import { z } from 'zod';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  ASSET_CATEGORIES,
  ASSET_LIFECYCLE_STATES,
  COVERAGE_KINDS,
  LOCATION_KINDS,
  MAX_DOCUMENT_BYTES,
  MAX_RAW_TEXT_CHARS,
  PROPERTY_TYPES,
  SERVICE_LOG_TYPES,
} from '../constants.js';
import { isValidCalendarDate } from '../dates.js';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const calendarDateSchema = z
  .string()
  .refine(isValidCalendarDate, 'Must be a valid calendar date (YYYY-MM-DD)');

export const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Must be a 3-letter ISO currency code');

export const minorUnitsSchema = z
  .number()
  .int('Amount must be stored in integer minor units')
  .min(0, 'Amount cannot be negative');

export const healthThresholdsSchema = z.object({
  warrantyExpiringDays: z.number().int().min(1).max(180).default(30),
  returnWindowAlertDays: z.number().int().min(1).max(60).default(7),
  serviceDueSoonDays: z.number().int().min(1).max(90).default(14),
});

export const aiWorkspaceSettingsSchema = z.object({
  cloudOcrEnabled: z.boolean().default(false),
  assistantEnabled: z.boolean().default(false),
  monthlyCreditCap: z.number().int().min(0).max(100_000).default(100),
});

export const workspaceSettingsSchema = z.object({
  health: healthThresholdsSchema.default({
    warrantyExpiringDays: 30,
    returnWindowAlertDays: 7,
    serviceDueSoonDays: 14,
  }),
  ai: aiWorkspaceSettingsSchema.optional(),
});

export const workspaceRecordSchema = z.object({
  clientId: uuidSchema,
  name: z.string().trim().min(1, 'Workspace name is required').max(80),
  type: z.enum(['personal', 'household']).default('household'),
  currency: currencySchema.default('INR'),
  locale: z.string().trim().min(2).max(20).default('en-IN'),
  timezone: z.string().trim().min(2).max(60).default('Asia/Kolkata'),
  ownerUserId: z.string().nullable().default(null),
  settings: workspaceSettingsSchema.default({
    health: {
      warrantyExpiringDays: 30,
      returnWindowAlertDays: 7,
      serviceDueSoonDays: 14,
    },
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const propertyRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  name: z.string().trim().min(1, 'Property name is required').max(80),
  type: z.enum(PROPERTY_TYPES).default('primary-home'),
  address: z.string().trim().max(300).optional(),
  notes: z.string().max(2000).optional(),
  documentIds: z.array(uuidSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const locationRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  propertyId: uuidSchema,
  parentLocationId: uuidSchema.nullable().default(null),
  name: z.string().trim().min(1, 'Location name is required').max(80),
  kind: z.enum(LOCATION_KINDS).default('room'),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const healthSnapshotSchema = z.object({
  warranty: z.enum(['active', 'expiring-soon', 'expired', 'not-applicable', 'unknown']),
  service: z.enum(['ok', 'due-soon', 'overdue', 'not-applicable']),
  integrity: z.enum([
    'no-document',
    'not-applicable',
    'unchecked',
    'verified',
    'mismatch',
    'file-missing',
  ]),
  attention: z.enum(['green', 'yellow', 'red', 'grey']),
  primaryReasonCode: z.string(),
  primaryReason: z.string(),
  computedForDate: calendarDateSchema,
  computedAt: z.string(),
});

export const locationMoveEntrySchema = z.object({
  fromPropertyId: uuidSchema.nullable().optional(),
  fromLocationId: uuidSchema.nullable().optional(),
  toPropertyId: uuidSchema.nullable().optional(),
  toLocationId: uuidSchema.nullable().optional(),
  movedAt: z.string(),
  movedByLabel: z.string().optional(),
});

export const assetRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  visibility: z.enum(['workspace', 'private']).default('workspace'),
  custodianLabel: z.string().trim().max(80).optional(),
  propertyId: uuidSchema.nullable().default(null),
  locationId: uuidSchema.nullable().default(null),
  locationHistory: z.array(locationMoveEntrySchema).default([]),
  purchaseId: uuidSchema.nullable().default(null),
  purchaseLineItemId: z.string().nullable().default(null),
  name: z.string().trim().min(1, 'Asset name is required').max(120),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  serialNumber: z.string().trim().max(80).optional(),
  barcode: z.string().trim().max(80).optional(),
  category: z.enum(ASSET_CATEGORIES),
  lifecycleState: z.enum(ASSET_LIFECYCLE_STATES).default('owned'),
  replacedByAssetId: uuidSchema.nullable().optional(),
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
  healthSnapshot: healthSnapshotSchema.optional(),
  tags: z.array(z.string().trim().max(32)).max(10).default([]),
  notes: z.string().max(2000).optional(),
  version: z.number().int().min(1).default(1),
  syncState: z.enum(['local', 'syncing', 'synced', 'failed']).default('local'),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const plannedPurchaseRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  visibility: z.enum(['workspace', 'private']).default('workspace'),
  targetPropertyId: uuidSchema.nullable().default(null),
  targetLocationId: uuidSchema.nullable().default(null),
  name: z.string().trim().min(1, 'Name is required').max(120),
  category: z.enum(ASSET_CATEGORIES).default('other'),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  expectedPriceMinor: minorUnitsSchema.optional(),
  budgetMinor: minorUnitsSchema.optional(),
  currency: currencySchema.default('INR'),
  status: z.enum(['planned', 'researching', 'ready', 'purchased', 'cancelled']).default('planned'),
  convertedAssetId: uuidSchema.nullable().default(null),
  notes: z.string().max(2000).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const purchaseLineItemSchema = z.object({
  lineItemId: z.string().min(1),
  description: z.string().trim().min(1).max(200),
  quantity: z.number().min(0.01).default(1),
  unitPriceMinor: minorUnitsSchema.optional(),
  totalMinor: minorUnitsSchema.optional(),
  linkedAssetIds: z.array(uuidSchema).default([]),
});

export const purchaseRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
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
  version: z.number().int().min(1).default(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const documentAuditEntrySchema = z.object({
  at: z.string(),
  action: z.enum([
    'ingested',
    'linked',
    'unlinked',
    'integrity-verified',
    'integrity-mismatch',
    'integrity-file-missing',
    'extraction-run',
    'raw-text-cleared',
    'authenticity-checked',
    'superseded',
    'deleted',
  ]),
  actor: z.string().default('user'),
  detail: z.string().optional(),
});

export const documentExtractionSchema = z.object({
  ocrStatus: z.enum(['none', 'pending', 'succeeded', 'failed', 'skipped']).default('none'),
  ocrProvider: z.string().optional(),
  ocrConfidence: z.number().min(0).max(1).optional(),
  extractedAt: z.string().optional(),
  rawText: z.string().max(MAX_RAW_TEXT_CHARS).nullable().optional(),
  rawTextTruncated: z.boolean().optional(),
  rawTextClearedAt: z.string().nullable().optional(),
});

export const documentRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  assetIds: z.array(uuidSchema).default([]),
  purchaseIds: z.array(uuidSchema).default([]),
  propertyIds: z.array(uuidSchema).default([]),
  documentType: z.enum([
    'invoice',
    'warranty-card',
    'manual',
    'insurance',
    'service-receipt',
    'condition-photo',
    'other',
  ]),
  originalFilename: z.string().trim().min(1).max(200),
  mimeType: z.enum(ALLOWED_DOCUMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_DOCUMENT_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  storageBackend: z.enum(['indexeddb', 'filebase', 'r2', 's3', 'local-disk']).default('indexeddb'),
  hasPreview: z.boolean().default(false),
  hasThumbnail: z.boolean().default(false),
  ingestedAt: z.string(),
  status: z.enum(['active', 'superseded', 'deleted']).default('active'),
  supersedesId: uuidSchema.nullable().default(null),
  extraction: documentExtractionSchema.default({ ocrStatus: 'none' }),
  integrity: z.object({
    status: z.enum(['unchecked', 'verified', 'mismatch', 'file-missing']).default('unchecked'),
    lastCheckedAt: z.string().optional(),
    lastComputedSha256: z.string().optional(),
  }),
  authenticity: z
    .object({
      status: z
        .enum(['not-verified', 'verified', 'failed', 'not-applicable'])
        .default('not-verified'),
      method: z.string().optional(),
      checkedAt: z.string().optional(),
      reference: z.string().optional(),
    })
    .default({ status: 'not-verified' }),
  auditRecent: z.array(documentAuditEntrySchema).default([]),
  syncState: z.enum(['local', 'syncing', 'synced', 'failed']).default('local'),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const coverageRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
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
  status: z.enum(['active', 'claimed', 'expired', 'cancelled']).default('active'),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable().default(null),
});

export const maintenancePlanRecordSchema = z
  .object({
    clientId: uuidSchema,
    workspaceId: uuidSchema,
    assetId: uuidSchema.nullable().default(null),
    propertyId: uuidSchema.nullable().default(null),
    title: z.string().trim().min(1, 'Plan title is required').max(120),
    kind: z.enum(['recurring', 'one-time']).default('recurring'),
    intervalMonths: z.number().int().min(1).max(120).optional(),
    nextDueDate: calendarDateSchema,
    lastCompletedDate: calendarDateSchema.optional(),
    assignedMemberLabel: z.string().trim().max(80).optional(),
    estimatedCostMinor: minorUnitsSchema.optional(),
    currency: currencySchema.default('INR'),
    active: z.boolean().default(true),
    notes: z.string().max(1000).optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    deletedAt: z.string().nullable().default(null),
  })
  .refine((v) => Boolean(v.assetId || v.propertyId), {
    message: 'Maintenance plan must reference an asset or a property',
  });

export const serviceLogRecordSchema = z
  .object({
    clientId: uuidSchema,
    workspaceId: uuidSchema,
    assetId: uuidSchema.nullable().default(null),
    propertyId: uuidSchema.nullable().default(null),
    maintenancePlanId: uuidSchema.nullable().default(null),
    type: z.enum(SERVICE_LOG_TYPES).default('maintenance'),
    serviceDate: calendarDateSchema,
    provider: z.string().trim().max(120).optional(),
    performedByLabel: z.string().trim().max(80).optional(),
    description: z.string().trim().min(1, 'Description is required').max(1000),
    costMinor: minorUnitsSchema.optional(),
    currency: currencySchema.default('INR'),
    coveredByCoverageId: uuidSchema.nullable().default(null),
    outcome: z.enum(['resolved', 'pending', 'replaced', 'rejected']).default('resolved'),
    documentIds: z.array(uuidSchema).default([]),
    createdAt: z.string(),
    updatedAt: z.string(),
    deletedAt: z.string().nullable().default(null),
  })
  .refine((v) => Boolean(v.assetId || v.propertyId), {
    message: 'Service log must reference an asset or a property',
  });

export const timelineEventRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  assetId: uuidSchema.nullable().default(null),
  propertyId: uuidSchema.nullable().default(null),
  type: z.string().min(1),
  occurredAt: z.string(),
  title: z.string().min(1).max(160),
  detail: z.record(z.unknown()).optional(),
  refType: z.string().optional(),
  refId: z.string().optional(),
  system: z.boolean().default(true),
});

export const auditLogRecordSchema = z.object({
  clientId: uuidSchema,
  workspaceId: uuidSchema,
  entityType: z.string(),
  entityId: z.string(),
  at: z.string(),
  action: z.string(),
  actor: z.string().default('user'),
  detail: z.string().optional(),
});

export const backupManifestSchema = z.object({
  app: z.literal('lifto'),
  schemaVersion: z.number().int().min(1).max(4),
  exportedAt: z.string(),
  workspace: z.object({
    clientId: uuidSchema,
    name: z.string(),
  }),
  counts: z.record(z.number().int().min(0)),
  totalOriginalBytes: z.number().int().min(0),
});

export type WorkspaceRecord = z.infer<typeof workspaceRecordSchema>;
export type PropertyRecord = z.infer<typeof propertyRecordSchema>;
export type LocationRecord = z.infer<typeof locationRecordSchema>;
export type AssetRecord = z.infer<typeof assetRecordSchema>;
export type PlannedPurchaseRecord = z.infer<typeof plannedPurchaseRecordSchema>;
export type PurchaseRecord = z.infer<typeof purchaseRecordSchema>;
export type PurchaseLineItem = z.infer<typeof purchaseLineItemSchema>;
export type DocumentRecord = z.infer<typeof documentRecordSchema>;
export type CoverageRecord = z.infer<typeof coverageRecordSchema>;
export type MaintenancePlanRecord = z.infer<typeof maintenancePlanRecordSchema>;
export type ServiceLogRecord = z.infer<typeof serviceLogRecordSchema>;
export type TimelineEventRecord = z.infer<typeof timelineEventRecordSchema>;
export type AuditLogRecord = z.infer<typeof auditLogRecordSchema>;
export type HealthSnapshot = z.infer<typeof healthSnapshotSchema>;
export type BackupManifest = z.infer<typeof backupManifestSchema>;

export type ExtractedField<T = string | number | null> = {
  value: T;
  confidence: number;
  source: string | null;
};

export interface InvoiceLineItemDraft {
  description: string;
  qty: number;
  amountMinor: number | null;
  currency: string;
}

export interface InvoiceDraft {
  fields: {
    name: ExtractedField<string | null>;
    brand: ExtractedField<string | null>;
    model: ExtractedField<string | null>;
    serialNumber: ExtractedField<string | null>;
    category: ExtractedField<string | null>;
    purchaseDate: ExtractedField<string | null>;
    purchasePriceMinor: ExtractedField<number | null> & { currency: string };
    taxAmountMinor: ExtractedField<number | null>;
    sellerName: ExtractedField<string | null>;
    sellerTaxId: ExtractedField<string | null>;
    invoiceNumber: ExtractedField<string | null>;
    warrantyMonths: ExtractedField<number | null>;
    returnWindowDays: ExtractedField<number | null>;
  };
  lineItems: InvoiceLineItemDraft[];
  rawText: string;
  ocrProvider: string;
  status: 'needs-review' | 'no-embedded-text' | 'failed';
  warning?: string;
}

// ---- Stage B Shared Auth, Membership, AI & Billing Contracts ----
export const registerInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.string().trim().email('Valid email is required').max(160),
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
});

export const loginInputSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const inviteMemberInputSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['admin', 'editor', 'viewer']),
});

export const assistantQueryInputSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  consentConfirmed: z.literal(true, {
    errorMap: () => ({ message: 'Explicit cloud AI consent is required.' }),
  }),
});

export interface AssistantCitation {
  type: 'asset' | 'document' | 'purchase' | 'coverage' | 'maintenance-plan' | 'service-log' | 'property';
  clientId: string;
  title: string;
}

export interface AssistantQueryResult {
  answer: string;
  citations: AssistantCitation[];
  creditsUsed: number;
  model: string;
  provider: string;
  deterministicSummary: {
    ownedAssetsCount: number;
    expiringWarrantiesCount: number;
    overdueMaintenanceCount: number;
  };
}

export interface WorkspaceMemberDto {
  clientId: string;
  workspaceId: string;
  userId: string | null;
  name: string | null;
  invitedEmail: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  status: 'invited' | 'active' | 'revoked';
  acceptedAt?: string | null;
  inviteExpiresAt?: string | null;
}

export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  onboardingCompleted: boolean;
  authProviders: Array<'password' | 'google'>;
  hasPassword: boolean;
  avatarUrl?: string | null;
  preferences: {
    theme: 'light' | 'dark' | 'system';
    defaultCurrency: string;
    locale: string;
  };
  createdAt: string;
}

export const onboardingInputSchema = z.object({
  workspaceName: z.string().trim().min(1, 'Workspace name is required').max(80),
  workspaceType: z.enum(['personal', 'household']).default('household'),
  currency: currencySchema.default('INR'),
  locale: z.string().trim().min(2).max(20).default('en-IN'),
  timezone: z.string().trim().min(2).max(64).default('Asia/Kolkata'),
});
