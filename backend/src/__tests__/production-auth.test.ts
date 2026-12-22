import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { createApp } from '../app.js';
import {
  AssetModel,
  DocumentModel,
  ensureAllIndexes,
  SubscriptionEntitlementModel,
  UserModel,
  WorkspaceMembershipModel,
  WorkspaceModel,
} from '../models/index.js';
import type { GoogleTokenVerifier, VerifiedGoogleIdentity } from '../providers/auth/GoogleOAuthProvider.js';
import { OpenAiLlmProvider } from '../providers/llm/LlmProvider.js';
import type { MailDispatchResult, MailMessageInput, MailProvider } from '../providers/mail/MailProvider.js';
import { LocalDiskStorageProvider } from '../providers/storage/StorageProvider.js';
import { sha256Hex } from '../utils/crypto.js';
import { UnauthorizedError } from '../utils/errors.js';

class SpyMailProvider implements MailProvider {
  public sent: MailMessageInput[] = [];
  constructor(private configured = true) {}
  isConfigured() {
    return this.configured;
  }
  async send(msg: MailMessageInput): Promise<MailDispatchResult> {
    this.sent.push(msg);
    if (!this.configured) {
      return { delivered: false, provider: 'none' };
    }
    return { delivered: true, provider: 'smtp', messageId: `spy-${this.sent.length}` };
  }
}

class StubGoogleVerifier implements GoogleTokenVerifier {
  readonly clientId = 'test-google-client-id.apps.googleusercontent.com';
  private tokens = new Map<string, VerifiedGoogleIdentity>();

  setToken(idToken: string, identity: VerifiedGoogleIdentity) {
    this.tokens.set(idToken, identity);
  }

  isConfigured() {
    return true;
  }

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity> {
    const identity = this.tokens.get(idToken);
    if (!identity) {
      throw new UnauthorizedError('Invalid Google ID token', 'GOOGLE_TOKEN_INVALID');
    }
    if (!identity.emailVerified) {
      throw new UnauthorizedError(
        'Google account email address must be verified',
        'GOOGLE_EMAIL_UNVERIFIED'
      );
    }
    return identity;
  }
}

const PNG_1X1 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

describe('LIFTO Production Auth, Google OAuth, Onboarding, Multi-Tenancy & Zero-Cost AI Fallback', () => {
  let mongod: MongoMemoryServer;
  let storageDir: string;
  let mailSpy: SpyMailProvider;
  let googleVerifier: StubGoogleVerifier;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    await ensureAllIndexes();
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lifto-prod-auth-'));
    mailSpy = new SpyMailProvider(true);
    googleVerifier = new StubGoogleVerifier();
    app = createApp({
      storage: new LocalDiskStorageProvider(storageDir),
      mail: mailSpy,
      llm: new OpenAiLlmProvider({ apiKey: '' }),
      googleVerifier,
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongod) await mongod.stop();
    if (storageDir) await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('provisions Google users idempotently, rejects invalid tokens, completes onboarding with empty workspace, and protects unverified takeover', async () => {
    const configRes = await request(app).get('/api/v1/auth/google/config');
    expect(configRes.status).toBe(200);
    expect(configRes.body.enabled).toBe(true);
    expect(configRes.body.clientId).toBe(googleVerifier.clientId);

    // Rejects invalid Google token & unverified Google email
    const badGoogle = await request(app)
      .post('/api/v1/auth/google')
      .send({ credential: 'invalid-google-id-token-0001' });
    expect(badGoogle.status).toBe(401);
    expect(badGoogle.body.error.code).toBe('GOOGLE_TOKEN_INVALID');

    googleVerifier.setToken('unverified-google-token-0001', {
      sub: 'g-unverified-1',
      email: 'unverified@gmail.com',
      emailVerified: false,
      name: 'Unverified Person',
    });
    const unverifiedGoogle = await request(app)
      .post('/api/v1/auth/google')
      .send({ credential: 'unverified-google-token-0001' });
    expect(unverifiedGoogle.status).toBe(401);
    expect(unverifiedGoogle.body.error.code).toBe('GOOGLE_EMAIL_UNVERIFIED');

    // First-time Google sign-in provisions 1 User, 1 empty Workspace, 1 Entitlement
    googleVerifier.setToken('valid-google-ananya-token-0001', {
      sub: 'google-sub-ananya-1',
      email: 'ananya@gmail.com',
      emailVerified: true,
      name: 'Ananya Verma',
      picture: 'https://lh3.googleusercontent.com/test-avatar',
    });
    const gAgent = request.agent(app);
    const login1 = await gAgent
      .post('/api/v1/auth/google')
      .send({ credential: 'valid-google-ananya-token-0001' });
    expect(login1.status).toBe(201);
    expect(login1.body.isNewUser).toBe(true);
    expect(login1.body.user.emailVerified).toBe(true);
    expect(login1.body.user.onboardingCompleted).toBe(false);
    expect(login1.body.user.authProviders).toEqual(['google']);
    expect(login1.body.user.hasPassword).toBe(false);

    const token1 = login1.body.accessToken as string;
    const wsRes1 = await gAgent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token1}`);
    expect(wsRes1.status).toBe(200);
    expect(wsRes1.body.data).toHaveLength(1);
    const wsId = wsRes1.body.data[0].clientId as string;

    // Zero prefilled sample assets or properties on first login
    const assetsEmpty = await gAgent
      .get(`/api/v1/workspaces/${wsId}/assets`)
      .set('Authorization', `Bearer ${token1}`);
    expect(assetsEmpty.status).toBe(200);
    expect(assetsEmpty.body.data).toHaveLength(0);

    // Repeat Google sign-in does NOT create duplicate workspace or user
    const login2 = await request(app)
      .post('/api/v1/auth/google')
      .send({ credential: 'valid-google-ananya-token-0001' });
    expect(login2.status).toBe(200);
    expect(login2.body.isNewUser).toBe(false);

    const userObj = await UserModel.findOne({ email: 'ananya@gmail.com' });
    const membershipCount = await WorkspaceMembershipModel.countDocuments({
      userId: userObj!._id,
      status: 'active',
    });
    expect(membershipCount).toBe(1);
    const entitlementCount = await SubscriptionEntitlementModel.countDocuments({ workspaceId: wsId });
    expect(entitlementCount).toBe(1);

    // First-time onboarding sets household metadata and marks onboardingCompleted=true
    const onboardRes = await gAgent
      .post('/api/v1/auth/onboarding')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        workspaceId: wsId,
        workspaceName: 'Verma Residence',
        workspaceType: 'household',
        currency: 'INR',
        locale: 'en-IN',
        timezone: 'Asia/Kolkata',
      });
    expect(onboardRes.status).toBe(200);
    expect(onboardRes.body.user.onboardingCompleted).toBe(true);
    expect(onboardRes.body.workspace.name).toBe('Verma Residence');

    // Google-only user cannot unlink Google before setting a password -> 409
    const blockedUnlink = await gAgent
      .delete('/api/v1/auth/google/link')
      .set('Authorization', `Bearer ${token1}`);
    expect(blockedUnlink.status).toBe(409);

    // Setting initial password allows unlinking Google safely
    const setPw = await gAgent
      .patch('/api/v1/users/me/password')
      .set('Authorization', `Bearer ${token1}`)
      .send({ newPassword: 'AnanyaStrongPassword1!' });
    expect(setPw.status).toBe(204);

    const unlinkOk = await gAgent
      .delete('/api/v1/auth/google/link')
      .set('Authorization', `Bearer ${token1}`);
    expect(unlinkOk.status).toBe(200);
    expect(unlinkOk.body.data.authProviders).toEqual(['password']);
    expect(unlinkOk.body.data.hasPassword).toBe(true);

    // Re-link Google account
    const relinkOk = await gAgent
      .post('/api/v1/auth/google/link')
      .set('Authorization', `Bearer ${token1}`)
      .send({ credential: 'valid-google-ananya-token-0001' });
    expect(relinkOk.status).toBe(200);
    expect(relinkOk.body.data.authProviders).toContain('google');

    // Takeover guard: unverified password registration gets passwordHash wiped once verified Google user signs in
    const victimEmail = 'takeover-target@gmail.com';
    await request(app).post('/api/v1/auth/register').send({
      name: 'Attacker Pre-Register',
      email: victimEmail,
      password: 'AttackerPassword123!',
    });

    googleVerifier.setToken('valid-google-victim-token-0001', {
      sub: 'google-sub-victim-1',
      email: victimEmail,
      emailVerified: true,
      name: 'Real Owner',
    });
    const realGoogleLogin = await request(app)
      .post('/api/v1/auth/google')
      .send({ credential: 'valid-google-victim-token-0001' });
    expect(realGoogleLogin.status).toBe(200);
    expect(realGoogleLogin.body.user.hasPassword).toBe(false);

    const attackerPasswordLogin = await request(app).post('/api/v1/auth/login').send({
      email: victimEmail,
      password: 'AttackerPassword123!',
    });
    expect(attackerPasswordLogin.status).toBe(401);
  });

  it('enforces multi-user workspace isolation, invite email checks, mass-assignment prevention, and ₹0 AI summary fallback', async () => {
    // Register & verify two completely independent users
    const userAAgent = request.agent(app);
    const userBAgent = request.agent(app);

    const regA = await userAAgent.post('/api/v1/auth/register').send({
      name: 'User Alpha',
      email: 'alpha@lifto-test.example',
      password: 'AlphaPassword123!',
    });
    const regB = await userBAgent.post('/api/v1/auth/register').send({
      name: 'User Beta',
      email: 'beta@lifto-test.example',
      password: 'BetaPassword123!',
    });

    const tokenA = regA.body.accessToken as string;
    const tokenB = regB.body.accessToken as string;

    const verifyTokenA = mailSpy.sent
      .find((m) => m.to === 'alpha@lifto-test.example' && m.subject.includes('Verify'))
      ?.text.match(/verifyToken=([a-f0-9]+)/)?.[1];
    const verifyTokenB = mailSpy.sent
      .find((m) => m.to === 'beta@lifto-test.example' && m.subject.includes('Verify'))
      ?.text.match(/verifyToken=([a-f0-9]+)/)?.[1];

    await userAAgent.post('/api/v1/auth/verify-email').send({ token: verifyTokenA! });
    await userBAgent.post('/api/v1/auth/verify-email').send({ token: verifyTokenB! });

    const wsARes = await userAAgent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenA}`);
    const wsBRes = await userBAgent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${tokenB}`);

    const widA = wsARes.body.data[0].clientId as string;
    const widB = wsBRes.body.data[0].clientId as string;
    expect(widA).not.toBe(widB);

    // User A creates asset, doc, planned purchase, and purchase
    const docAId = crypto.randomUUID();
    const docA = await userAAgent
      .post(`/api/v1/workspaces/${widA}/documents`)
      .set('Authorization', `Bearer ${tokenA}`)
      .field('clientId', docAId)
      .field('sha256', sha256Hex(PNG_1X1))
      .field('documentType', 'invoice')
      .attach('file', PNG_1X1, { filename: 'alpha-invoice.png', contentType: 'image/png' });
    expect(docA.status).toBe(201);

    const assetA = await userAAgent
      .post(`/api/v1/workspaces/${widA}/assets`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Alpha Studio Monitor',
        category: 'electronics',
        acquisitionDate: '2026-06-01',
        purchasePriceMinor: 5000000,
        currency: 'INR',
        primaryDocumentId: docAId,
        verified: true,
      });
    expect(assetA.status).toBe(201);
    const assetAId = assetA.body.data.asset.clientId as string;

    const plannedA = await userAAgent
      .post(`/api/v1/workspaces/${widA}/planned`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Planned Air Purifier', category: 'appliance', currency: 'INR', priority: 'medium' });
    expect(plannedA.status).toBe(201);
    const plannedAId = plannedA.body.data.clientId as string;

    const purchaseA = await userAAgent
      .post(`/api/v1/workspaces/${widA}/purchases`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sellerName: 'Croma',
        purchaseDate: '2026-06-01',
        totalAmountMinor: 5000000,
        currency: 'INR',
        documentIds: [docAId],
      });
    expect(purchaseA.status).toBe(201);
    const purchaseAId = purchaseA.body.data.clientId as string;

    // Cross-workspace isolation: User B MUST NOT read or mutate any record in Workspace A
    const bReadWsA = await userBAgent
      .get(`/api/v1/workspaces/${widA}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect([403, 404]).toContain(bReadWsA.status);

    const bListAssetsA = await userBAgent
      .get(`/api/v1/workspaces/${widA}/assets`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect([403, 404]).toContain(bListAssetsA.status);

    const bDownloadDocA = await userBAgent
      .get(`/api/v1/workspaces/${widA}/documents/${docAId}/download-url`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect([403, 404]).toContain(bDownloadDocA.status);

    // Cross-workspace document ref injection blocked for User B inside User B's workspace
    const bCrossAsset = await userBAgent
      .post(`/api/v1/workspaces/${widB}/assets`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        name: 'Tamper Ref',
        category: 'electronics',
        acquisitionDate: '2026-06-01',
        primaryDocumentId: docAId,
      });
    expect(bCrossAsset.status).toBe(400);
    expect(bCrossAsset.body.error.code).toBe('INVALID_DOCUMENT_REF');

    const bOwnAsset = await userBAgent
      .post(`/api/v1/workspaces/${widB}/assets`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Beta Laptop', category: 'electronics', acquisitionDate: '2026-06-01' });
    expect(bOwnAsset.status).toBe(201);

    const bCrossCov = await userBAgent
      .post(`/api/v1/workspaces/${widB}/coverages`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({
        assetId: bOwnAsset.body.data.asset.clientId,
        kind: 'manufacturer-warranty',
        documentId: docAId,
      });
    expect(bCrossCov.status).toBe(400);
    expect(bCrossCov.body.error.code).toBe('INVALID_DOCUMENT_REF');

    // Invitation meant for charlie@ cannot be accepted by beta@
    await userAAgent
      .post(`/api/v1/workspaces/${widA}/members`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ email: 'charlie@lifto-test.example', role: 'editor' });

    const charlieInviteToken = mailSpy.sent
      .find((m) => m.to === 'charlie@lifto-test.example' && m.subject.includes('Invitation'))
      ?.text.match(/inviteToken=([a-f0-9]+)/)?.[1];
    expect(charlieInviteToken).toBeTruthy();

    const wrongAccepter = await userBAgent
      .post('/api/v1/workspaces/invites/accept')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ token: charlieInviteToken });
    expect(wrongAccepter.status).toBe(403);

    // Mass-assignment prevention on PATCH /planned/:id & PATCH /purchases/:id
    const patchPlanned = await userAAgent
      .patch(`/api/v1/workspaces/${widA}/planned/${plannedAId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Updated Purifier',
        workspaceId: widB,
      });
    expect(patchPlanned.status).toBe(200);
    expect(patchPlanned.body.data.workspaceId).toBe(widA);
    expect(patchPlanned.body.data.name).toBe('Updated Purifier');

    const patchPurchase = await userAAgent
      .patch(`/api/v1/workspaces/${widA}/purchases/${purchaseAId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sellerName: 'Croma Flagship',
        workspaceId: widB,
      });
    expect(patchPurchase.status).toBe(200);
    expect(patchPurchase.body.data.workspaceId).toBe(widA);
    expect(patchPurchase.body.data.sellerName).toBe('Croma Flagship');

    // ₹0 deterministic household summary works without paid LLM API keys
    const summaryRes = await userAAgent
      .get(`/api/v1/workspaces/${widA}/assistant/summary`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.ownedAssetsCount).toBe(1);
    expect(summaryRes.body.data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(summaryRes.body.data.serviceSpendFormatted).toBeTruthy();

    const usageRes = await userAAgent
      .get(`/api/v1/workspaces/${widA}/ai/usage`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.data.aiConfigured).toBe(false);
    expect(usageRes.body.data.aiProvider).toBeNull();

    // Verify clean DB isolation count
    const wsCheck = await WorkspaceModel.findOne({ clientId: widA });
    expect(wsCheck).toBeTruthy();
    const docCheck = await DocumentModel.findOne({ clientId: docAId, workspaceId: widA });
    expect(docCheck).toBeTruthy();
    const assetCheck = await AssetModel.findOne({ clientId: assetAId, workspaceId: widA });
    expect(assetCheck).toBeTruthy();
  });

  it('blocks stuck unverified signups when production mail is unconfigured and never leaks devVerificationToken', async () => {
    const originalEnv = process.env.NODE_ENV;
    const noMailApp = createApp({
      storage: new LocalDiskStorageProvider(storageDir),
      mail: new SpyMailProvider(false),
      llm: new OpenAiLlmProvider({ apiKey: '' }),
      googleVerifier,
    });
    const withMailApp = createApp({
      storage: new LocalDiskStorageProvider(storageDir),
      mail: new SpyMailProvider(true),
      llm: new OpenAiLlmProvider({ apiKey: '' }),
      googleVerifier,
    });

    process.env.NODE_ENV = 'production';
    try {
      const blockedEmail = `prod-nomail-${crypto.randomUUID().slice(0, 6)}@example.com`;
      const blockedReg = await request(noMailApp).post('/api/v1/auth/register').send({
        name: 'Prod NoMail',
        email: blockedEmail,
        password: 'StrongPassword123!',
      });
      expect(blockedReg.status).toBe(503);
      expect(blockedReg.body.error.code).toBe('EMAIL_SIGNUP_UNAVAILABLE');
      expect(await UserModel.findOne({ email: blockedEmail })).toBeNull();

      const healthRes = await request(noMailApp).get('/api/v1/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.capabilities.emailSignupEnabled).toBe(false);

      const unknownApi = await request(noMailApp).get('/api/v1/unknown-route-404');
      expect(unknownApi.status).toBe(404);
      expect(unknownApi.body.error.code).toBe('NOT_FOUND');

      const prodReg = await request(withMailApp).post('/api/v1/auth/register').send({
        name: 'Prod Check',
        email: `prod-${crypto.randomUUID().slice(0, 6)}@example.com`,
        password: 'StrongPassword123!',
      });
      expect(prodReg.status).toBe(201);
      expect(prodReg.body.devVerificationToken).toBeUndefined();
    } finally {
      process.env.NODE_ENV = originalEnv;
    }
  });
});
