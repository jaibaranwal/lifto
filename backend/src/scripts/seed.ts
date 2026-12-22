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
  if (env.NODE_ENV === 'production' || process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run dev seed script in production environment.');
  }
  if (!process.argv.includes('--confirm-dev-seed') || !env.ALLOW_DEV_SEED) {
    throw new Error(
      'Dev seeding requires both ALLOW_DEV_SEED=true and the explicit --confirm-dev-seed CLI flag.'
    );
  }
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI must be set to seed development data.');
  }

  const targetDb = env.MONGODB_DB_NAME;
  if (targetDb !== 'lifto_dev' && !targetDb.endsWith('_dev') && !targetDb.endsWith('_verify')) {
    throw new Error(
      `Refusing to seed non-development database "${targetDb}". Target database must be lifto_dev or end with _dev.`
    );
  }

  await connectDatabase(env.MONGODB_URI, { dbName: targetDb });

  const oneTimePassword =
    process.env.SEED_DEV_PASSWORD || crypto.randomBytes(16).toString('base64url');
  const email = 'dev-fixture@lifto.local';
  let user = await UserModel.findOne({ email });
  if (!user) {
    user = await UserModel.create({
      name: 'Development Household',
      email,
      passwordHash: await bcrypt.hash(oneTimePassword, 12),
      authProviders: ['password'],
      emailVerified: true,
      onboardingCompleted: true,
    });
  }

  const wsId = crypto.randomUUID();
  const ws = await WorkspaceModel.create({
    clientId: wsId,
    name: 'Dev Household Fixture',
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
    name: 'Primary Residence (Dev Fixture)',
    type: 'primary-home',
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
    name: 'Inverter Refrigerator',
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
    provider: 'Manufacturer',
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
    title: 'Filter & seal inspection',
    kind: 'recurring',
    intervalMonths: 6,
    nextDueDate: addMonths(today, 1),
    currency: 'INR',
    active: true,
  });

  await recomputeAndPersistAssetHealth(wsId, asset.clientId);
  console.log(`Seeded dev fixture workspace "${ws.name}" (${ws.clientId}) in "${targetDb}".`);
  await disconnectDatabase();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
