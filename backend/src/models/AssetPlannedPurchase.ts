import mongoose, { Schema, type Document as MongoDoc, type Types } from 'mongoose';
import { ASSET_CATEGORIES, ASSET_LIFECYCLE_STATES } from '@lifto/shared';

export interface IAsset extends Omit<MongoDoc, 'model'> {
  clientId: string;
  workspaceId: string;
  createdByUserId: Types.ObjectId;
  visibility: 'workspace' | 'private';
  custodianUserId?: Types.ObjectId | null;
  custodianLabel?: string;
  propertyId: string | null;
  locationId: string | null;
  locationHistory: Array<{
    fromPropertyId?: string | null;
    fromLocationId?: string | null;
    toPropertyId?: string | null;
    toLocationId?: string | null;
    movedAt: Date;
    movedByLabel?: string;
    movedByUserId?: Types.ObjectId;
  }>;
  purchaseId: string | null;
  purchaseLineItemId: string | null;
  name: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  barcode?: string;
  category: (typeof ASSET_CATEGORIES)[number];
  lifecycleState: (typeof ASSET_LIFECYCLE_STATES)[number];
  replacedByAssetId?: string | null;
  acquisitionDate: string;
  purchasePriceMinor?: number;
  currency: string;
  noWarrantyExpected: boolean;
  noDocumentExpected: boolean;
  primaryDocumentId: string | null;
  photoDocumentId: string | null;
  ocrStatus: 'none' | 'pending' | 'succeeded' | 'failed' | 'skipped';
  ocrConfidence?: number;
  verified: boolean;
  verifiedAt: Date | null;
  editedAfterOcr: string[];
  healthSnapshot?: {
    warranty: string;
    service: string;
    integrity: string;
    attention: string;
    primaryReasonCode: string;
    primaryReason: string;
    computedForDate: string;
    computedAt: Date;
  };
  tags: string[];
  notes?: string;
  version: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AssetSchema = new Schema<IAsset>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    visibility: { type: String, enum: ['workspace', 'private'], default: 'workspace' },
    custodianUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    custodianLabel: { type: String, trim: true, maxlength: 80 },
    propertyId: { type: String, default: null },
    locationId: { type: String, default: null },
    locationHistory: {
      type: [
        {
          fromPropertyId: { type: String, default: null },
          fromLocationId: { type: String, default: null },
          toPropertyId: { type: String, default: null },
          toLocationId: { type: String, default: null },
          movedAt: { type: Date, required: true },
          movedByLabel: { type: String },
          movedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
        },
      ],
      default: [],
    },
    purchaseId: { type: String, default: null },
    purchaseLineItemId: { type: String, default: null },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    brand: { type: String, trim: true, maxlength: 80 },
    model: { type: String, trim: true, maxlength: 80 },
    serialNumber: { type: String, trim: true, maxlength: 80 },
    barcode: { type: String, trim: true, maxlength: 80 },
    category: { type: String, enum: ASSET_CATEGORIES, required: true },
    lifecycleState: { type: String, enum: ASSET_LIFECYCLE_STATES, default: 'owned' },
    replacedByAssetId: { type: String, default: null },
    acquisitionDate: { type: String, required: true },
    purchasePriceMinor: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true, minlength: 3, maxlength: 3 },
    noWarrantyExpected: { type: Boolean, default: false },
    noDocumentExpected: { type: Boolean, default: false },
    primaryDocumentId: { type: String, default: null },
    photoDocumentId: { type: String, default: null },
    ocrStatus: {
      type: String,
      enum: ['none', 'pending', 'succeeded', 'failed', 'skipped'],
      default: 'none',
    },
    ocrConfidence: { type: Number, min: 0, max: 1 },
    verified: { type: Boolean, default: false },
    verifiedAt: { type: Date, default: null },
    editedAfterOcr: { type: [String], default: [] },
    healthSnapshot: {
      warranty: String,
      service: String,
      integrity: String,
      attention: String,
      primaryReasonCode: String,
      primaryReason: String,
      computedForDate: String,
      computedAt: Date,
    },
    tags: { type: [String], default: [] },
    notes: { type: String, maxlength: 2000 },
    version: { type: Number, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'assets' }
);

AssetSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
AssetSchema.index({ workspaceId: 1, deletedAt: 1, lifecycleState: 1, createdAt: -1 });
AssetSchema.index({ workspaceId: 1, propertyId: 1, locationId: 1 });
AssetSchema.index({ workspaceId: 1, 'healthSnapshot.attention': 1, 'healthSnapshot.computedForDate': 1 });
AssetSchema.index({ name: 'text', brand: 'text', model: 'text', serialNumber: 'text', tags: 'text' });

export const AssetModel = mongoose.model<IAsset>('Asset', AssetSchema);

export interface IPlannedPurchase extends MongoDoc {
  clientId: string;
  workspaceId: string;
  createdByUserId: Types.ObjectId;
  visibility: 'workspace' | 'private';
  targetPropertyId: string | null;
  targetLocationId: string | null;
  name: string;
  category: (typeof ASSET_CATEGORIES)[number];
  priority: 'low' | 'medium' | 'high';
  expectedPriceMinor?: number;
  budgetMinor?: number;
  currency: string;
  status: 'planned' | 'researching' | 'ready' | 'purchased' | 'cancelled';
  convertedAssetId: string | null;
  notes?: string;
  version: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PlannedPurchaseSchema = new Schema<IPlannedPurchase>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    visibility: { type: String, enum: ['workspace', 'private'], default: 'workspace' },
    targetPropertyId: { type: String, default: null },
    targetLocationId: { type: String, default: null },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    category: { type: String, enum: ASSET_CATEGORIES, default: 'other' },
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    expectedPriceMinor: { type: Number, min: 0 },
    budgetMinor: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true },
    status: {
      type: String,
      enum: ['planned', 'researching', 'ready', 'purchased', 'cancelled'],
      default: 'planned',
    },
    convertedAssetId: { type: String, default: null },
    notes: { type: String, maxlength: 2000 },
    version: { type: Number, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'plannedpurchases' }
);

PlannedPurchaseSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });

export const PlannedPurchaseModel = mongoose.model<IPlannedPurchase>(
  'PlannedPurchase',
  PlannedPurchaseSchema
);

export interface IPurchaseLineItem {
  lineItemId: string;
  description: string;
  quantity: number;
  unitPriceMinor?: number;
  totalMinor?: number;
  linkedAssetIds: string[];
}

export interface IPurchase extends MongoDoc {
  clientId: string;
  workspaceId: string;
  createdByUserId: Types.ObjectId;
  sellerName?: string;
  sellerTaxId?: string;
  invoiceNumber?: string;
  purchaseDate: string;
  subtotalMinor?: number;
  taxAmountMinor?: number;
  totalAmountMinor?: number;
  currency: string;
  paymentMethodHint?: string;
  documentIds: string[];
  lineItems: IPurchaseLineItem[];
  notes?: string;
  version: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseSchema = new Schema<IPurchase>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerName: { type: String, trim: true, maxlength: 120 },
    sellerTaxId: { type: String, trim: true, maxlength: 40 },
    invoiceNumber: { type: String, trim: true, maxlength: 60 },
    purchaseDate: { type: String, required: true },
    subtotalMinor: { type: Number, min: 0 },
    taxAmountMinor: { type: Number, min: 0 },
    totalAmountMinor: { type: Number, min: 0 },
    currency: { type: String, default: 'INR', uppercase: true },
    paymentMethodHint: { type: String, trim: true, maxlength: 60 },
    documentIds: { type: [String], default: [] },
    lineItems: {
      type: [
        {
          lineItemId: { type: String, required: true },
          description: { type: String, required: true, trim: true, maxlength: 200 },
          quantity: { type: Number, default: 1 },
          unitPriceMinor: { type: Number, min: 0 },
          totalMinor: { type: Number, min: 0 },
          linkedAssetIds: { type: [String], default: [] },
        },
      ],
      default: [],
    },
    notes: { type: String, maxlength: 2000 },
    version: { type: Number, default: 1 },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'purchases' }
);

PurchaseSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
PurchaseSchema.index({ workspaceId: 1, purchaseDate: -1 });

export const PurchaseModel = mongoose.model<IPurchase>('Purchase', PurchaseSchema);
