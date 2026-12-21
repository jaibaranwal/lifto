import mongoose, { Schema, type Document as MongoDoc } from 'mongoose';
import { LOCATION_KINDS, PROPERTY_TYPES } from '@lifto/shared';

export interface IProperty extends MongoDoc {
  clientId: string;
  workspaceId: string;
  name: string;
  type: (typeof PROPERTY_TYPES)[number];
  address?: string;
  notes?: string;
  documentIds: string[];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const PropertySchema = new Schema<IProperty>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    type: { type: String, enum: PROPERTY_TYPES, default: 'primary-home' },
    address: { type: String, trim: true, maxlength: 300 },
    notes: { type: String, maxlength: 2000 },
    documentIds: { type: [String], default: [] },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'properties' }
);

PropertySchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });

export const PropertyModel = mongoose.model<IProperty>('Property', PropertySchema);

export interface ILocation extends MongoDoc {
  clientId: string;
  workspaceId: string;
  propertyId: string;
  parentLocationId: string | null;
  name: string;
  kind: (typeof LOCATION_KINDS)[number];
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const LocationSchema = new Schema<ILocation>(
  {
    clientId: { type: String, required: true },
    workspaceId: { type: String, required: true },
    propertyId: { type: String, required: true },
    parentLocationId: { type: String, default: null },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    kind: { type: String, enum: LOCATION_KINDS, default: 'room' },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'locations' }
);

LocationSchema.index({ workspaceId: 1, clientId: 1 }, { unique: true });
LocationSchema.index({ workspaceId: 1, propertyId: 1 });

export const LocationModel = mongoose.model<ILocation>('Location', LocationSchema);
