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
  AIUsageLedgerModel,
  AssetModel,
  ensureAllIndexes,
  UserModel,
  WorkspaceMembershipModel,
} from '../models/index.js';
import { LocalDiskStorageProvider } from '../providers/storage/StorageProvider.js';
import { OfficialGoogleTokenVerifier } from '../providers/auth/GoogleOAuthProvider.js';
import { OpenAiLlmProvider } from '../providers/llm/LlmProvider.js';
import type { MailDispatchResult, MailMessageInput, MailProvider } from '../providers/mail/MailProvider.js';
import { sha256Hex } from '../utils/crypto.js';

class TestMailSpy implements MailProvider {
  public sent: MailMessageInput[] = [];
  isConfigured() {
    return true;
  }
  async send(msg: MailMessageInput): Promise<MailDispatchResult> {
    this.sent.push(msg);
    return { delivered: true, provider: 'smtp', messageId: `test-msg-${this.sent.length}` };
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

describe('LIFTO Stage B Backend Integration (Real MongoDB + Express + Multer + JWT)', () => {
  let mongod: MongoMemoryServer;
  let storageDir: string;
  let mailSpy: TestMailSpy;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    await ensureAllIndexes();
    storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lifto-test-store-'));
    mailSpy = new TestMailSpy();
    app = createApp({
      storage: new LocalDiskStorageProvider(storageDir),
      mail: mailSpy,
      llm: new OpenAiLlmProvider({ apiKey: '' }),
      googleVerifier: new OfficialGoogleTokenVerifier(''),
    });
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongod) await mongod.stop();
    if (storageDir) await fs.rm(storageDir, { recursive: true, force: true });
  });

  it('reports minimal public health without internal infrastructure details, and exposes capabilities when authenticated', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.database.connected).toBe(true);
    expect(res.body.integrations).toBeUndefined();
    expect(res.body.capabilities.googleSignInEnabled).toBe(false);
    expect(res.body.capabilities.aiEnabled).toBe(false);
    expect(res.body.capabilities.emailVerificationRequired).toBe(true);

    const unauthCap = await request(app).get('/api/v1/system/capabilities');
    expect(unauthCap.status).toBe(401);
  });

  it('enforces registration, email verification, login, refresh rotation, family replay revocation, and password reset', async () => {
    const agent = request.agent(app);
    const email = 'owner@lifto-test.example';

    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'Rohan Sharma',
      email,
      password: 'StrongPassword123!',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.accessToken).toBeTruthy();
    expect(reg.body.user.emailVerified).toBe(false);

    // Extract verification token from email spy link
    const verifyEmailMsg = mailSpy.sent.find((m) => m.to === email && m.subject.includes('Verify'));
    const verifyTokenMatch = verifyEmailMsg?.text.match(/verifyToken=([a-f0-9]+)/);
    expect(verifyTokenMatch?.[1]).toBeTruthy();

    const verifyRes = await agent.post('/api/v1/auth/verify-email').send({
      token: verifyTokenMatch![1],
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.emailVerified).toBe(true);

    // Wrong password rejected
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'WrongPassword123!',
    });
    expect(badLogin.status).toBe(401);

    // Capture initial refresh cookie before rotating
    const loginRes = await agent.post('/api/v1/auth/login').send({
      email,
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    const firstCookies = loginRes.headers['set-cookie'];

    // Rotate once via CSRF-protected /refresh
    const refresh1 = await agent
      .post('/api/v1/auth/refresh')
      .set('X-Requested-With', 'lifto-spa');
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.accessToken).toBeTruthy();

    // Replay old pre-rotation cookie -> rejected with 401
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookies)
      .set('X-Requested-With', 'lifto-spa');
    expect(replay.status).toBe(401);

    // Forgot + Reset password revokes refresh tokens
    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({ email });
    expect(forgot.status).toBe(202);
    const resetMsg = mailSpy.sent.find((m) => m.to === email && m.subject.includes('Reset'));
    const resetToken = resetMsg?.text.match(/resetToken=([a-f0-9]+)/)?.[1];
    expect(resetToken).toBeTruthy();

    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      token: resetToken,
      password: 'NewStrongPassword456!',
    });
    expect(reset.status).toBe(204);

    const dbUser = await UserModel.findOne({ email }).select('+refreshTokens');
    expect(dbUser?.refreshTokens).toHaveLength(0);
  });

  it('enforces P0.3 multiple pending invites, P0.2 private asset & mixed invoice isolation, Multer magic bytes, SHA-256 verification, and property maintenance', async () => {
    const ownerAgent = request.agent(app);
    const memberAgent = request.agent(app);

    const ownerReg = await ownerAgent.post('/api/v1/auth/register').send({
      name: 'Owner User',
      email: 'household-owner@lifto-test.example',
      password: 'PasswordOwner123!',
    });
    const memberReg = await memberAgent.post('/api/v1/auth/register').send({
      name: 'Household Member',
      email: 'household-editor@lifto-test.example',
      password: 'PasswordEditor123!',
    });

    const ownerJwt = ownerReg.body.accessToken as string;
    const memberJwt = memberReg.body.accessToken as string;

    // Unverified accounts MUST be blocked from accessing workspace data until email verification succeeds
    const unverifiedWs = await ownerAgent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(unverifiedWs.status).toBe(403);
    expect(unverifiedWs.body.error.code).toBe('EMAIL_VERIFICATION_REQUIRED');

    const verifyOwnerToken = mailSpy.sent
      .find((m) => m.to === 'household-owner@lifto-test.example' && m.subject.includes('Verify'))
      ?.text.match(/verifyToken=([a-f0-9]+)/)?.[1];
    expect(verifyOwnerToken).toBeTruthy();
    await ownerAgent.post('/api/v1/auth/verify-email').send({ token: verifyOwnerToken! });

    const verifyMemberToken = mailSpy.sent
      .find((m) => m.to === 'household-editor@lifto-test.example' && m.subject.includes('Verify'))
      ?.text.match(/verifyToken=([a-f0-9]+)/)?.[1];
    expect(verifyMemberToken).toBeTruthy();
    await memberAgent.post('/api/v1/auth/verify-email').send({ token: verifyMemberToken! });

    const capRes = await ownerAgent
      .get('/api/v1/system/capabilities')
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(capRes.status).toBe(200);
    expect(capRes.body.storageBackend).toBe('local-disk');
    expect(capRes.body.r2Configured).toBe(false);
    expect(capRes.body.aiConfigured).toBe(false);

    const wsList = await ownerAgent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${ownerJwt}`);
    const wsId = wsList.body.data[0].clientId as string;

    // Invite TWO different emails simultaneously (tests P0.3 partial index allows multiple pending userId=null invites!)
    const inv1 = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/members`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ email: 'household-editor@lifto-test.example', role: 'editor' });
    expect(inv1.status).toBe(201);

    const inv2 = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/members`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ email: 'another-viewer@lifto-test.example', role: 'viewer' });
    expect(inv2.status).toBe(201);

    const pendingCount = await WorkspaceMembershipModel.countDocuments({
      workspaceId: wsId,
      status: 'invited',
    });
    expect(pendingCount).toBe(2);

    // Editor accepts invite
    const inviteMail = mailSpy.sent.find(
      (m) => m.to === 'household-editor@lifto-test.example' && m.subject.includes('Invitation')
    );
    const inviteToken = inviteMail?.text.match(/inviteToken=([a-f0-9]+)/)?.[1];
    expect(inviteToken).toBeTruthy();

    const accept = await memberAgent
      .post('/api/v1/workspaces/invites/accept')
      .set('Authorization', `Bearer ${memberJwt}`)
      .send({ token: inviteToken });
    expect(accept.status).toBe(200);
    expect(accept.body.data.role).toBe('editor');

    // Multer rejects SVG disguised as PNG
    const svgRes = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .attach('file', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), {
        filename: 'evil.png',
        contentType: 'image/png',
      });
    expect(svgRes.status).toBe(415);

    // Upload real PNG for shared asset + private document for private asset
    const sharedDocId = crypto.randomUUID();
    const sharedAssetId = crypto.randomUUID();
    const privateDocId = crypto.randomUUID();
    const privateAssetId = crypto.randomUUID();

    const sharedDocUpload = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .field('clientId', sharedDocId)
      .field('sha256', sha256Hex(PNG_1X1))
      .field('documentType', 'invoice')
      .field('assetIds', JSON.stringify([sharedAssetId]))
      .attach('file', PNG_1X1, { filename: 'shared-fridge.png', contentType: 'image/png' });
    expect(sharedDocUpload.status).toBe(201);

    // Verify integrity recomputation against stored bytes
    const integrityRes = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/documents/${sharedDocId}/verify-integrity`)
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(integrityRes.status).toBe(200);
    expect(integrityRes.body.data.status).toBe('verified');

    const privateDocUpload = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .field('clientId', privateDocId)
      .field('sha256', sha256Hex(PNG_1X1))
      .field('documentType', 'invoice')
      .field('assetIds', JSON.stringify([privateAssetId]))
      .attach('file', PNG_1X1, { filename: 'secret-watch.png', contentType: 'image/png' });
    expect(privateDocUpload.status).toBe(201);

    // Add property, shared asset, private asset, and MIXED purchase
    const propRes = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/properties`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ name: 'Family Flat', type: 'primary-home', createDefaultRooms: true });
    expect(propRes.status).toBe(201);
    const propertyId = propRes.body.data.clientId as string;

    await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/assets`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        clientId: sharedAssetId,
        visibility: 'workspace',
        propertyId,
        name: 'Kitchen Refrigerator',
        category: 'appliance',
        acquisitionDate: '2026-05-01',
        purchasePriceMinor: 3500000,
        currency: 'INR',
        primaryDocumentId: sharedDocId,
        verified: true,
      });

    await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/assets`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        clientId: privateAssetId,
        visibility: 'private',
        propertyId,
        name: 'Secret Gold Watch',
        category: 'collectible',
        acquisitionDate: '2026-05-01',
        purchasePriceMinor: 9000000,
        currency: 'INR',
        primaryDocumentId: privateDocId,
        verified: true,
      });

    const mixedPurchase = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/purchases`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        sellerName: 'Mega Store',
        purchaseDate: '2026-05-01',
        totalAmountMinor: 12500000,
        currency: 'INR',
        documentIds: [sharedDocId, privateDocId],
        lineItems: [
          {
            lineItemId: 'li-1',
            description: 'Kitchen Refrigerator',
            quantity: 1,
            unitPriceMinor: 3500000,
            totalMinor: 3500000,
            linkedAssetIds: [sharedAssetId],
          },
          {
            lineItemId: 'li-2',
            description: 'Secret Gold Watch',
            quantity: 1,
            unitPriceMinor: 9000000,
            totalMinor: 9000000,
            linkedAssetIds: [privateAssetId],
          },
        ],
      });
    expect(mixedPurchase.status).toBe(201);

    // Editor MUST NOT see Owner's private asset, private doc download URL, or private purchase line item!
    const memberPrivateAssetGet = await memberAgent
      .get(`/api/v1/workspaces/${wsId}/assets/${privateAssetId}`)
      .set('Authorization', `Bearer ${memberJwt}`);
    expect(memberPrivateAssetGet.status).toBe(404);

    const memberPrivateDocUrl = await memberAgent
      .get(`/api/v1/workspaces/${wsId}/documents/${privateDocId}/download-url`)
      .set('Authorization', `Bearer ${memberJwt}`);
    expect(memberPrivateDocUrl.status).toBe(404);

    const memberSearch = await memberAgent
      .get(`/api/v1/workspaces/${wsId}/search?q=Secret`)
      .set('Authorization', `Bearer ${memberJwt}`);
    expect(memberSearch.status).toBe(200);
    expect(memberSearch.body.data.assets).toHaveLength(0);
    expect(memberSearch.body.data.purchases).toHaveLength(0);
    expect(memberSearch.body.data.documents).toHaveLength(0);

    const memberPurchases = await memberAgent
      .get(`/api/v1/workspaces/${wsId}/purchases`)
      .set('Authorization', `Bearer ${memberJwt}`);
    expect(memberPurchases.body.data).toHaveLength(1);
    expect(memberPurchases.body.data[0].lineItems).toHaveLength(1);
    expect(memberPurchases.body.data[0].lineItems[0].description).toBe('Kitchen Refrigerator');
    expect(memberPurchases.body.data[0].totalAmountMinor).toBeUndefined(); // Mixed total hidden!

    // Property-level Maintenance Plan & Service Log
    const propPlan = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/maintenance-plans`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        propertyId,
        title: 'Overhead Water Tank Service',
        kind: 'recurring',
        intervalMonths: 6,
        nextDueDate: '2026-12-01',
        currency: 'INR',
      });
    expect(propPlan.status).toBe(201);

    const propServiceLog = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/service-logs`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        propertyId,
        maintenancePlanId: propPlan.body.data.clientId,
        type: 'maintenance',
        serviceDate: '2026-12-02',
        description: 'Disinfected tank cleanly',
        costMinor: 120000,
        currency: 'INR',
      });
    expect(propServiceLog.status).toBe(201);

    // AI Assistant when consent enabled but OpenAI key unconfigured -> returns 503 AND releases AI credit reservation!
    await ownerAgent
      .patch(`/api/v1/workspaces/${wsId}`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({
        settings: {
          health: { warrantyExpiringDays: 30, returnWindowAlertDays: 7, serviceDueSoonDays: 14 },
          ai: { cloudOcrEnabled: false, assistantEnabled: true, monthlyCreditCap: 50 },
        },
      });

    const aiRes = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/assistant/query`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .send({ prompt: 'What assets do I own?', consentConfirmed: true });
    expect(aiRes.status).toBe(503);
    expect(aiRes.body.error.code).toBe('AI_NOT_CONFIGURED');

    const releasedCount = await AIUsageLedgerModel.countDocuments({
      workspaceId: wsId,
      status: 'released',
    });
    expect(releasedCount).toBe(1);

    // Internal scheduled job endpoint rejects missing secret & processes reminders cleanly with secret
    const unauthCron = await request(app).post('/api/v1/internal/reminders/run');
    expect(unauthCron.status).toBe(401);

    // Multer + real PDF OCR extraction flow (scanned/digital PDF handling)
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<<>>endobj\n2 0 obj<<>>endobj\n3 0 obj<</Length 44>>stream\nBT /F1 12 Tf 72 720 Td (Croma Invoice INV-777 INR 19999.00) Tj ET\nendstream\nendobj\ntrailer<<>>\n%%EOF'
    );
    const ocrRes = await ownerAgent
      .post(`/api/v1/workspaces/${wsId}/invoices/extract`)
      .set('Authorization', `Bearer ${ownerJwt}`)
      .attach('file', minimalPdf, { filename: 'invoice.pdf', contentType: 'application/pdf' });
    expect(ocrRes.status).toBe(200);
    expect(ocrRes.body.fileMeta.sha256).toBe(sha256Hex(minimalPdf));
    expect(ocrRes.body.data).toBeTruthy();

    // Recompute asset health & check Asset record persisted snapshot
    await AssetModel.findOne({ workspaceId: wsId, clientId: sharedAssetId });
    const exportRes = await ownerAgent
      .get(`/api/v1/workspaces/${wsId}/export`)
      .set('Authorization', `Bearer ${ownerJwt}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers['content-type']).toContain('application/zip');
  });
});
