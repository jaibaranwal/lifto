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
import { env, getIntegrationCapabilities, type AppEnv } from '../../config/env.js';
import { hmacSign, sha256Hex } from '../../utils/crypto.js';
import {
  StorageLimitError,
  StorageUsageTracker,
  type StorageUsageLimits,
  type StorageUsageSnapshot,
} from './StorageUsageTracker.js';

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
  sizeBytes?: number;
}

export interface StorageProvider {
  readonly backend: 'filebase' | 'r2' | 's3' | 'local-disk';
  putObject(input: StoragePutInput): Promise<void>;
  getObjectBuffer(key: string): Promise<Buffer>;
  headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }>;
  deleteObjects(keys: string[], options?: { releasedBytes?: number }): Promise<void>;
  getDownloadUrl(input: StoragePresignInput): Promise<{ url: string; expiresAt: string }>;
  getUsageSnapshot?(): Promise<StorageUsageSnapshot>;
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

export interface S3CompatibleStorageConfig {
  backend?: 'filebase' | 'r2' | 's3';
  endpoint: string;
  region?: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle?: boolean;
  limits?: Partial<StorageUsageLimits>;
  tracker?: StorageUsageTracker;
}

export class S3CompatibleStorageProvider implements StorageProvider {
  readonly backend: 'filebase' | 'r2' | 's3';
  readonly usageTracker: StorageUsageTracker;
  private client: S3Client;
  private bucket: string;

  constructor(cfg: S3CompatibleStorageConfig) {
    this.backend = cfg.backend ?? 'filebase';
    this.bucket = cfg.bucket;
    this.usageTracker = cfg.tracker ?? new StorageUsageTracker(this.backend, cfg.limits);
    this.client = new S3Client({
      region: cfg.region || 'auto',
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.forcePathStyle ?? false,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }

  async getUsageSnapshot(): Promise<StorageUsageSnapshot> {
    return this.usageTracker.getSnapshot();
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const key = sanitizeKeySegment(input.key);
    const reservation = await this.usageTracker.reserveUpload(input.body.length);
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: input.body,
          ContentType: input.contentType,
          Metadata: {
            sha256: sha256Hex(input.body),
          },
        })
      );
    } catch (err) {
      await this.usageTracker.releaseUploadReservation(
        reservation.monthKey,
        reservation.reservedBytes
      );
      throw err;
    }
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const safeKey = sanitizeKeySegment(key);
    await this.usageTracker.reserveReadOrDownload(0);
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
    if (!res.Body) {
      throw new Error('Empty S3 object body');
    }
    const bytes = await res.Body.transformToByteArray();
    const buf = Buffer.from(bytes);
    await this.usageTracker.recordDownloadBytes(buf.length);
    return buf;
  }

  async headObject(key: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    await this.usageTracker.reserveReadOrDownload(0);
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: sanitizeKeySegment(key),
        })
      );
      return { exists: true, sizeBytes: res.ContentLength };
    } catch (err) {
      if (err instanceof StorageLimitError) {
        throw err;
      }
      return { exists: false };
    }
  }

  async deleteObjects(keys: string[], options?: { releasedBytes?: number }): Promise<void> {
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
    await this.usageTracker.recordDeletion(options?.releasedBytes ?? 0);
  }

  async getDownloadUrl(input: StoragePresignInput): Promise<{ url: string; expiresAt: string }> {
    const expiresSeconds = Math.min(Math.max(input.expiresSeconds ?? 300, 60), 900);
    await this.usageTracker.reserveReadOrDownload(input.sizeBytes ?? 0);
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

export class FilebaseStorageProvider extends S3CompatibleStorageProvider {
  constructor(cfg: Omit<S3CompatibleStorageConfig, 'backend'>) {
    super({ ...cfg, backend: 'filebase' });
  }
}

export { S3CompatibleStorageProvider as S3R2StorageProvider };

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

export function createStorageProvider(config: AppEnv = env): StorageProvider {
  const caps = getIntegrationCapabilities(config);
  if (config.STORAGE_PROVIDER !== 'local-disk' && caps.filebaseConfigured) {
    return new FilebaseStorageProvider({
      endpoint: config.FILEBASE_ENDPOINT,
      region: config.FILEBASE_REGION,
      accessKeyId: config.FILEBASE_ACCESS_KEY,
      secretAccessKey: config.FILEBASE_SECRET_KEY,
      bucket: config.FILEBASE_BUCKET,
      forcePathStyle: config.FILEBASE_FORCE_PATH_STYLE,
      limits: {
        maxStoredBytes: config.STORAGE_MAX_BYTES,
        maxMonthlyDownloadBytes: config.STORAGE_MAX_MONTHLY_DOWNLOAD_BYTES,
        maxMonthlyClassAOps: config.STORAGE_MAX_MONTHLY_CLASS_A_OPS,
        maxMonthlyClassBOps: config.STORAGE_MAX_MONTHLY_CLASS_B_OPS,
      },
    });
  }
  return new LocalDiskStorageProvider(config.LOCAL_STORAGE_DIR);
}
