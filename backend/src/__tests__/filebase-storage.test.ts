import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { createApp } from '../app.js';
import { getIntegrationCapabilities, loadEnv } from '../config/env.js';
import { ensureAllIndexes } from '../models/index.js';
import { OpenAiLlmProvider } from '../providers/llm/LlmProvider.js';
import type { MailDispatchResult, MailMessageInput, MailProvider } from '../providers/mail/MailProvider.js';
import {
  createStorageProvider,
  FilebaseStorageProvider,
  LocalDiskStorageProvider,
} from '../providers/storage/StorageProvider.js';
import {
  getDefaultStorageLimits,
  StorageLimitError,
  StorageUsageTracker,
} from '../providers/storage/StorageUsageTracker.js';
import { sha256Hex } from '../utils/crypto.js';

class SpyMailProvider implements MailProvider {
  public sent: MailMessageInput[] = [];
  isConfigured() {
    return true;
  }
  async send(msg: MailMessageInput): Promise<MailDispatchResult> {
    this.sent.push(msg);
    return { delivered: true, provider: 'smtp', messageId: `spy-${this.sent.length}` };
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

function attachDisposableS3Store(provider: FilebaseStorageProvider) {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const s3Client = (provider as unknown as {
    client: { send: (cmd: { input?: Record<string, unknown>; constructor: { name: string } }) => Promise<unknown> };
  }).client;

  s3Client.send = async (cmd) => {
    const cmdName = cmd.constructor.name;
    const input = cmd.input ?? {};
    if (cmdName === 'PutObjectCommand') {
      const key = String(input.Key);
      objects.set(key, {
        body: Buffer.from(input.Body as Buffer),
        contentType: String(input.ContentType ?? 'application/octet-stream'),
      });
      return { ETag: `"${sha256Hex(input.Body as Buffer)}"` };
    }
    if (cmdName === 'HeadObjectCommand') {
      const entry = objects.get(String(input.Key));
      if (!entry) throw new Error('NotFound');
      return { ContentLength: entry.body.length };
    }
    if (cmdName === 'GetObjectCommand') {
      const entry = objects.get(String(input.Key));
      if (!entry) throw new Error('NotFound');
      return {
        Body: {
          transformToByteArray: async () => new Uint8Array(entry.body),
        },
      };
    }
    if (cmdName === 'DeleteObjectsCommand') {
      const del = (input.Delete as { Objects?: Array<{ Key: string }> })?.Objects ?? [];
      for (const obj of del) {
        objects.delete(obj.Key);
      }
      return {};
    }
    throw new Error(`Unexpected S3 command: ${cmdName}`);
  };
  return objects;
}

describe('Strict ₹0 Filebase Storage & Hard-Stop Safety', () => {
  let mongod: MongoMemoryServer;
  let localDir: string;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    await connectDatabase(mongod.getUri());
    await ensureAllIndexes();
    localDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lifto-local-fallback-'));
  });

  afterAll(async () => {
    await disconnectDatabase();
    if (mongod) await mongod.stop();
    if (localDir) await fs.rm(localDir, { recursive: true, force: true });
  });

  it('skips Cloudflare R2 permanently and falls back to LocalDiskStorageProvider when unconfigured', () => {
    const testEnv = loadEnv({
      NODE_ENV: 'test',
      R2_ACCOUNT_ID: 'acc-123',
      R2_ACCESS_KEY_ID: 'key-123',
      R2_SECRET_ACCESS_KEY: 'secret-123',
      R2_BUCKET_NAME: 'should-stay-disabled',
      R2_ENDPOINT: 'https://example.r2.cloudflarestorage.com',
    });
    const caps = getIntegrationCapabilities(testEnv);
    expect(caps.r2Configured).toBe(false);
    expect(caps.r2Status).toBe('Skipped — Payment Authorization Required');
    expect(caps.filebaseConfigured).toBe(false);

    const active = createStorageProvider(testEnv);
    expect(active.backend).toBe('local-disk');
    expect(active).toBeInstanceOf(LocalDiskStorageProvider);

    const filebaseEnv = loadEnv({
      NODE_ENV: 'test',
      STORAGE_PROVIDER: 'auto',
      FILEBASE_ACCESS_KEY: 'fb-test-key',
      FILEBASE_SECRET_KEY: 'fb-test-secret',
      FILEBASE_BUCKET: 'lifto-free',
    });
    expect(createStorageProvider(filebaseEnv).backend).toBe('filebase');

    const localOverrideEnv = loadEnv({
      ...filebaseEnv,
      STORAGE_PROVIDER: 'local-disk',
    });
    expect(createStorageProvider(localOverrideEnv)).toBeInstanceOf(LocalDiskStorageProvider);

    const defaults = getDefaultStorageLimits();
    expect(defaults.maxStoredBytes).toBe(4 * 1024 * 1024 * 1024);
    expect(defaults.maxMonthlyDownloadBytes).toBe(4 * 1024 * 1024 * 1024);
    expect(defaults.maxMonthlyClassAOps).toBe(80000);
    expect(defaults.maxMonthlyClassBOps).toBe(800000);
  });

  it('enforces Class A, Class B, download bandwidth, and stored-bytes hard stops without deleting existing files', async () => {
    const tracker = new StorageUsageTracker('s3', {
      maxStoredBytes: 120,
      maxMonthlyDownloadBytes: 90,
      maxMonthlyClassAOps: 3,
      maxMonthlyClassBOps: 4,
    });

    const provider = new FilebaseStorageProvider({
      endpoint: 'https://s3.filebase.io',
      region: 'auto',
      accessKeyId: 'fb_test_key',
      secretAccessKey: 'fb_test_secret',
      bucket: 'lifto-free-test',
      tracker,
    });
    const objects = attachDisposableS3Store(provider);

    const payloadA = Buffer.from('lifto-sample-document-payload-70-bytes-padding-1234567890123456789012');
    await provider.putObject({
      key: 'workspaces/w1/documents/d1/original',
      body: payloadA,
      contentType: 'text/plain',
    });
    expect(objects.has('workspaces/w1/documents/d1/original')).toBe(true);

    // Second upload (70 + 70 = 140 > 120 bytes) blocked -> existing object preserved!
    await expect(
      provider.putObject({
        key: 'workspaces/w1/documents/d2/original',
        body: payloadA,
        contentType: 'text/plain',
      })
    ).rejects.toBeInstanceOf(StorageLimitError);
    expect(objects.has('workspaces/w1/documents/d1/original')).toBe(true);
    expect(objects.has('workspaces/w1/documents/d2/original')).toBe(false);

    // HEAD + signed URL generation + download check
    const head = await provider.headObject('workspaces/w1/documents/d1/original');
    expect(head).toEqual({ exists: true, sizeBytes: payloadA.length });

    const signed = await provider.getDownloadUrl({
      workspaceId: 'w1',
      documentId: 'd1',
      variant: 'original',
      key: 'workspaces/w1/documents/d1/original',
      contentType: 'text/plain',
      filename: 'sample.txt',
      disposition: 'attachment',
      expiresSeconds: 120,
      sizeBytes: payloadA.length,
    });
    expect(signed.url).toContain('s3.filebase.io');
    expect(signed.url).toContain('X-Amz-Signature=');

    // Second presigned download pushes 70 + 70 = 140 > 90 monthly download cap -> blocked cleanly!
    await expect(
      provider.getDownloadUrl({
        workspaceId: 'w1',
        documentId: 'd1',
        variant: 'original',
        key: 'workspaces/w1/documents/d1/original',
        contentType: 'text/plain',
        filename: 'sample.txt',
        disposition: 'attachment',
        sizeBytes: payloadA.length,
      })
    ).rejects.toBeInstanceOf(StorageLimitError);

    // Existing object still intact; delete frees stored bytes cleanly!
    expect(objects.has('workspaces/w1/documents/d1/original')).toBe(true);
    await provider.deleteObjects(['workspaces/w1/documents/d1/original'], {
      releasedBytes: payloadA.length,
    });
    expect(objects.has('workspaces/w1/documents/d1/original')).toBe(false);

    const snap = await tracker.getSnapshot();
    expect(snap.storedBytes).toBe(0);
    expect(snap.rejectedCount).toBe(2);
    expect(snap.lastRejectedReason).toBeTruthy();

    // Verify Class B cap rejection cleanly
    const classBTracker = new StorageUsageTracker('r2', {
      maxMonthlyClassBOps: 1,
    });
    const classBProvider = new FilebaseStorageProvider({
      endpoint: 'https://s3.filebase.io',
      accessKeyId: 'fb_test_key',
      secretAccessKey: 'fb_test_secret',
      bucket: 'lifto-free-test',
      tracker: classBTracker,
    });
    attachDisposableS3Store(classBProvider);
    await classBProvider.headObject('k1');
    await expect(classBProvider.headObject('k2')).rejects.toBeInstanceOf(StorageLimitError);
  });

  it('integrates Multer upload, SHA-256 verify, signed Filebase download, HTTP quota block, and LocalDisk preservation', async () => {
    const provider = new FilebaseStorageProvider({
      endpoint: 'https://s3.filebase.io',
      region: 'auto',
      accessKeyId: 'fb_test_key',
      secretAccessKey: 'fb_test_secret',
      bucket: 'lifto-free-test',
      limits: {
        maxStoredBytes: PNG_1X1.length + 10,
        maxMonthlyDownloadBytes: 5000,
        maxMonthlyClassAOps: 50,
        maxMonthlyClassBOps: 50,
      },
    });
    const objects = attachDisposableS3Store(provider);
    const mailSpy = new SpyMailProvider();
    const app = createApp({
      storage: provider,
      mail: mailSpy,
      llm: new OpenAiLlmProvider({ apiKey: '' }),
    });

    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.integrations).toBeUndefined();

    const agent = request.agent(app);
    const testerEmail = `fb-${crypto.randomUUID().slice(0, 6)}@example.com`;
    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'Filebase Tester',
      email: testerEmail,
      password: 'StrongPassword123!',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.accessToken as string;

    const verifyToken = mailSpy.sent
      .find((m) => m.to === testerEmail && m.subject.includes('Verify'))
      ?.text.match(/verifyToken=([a-f0-9]+)/)?.[1];
    expect(verifyToken).toBeTruthy();
    await agent.post('/api/v1/auth/verify-email').send({ token: verifyToken! });

    const capRes = await agent
      .get('/api/v1/system/capabilities')
      .set('Authorization', `Bearer ${token}`);
    expect(capRes.status).toBe(200);
    expect(capRes.body.storageBackend).toBe('filebase');
    expect(capRes.body.r2Configured).toBe(false);
    expect(capRes.body.r2Status).toBe('Skipped — Payment Authorization Required');

    const wsRes = await agent
      .get('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`);
    const wsId = wsRes.body.data[0].clientId as string;

    // Upload 1 succeeds within quota
    const upload1 = await agent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .field('sha256', sha256Hex(PNG_1X1))
      .attach('file', PNG_1X1, { filename: 'receipt.png', contentType: 'image/png' });
    expect(upload1.status).toBe(201);
    expect(upload1.body.data.storageBackend).toBe('filebase');
    const doc1Id = upload1.body.data.clientId as string;

    // SHA-256 verify-integrity passes against stored bytes
    const verifyRes = await agent
      .post(`/api/v1/workspaces/${wsId}/documents/${doc1Id}/verify-integrity`)
      .set('Authorization', `Bearer ${token}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.status).toBe('verified');
    expect(verifyRes.body.data.lastComputedSha256).toBe(sha256Hex(PNG_1X1));

    // Short-lived private presigned download URL succeeds
    const dlRes = await agent
      .get(`/api/v1/workspaces/${wsId}/documents/${doc1Id}/download-url`)
      .set('Authorization', `Bearer ${token}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.body.url).toContain('s3.filebase.io');

    // Upload 2 exceeds hard stop -> rejected HTTP 507 STORAGE_FREE_TIER_LIMIT_REACHED, doc1 untouched!
    const upload2 = await agent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .field('sha256', sha256Hex(PNG_1X1))
      .attach('file', PNG_1X1, { filename: 'overflow.png', contentType: 'image/png' });
    expect(upload2.status).toBe(507);
    expect(upload2.body.error.code).toBe('STORAGE_FREE_TIER_LIMIT_REACHED');
    expect(objects.has(`workspaces/${wsId}/documents/${doc1Id}/original`)).toBe(true);

    // /api/v1/storage/usage reflects exact active bytes and rejection count
    const usageRes = await agent
      .get('/api/v1/storage/usage')
      .set('Authorization', `Bearer ${token}`);
    expect(usageRes.status).toBe(200);
    expect(usageRes.body.data.r2Status).toBe('Skipped — Payment Authorization Required');
    expect(usageRes.body.data.usage.storedBytes).toBe(PNG_1X1.length);
    expect(usageRes.body.data.usage.rejectedCount).toBe(1);

    // Delete doc1 -> frees quota -> new upload succeeds cleanly!
    const delRes = await agent
      .delete(`/api/v1/workspaces/${wsId}/documents/${doc1Id}?force=true`)
      .set('Authorization', `Bearer ${token}`);
    expect(delRes.status).toBe(204);
    expect(objects.size).toBe(0);

    const upload3 = await agent
      .post(`/api/v1/workspaces/${wsId}/documents`)
      .set('Authorization', `Bearer ${token}`)
      .field('sha256', sha256Hex(PNG_1X1))
      .attach('file', PNG_1X1, { filename: 'after-free.png', contentType: 'image/png' });
    expect(upload3.status).toBe(201);
  });
});
