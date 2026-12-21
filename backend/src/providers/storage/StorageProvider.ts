import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env, getIntegrationCapabilities } from '../../config/env.js';
import { hmacSign } from '../../utils/crypto.js';

export interface StoragePutInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface StoragePresignInput {
  workspaceId: string;
  documentId: string;
  variant: 'original' | 'preview' | 'thumbnail';
  key: string;
  contentType: string;
  filename: string;
  disposition: 'inline' | 'attachment';
  expiresSeconds?: number;
}

export interface StorageProvider {
  readonly backend: 'r2' | 'local-disk';
  putObject(input: StoragePutInput): Promise<void>;
  getObjectBuffer(key: string): Promise<Buffer>;
  headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }>;
  deleteObjects(keys: string[]): Promise<void>;
  getDownloadUrl(input: StoragePresignInput): Promise<{ url: string; expiresAt: string }>;
}

function sanitizeKeySegment(key: string): string {
  const normalized = path.posix.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..')) {
    throw new Error(`Unsafe storage key: ${key}`);
  }
  return normalized;
}

function sanitizeDispositionFilename(name: string): string {
  return name.replace(/["\\\r\n;]/g, '_').slice(0, 140) || 'document';
}

export class S3R2StorageProvider implements StorageProvider {
  readonly backend = 'r2' as const;
  private client: S3Client;
  private bucket: string;

  constructor(cfg: {
    endpoint: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
  }) {
    this.bucket = cfg.bucket;
    this.client = new S3Client({
      region: 'auto',
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const key = sanitizeKeySegment(input.key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: input.body,
        ContentType: input.contentType,
      })
    );
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const safeKey = sanitizeKeySegment(key);
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
    if (!res.Body) {
      throw new Error('Empty R2 object body');
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: sanitizeKeySegment(key),
        })
      );
      return { exists: true, sizeBytes: res.ContentLength };
    } catch {
      return { exists: false };
    }
  }

  async deleteObjects(keys: string[]): Promise<void> {
    const cleaned = keys.filter(Boolean).map(sanitizeKeySegment);
    if (cleaned.length === 0) return;
    await this.client.send(
      new DeleteObjectsCommand({
        Bucket: this.bucket,
        Delete: {
          Objects: cleaned.map((Key) => ({ Key })),
        },
      })
    );
  }

  async getDownloadUrl(input: StoragePresignInput): Promise<{ url: string; expiresAt: string }> {
    const expiresSeconds = input.expiresSeconds ?? 300;
    const safeName = sanitizeDispositionFilename(input.filename);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: sanitizeKeySegment(input.key),
      ResponseContentType: input.contentType,
      ResponseContentDisposition: `${input.disposition}; filename="${safeName}"`,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: expiresSeconds });
    return {
      url,
      expiresAt: new Date(Date.now() + expiresSeconds * 1000).toISOString(),
    };
  }
}

export class LocalDiskStorageProvider implements StorageProvider {
  readonly backend = 'local-disk' as const;
  private rootDir: string;

  constructor(rootDir: string = env.LOCAL_STORAGE_DIR) {
    this.rootDir = path.resolve(rootDir);
  }

  private resolveSafePath(key: string): string {
    const safe = sanitizeKeySegment(key);
    const full = path.resolve(this.rootDir, safe);
    if (!full.startsWith(this.rootDir + path.sep) && full !== this.rootDir) {
      throw new Error('Path traversal rejected');
    }
    return full;
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const filePath = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, input.body);
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(key);
    return fs.readFile(filePath);
  }

  async headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    try {
      const st = await fs.stat(this.resolveSafePath(key));
      return { exists: true, sizeBytes: st.size };
    } catch {
      return { exists: false };
    }
  }

  async deleteObjects(keys: string[]): Promise<void> {
    for (const k of keys) {
      if (!k) continue;
      await fs.rm(this.resolveSafePath(k), { force: true }).catch(() => undefined);
    }
  }

  async getDownloadUrl(input: StoragePresignInput): Promise<{ url: string; expiresAt: string }> {
    const expiresSeconds = input.expiresSeconds ?? 300;
    const exp = Math.floor(Date.now() / 1000) + expiresSeconds;
    const payload = `${input.workspaceId}:${input.documentId}:${input.variant}:${input.disposition}:${exp}`;
    const sig = hmacSign(payload, env.JWT_ACCESS_SECRET);
    const params = new URLSearchParams({
      variant: input.variant,
      disposition: input.disposition,
      exp: String(exp),
      sig,
    });
    return {
      url: `${env.API_URL}/api/v1/workspaces/${input.workspaceId}/documents/${input.documentId}/stream?${params.toString()}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }
}

export function createStorageProvider(): StorageProvider {
  const caps = getIntegrationCapabilities(env);
  if (caps.r2Configured) {
    const endpoint =
      env.R2_ENDPOINT || `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
    return new S3R2StorageProvider({
      endpoint,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucket: env.R2_BUCKET_NAME,
    });
  }
  return new LocalDiskStorageProvider(env.LOCAL_STORAGE_DIR);
}
