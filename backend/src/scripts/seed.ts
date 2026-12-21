import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { addMonths, getTodayInTimezone } from '@lifto/shared';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import {
  AssetModel,
  CoverageModel,
  LocationModel,
  MaintenancePlanModel,
  PropertyModel,
  SubscriptionEntitlementModel,
  UserModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
} from '../models/index.js';
import { recomputeAndPersistAssetHealth } from '../utils/privacy.js';

async function seed() {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set to seed development data');
  }
  await connectDatabase(env.MONGODB_URI);

  const email = 'sample-owner@lifto.local';
  let user = await UserModel.findOne({ email });
  if (!user) {
    user = await UserModel.create({
      name: 'Aarav Patel (Sample User)',
      email,
      passwordHash: await bcrypt.hash('LiftoSamplePassword123!', 10),
      emailVerified: true,
    });
  }

  const wsId = crypto.randomUUID();
  const ws = await WorkspaceModel.create({
    clientId: wsId,
    name: 'Sample Household (Seed Fixture)',
    type: 'household',
    ownerUserId: user._id,
    currency: 'INR',
    locale: 'en-IN',
    timezone: 'Asia/Kolkata',
  });
  await WorkspaceMembershipModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    userId: user._id,
    invitedEmail: email,
    role: 'owner',
    status: 'active',
    invitedByUserId: user._id,
    acceptedAt: new Date(),
  });
  await SubscriptionEntitlementModel.create({ workspaceId: wsId });

  const prop = await PropertyModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    name: 'Bengaluru Apartment (Sample)',
    type: 'primary-home',
    address: '100 Feet Road, Indiranagar',
  });
  const room = await LocationModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    propertyId: prop.clientId,
    parentLocationId: null,
    name: 'Kitchen',
    kind: 'room',
  });

  const today = getTodayInTimezone('Asia/Kolkata');
  const asset = await AssetModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    createdByUserId: user._id,
    visibility: 'workspace',
    propertyId: prop.clientId,
    locationId: room.clientId,
    name: 'Inverter Refrigerator (Sample)',
    brand: 'LG',
    model: 'GL-T322',
    category: 'appliance',
    lifecycleState: 'owned',
    acquisitionDate: addMonths(today, -8),
    purchasePriceMinor: 3499000,
    currency: 'INR',
    verified: true,
    verifiedAt: new Date(),
  });

  await CoverageModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    assetId: asset.clientId,
    kind: 'manufacturer-warranty',
    provider: 'LG India',
    startDate: addMonths(today, -8),
    endDate: addMonths(today, 16),
    durationMonths: 24,
    source: 'user',
    status: 'active',
  });

  await MaintenancePlanModel.create({
    clientId: crypto.randomUUID(),
    workspaceId: wsId,
    assetId: asset.clientId,
    propertyId: prop.clientId,
    title: 'Coil cleaning & seal check',
    kind: 'recurring',
    intervalMonths: 6,
    nextDueDate: addMonths(today, 1),
    currency: 'INR',
    active: true,
  });

  await recomputeAndPersistAssetHealth(wsId, asset.clientId);
  console.log(`Seeded sample development workspace "${ws.name}" (${ws.clientId})`);
  await disconnectDatabase();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
