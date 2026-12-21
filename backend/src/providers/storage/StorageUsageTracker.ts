import mongoose from 'mongoose';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { StorageUsageModel } from '../../models/Operations.js';
import { ApiError } from '../../utils/errors.js';

export type TrackedStorageBackend = 'filebase' | 'local-disk' | 'r2' | 's3';

export interface StorageUsageLimits {
  maxStoredBytes: number;
  maxMonthlyDownloadBytes: number;
  maxMonthlyClassAOps: number;
  maxMonthlyClassBOps: number;
}

export interface StorageUsageSnapshot {
  provider: TrackedStorageBackend;
  monthKey: string;
  storedBytes: number;
  monthlyDownloadBytes: number;
  monthlyClassAOps: number;
  monthlyClassBOps: number;
  rejectedCount: number;
  lastRejectedReason: string | null;
  limits: StorageUsageLimits;
  warnings: string[];
}

export class StorageLimitError extends ApiError {
  constructor(
    statusCode: 429 | 507,
    message: string,
    snapshot: StorageUsageSnapshot
  ) {
    super(statusCode, 'STORAGE_FREE_TIER_LIMIT_REACHED', message, snapshot);
  }
}

export function getDefaultStorageLimits(): StorageUsageLimits {
  return {
    maxStoredBytes: env.STORAGE_MAX_BYTES,
    maxMonthlyDownloadBytes: env.STORAGE_MAX_MONTHLY_DOWNLOAD_BYTES,
    maxMonthlyClassAOps: env.STORAGE_MAX_MONTHLY_CLASS_A_OPS,
    maxMonthlyClassBOps: env.STORAGE_MAX_MONTHLY_CLASS_B_OPS,
  };
}

function currentMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

interface MemoryBucket {
  storedBytes: number;
  monthlyByKey: Map<
    string,
    {
      downloadBytes: number;
      classAOps: number;
      classBOps: number;
      rejectedCount: number;
      lastRejectedReason: string | null;
    }
  >;
}

/**
 * Enforces strict zero-cost application hard stops for S3-compatible providers
 * such as Filebase Free without auto-upgrading or modifying existing objects.
 */
export class StorageUsageTracker {
  readonly provider: TrackedStorageBackend;
  readonly limits: StorageUsageLimits;
  private memory: MemoryBucket = {
    storedBytes: 0,
    monthlyByKey: new Map(),
  };

  constructor(
    provider: TrackedStorageBackend,
    limits: Partial<StorageUsageLimits> = {}
  ) {
    this.provider = provider;
    const defaults = getDefaultStorageLimits();
    this.limits = {
      maxStoredBytes: limits.maxStoredBytes ?? defaults.maxStoredBytes,
      maxMonthlyDownloadBytes:
        limits.maxMonthlyDownloadBytes ?? defaults.maxMonthlyDownloadBytes,
      maxMonthlyClassAOps:
        limits.maxMonthlyClassAOps ?? defaults.maxMonthlyClassAOps,
      maxMonthlyClassBOps:
        limits.maxMonthlyClassBOps ?? defaults.maxMonthlyClassBOps,
    };
  }

  private get useMongo(): boolean {
    return mongoose.connection.readyState === 1;
  }

  private getMemoryMonth(monthKey: string) {
    let entry = this.memory.monthlyByKey.get(monthKey);
    if (!entry) {
      entry = {
        downloadBytes: 0,
        classAOps: 0,
        classBOps: 0,
        rejectedCount: 0,
        lastRejectedReason: null,
      };
      this.memory.monthlyByKey.set(monthKey, entry);
    }
    return entry;
  }

  async getSnapshot(now: Date = new Date()): Promise<StorageUsageSnapshot> {
    const monthKey = currentMonthKey(now);
    let storedBytes = this.memory.storedBytes;
    const memMonth = this.getMemoryMonth(monthKey);
    let monthlyDownloadBytes = memMonth.downloadBytes;
    let monthlyClassAOps = memMonth.classAOps;
    let monthlyClassBOps = memMonth.classBOps;
    let rejectedCount = memMonth.rejectedCount;
    let lastRejectedReason = memMonth.lastRejectedReason;

    if (this.useMongo) {
      const [globalDoc, monthDoc] = await Promise.all([
        StorageUsageModel.findOne({ provider: this.provider, periodKey: 'global' }).lean(),
        StorageUsageModel.findOne({ provider: this.provider, periodKey: monthKey }).lean(),
      ]);
      storedBytes = globalDoc?.storedBytes ?? 0;
      monthlyDownloadBytes = monthDoc?.downloadBytes ?? 0;
      monthlyClassAOps = monthDoc?.classAOps ?? 0;
      monthlyClassBOps = monthDoc?.classBOps ?? 0;
      rejectedCount = monthDoc?.rejectedCount ?? 0;
      lastRejectedReason = monthDoc?.lastRejectedReason ?? null;
    }

    const warnings: string[] = [];
    if (storedBytes >= this.limits.maxStoredBytes) {
      warnings.push(
        `Stored volume reached ₹0 safety cap (${storedBytes} / ${this.limits.maxStoredBytes} bytes). New uploads blocked; existing files preserved.`
      );
    }
    if (monthlyDownloadBytes >= this.limits.maxMonthlyDownloadBytes) {
      warnings.push(
        `Monthly download budget reached ₹0 safety cap (${monthlyDownloadBytes} / ${this.limits.maxMonthlyDownloadBytes} bytes).`
      );
    }
    if (monthlyClassAOps >= this.limits.maxMonthlyClassAOps) {
      warnings.push(
        `Monthly Class A operation cap reached (${monthlyClassAOps} / ${this.limits.maxMonthlyClassAOps}).`
      );
    }
    if (monthlyClassBOps >= this.limits.maxMonthlyClassBOps) {
      warnings.push(
        `Monthly Class B operation cap reached (${monthlyClassBOps} / ${this.limits.maxMonthlyClassBOps}).`
      );
    }

    return {
      provider: this.provider,
      monthKey,
      storedBytes,
      monthlyDownloadBytes,
      monthlyClassAOps,
      monthlyClassBOps,
      rejectedCount,
      lastRejectedReason,
      limits: this.limits,
      warnings,
    };
  }

  private async recordRejection(reason: string, now: Date = new Date()): Promise<void> {
    const monthKey = currentMonthKey(now);
    const memMonth = this.getMemoryMonth(monthKey);
    memMonth.rejectedCount += 1;
    memMonth.lastRejectedReason = reason;

    if (this.useMongo) {
      await StorageUsageModel.findOneAndUpdate(
        { provider: this.provider, periodKey: monthKey },
        {
          $inc: { rejectedCount: 1 },
          $set: { lastRejectedReason: reason, lastRejectedAt: now },
        },
        { upsert: true }
      ).catch(() => undefined);
    }

    logger.warn(
      { provider: this.provider, monthKey, reason },
      'Blocked storage operation by ₹0 free-tier safety limit'
    );
  }

  private async rollbackClassA(monthKey: string): Promise<void> {
    const mem = this.getMemoryMonth(monthKey);
    mem.classAOps = Math.max(0, mem.classAOps - 1);
    if (this.useMongo) {
      await StorageUsageModel.updateOne(
        { provider: this.provider, periodKey: monthKey, classAOps: { $gt: 0 } },
        { $inc: { classAOps: -1 } }
      ).catch(() => undefined);
    }
  }

  private async reserveClassA(now: Date = new Date()): Promise<string> {
    const monthKey = currentMonthKey(now);
    if (!this.useMongo) {
      const mem = this.getMemoryMonth(monthKey);
      if (mem.classAOps + 1 > this.limits.maxMonthlyClassAOps) {
        const msg = `Monthly Class A write budget reached (${mem.classAOps}/${this.limits.maxMonthlyClassAOps}). Existing files are preserved; delete unused files or use LocalDisk fallback.`;
        await this.recordRejection(msg, now);
        throw new StorageLimitError(429, msg, await this.getSnapshot(now));
      }
      mem.classAOps += 1;
      return monthKey;
    }

    await StorageUsageModel.updateOne(
      { provider: this.provider, periodKey: monthKey },
      { $setOnInsert: { storedBytes: 0, downloadBytes: 0, classAOps: 0, classBOps: 0, rejectedCount: 0 } },
      { upsert: true }
    );
    const updated = await StorageUsageModel.findOneAndUpdate(
      {
        provider: this.provider,
        periodKey: monthKey,
        classAOps: { $lte: this.limits.maxMonthlyClassAOps - 1 },
      },
      { $inc: { classAOps: 1 } },
      { new: true }
    );
    if (!updated) {
      const snap = await this.getSnapshot(now);
      const msg = `Monthly Class A write budget reached (${snap.monthlyClassAOps}/${this.limits.maxMonthlyClassAOps}). Existing files are preserved; no billing upgrade will ever occur.`;
      await this.recordRejection(msg, now);
      throw new StorageLimitError(429, msg, snap);
    }
    return monthKey;
  }

  async reserveUpload(byteLength: number, now: Date = new Date()): Promise<{ monthKey: string; reservedBytes: number }> {
    const monthKey = await this.reserveClassA(now);

    if (!this.useMongo) {
      if (this.memory.storedBytes + byteLength > this.limits.maxStoredBytes) {
        await this.rollbackClassA(monthKey);
        const msg = `Storage quota reached ₹0 safety cap (${this.memory.storedBytes} + ${byteLength} > ${this.limits.maxStoredBytes} bytes). All existing files are preserved.`;
        await this.recordRejection(msg, now);
        throw new StorageLimitError(507, msg, await this.getSnapshot(now));
      }
      this.memory.storedBytes += byteLength;
      logger.info(
        { provider: this.provider, monthKey, op: 'upload', byteLength, storedBytes: this.memory.storedBytes },
        'Reserved Filebase storage budget'
      );
      return { monthKey, reservedBytes: byteLength };
    }

    await StorageUsageModel.updateOne(
      { provider: this.provider, periodKey: 'global' },
      { $setOnInsert: { storedBytes: 0, downloadBytes: 0, classAOps: 0, classBOps: 0, rejectedCount: 0 } },
      { upsert: true }
    );
    const updatedGlobal = await StorageUsageModel.findOneAndUpdate(
      {
        provider: this.provider,
        periodKey: 'global',
        storedBytes: { $lte: this.limits.maxStoredBytes - byteLength },
      },
      { $inc: { storedBytes: byteLength } },
      { new: true }
    );
    if (!updatedGlobal) {
      await this.rollbackClassA(monthKey);
      const snap = await this.getSnapshot(now);
      const msg = `Storage quota reached ₹0 safety cap (${snap.storedBytes} + ${byteLength} > ${this.limits.maxStoredBytes} bytes). All existing files are preserved; uploads remain blocked.`;
      await this.recordRejection(msg, now);
      throw new StorageLimitError(507, msg, snap);
    }

    logger.info(
      { provider: this.provider, monthKey, op: 'upload', byteLength, storedBytes: updatedGlobal.storedBytes },
      'Reserved storage budget'
    );
    return { monthKey, reservedBytes: byteLength };
  }

  async releaseUploadReservation(monthKey: string, byteLength: number): Promise<void> {
    if (!this.useMongo) {
      this.memory.storedBytes = Math.max(0, this.memory.storedBytes - byteLength);
    } else {
      await StorageUsageModel.updateOne(
        { provider: this.provider, periodKey: 'global' },
        [
          {
            $set: {
              storedBytes: {
                $max: [0, { $subtract: ['$storedBytes', byteLength] }],
              },
            },
          },
        ]
      ).catch(() => undefined);
    }
    await this.rollbackClassA(monthKey);
  }

  async reserveReadOrDownload(
    expectedDownloadBytes = 0,
    now: Date = new Date()
  ): Promise<{ monthKey: string }> {
    const monthKey = currentMonthKey(now);
    const safeBytes = Math.max(0, expectedDownloadBytes);

    if (!this.useMongo) {
      const mem = this.getMemoryMonth(monthKey);
      if (mem.classBOps + 1 > this.limits.maxMonthlyClassBOps) {
        const msg = `Monthly Class B read budget reached (${mem.classBOps}/${this.limits.maxMonthlyClassBOps}). Existing files are preserved.`;
        await this.recordRejection(msg, now);
        throw new StorageLimitError(429, msg, await this.getSnapshot(now));
      }
      if (mem.downloadBytes + safeBytes > this.limits.maxMonthlyDownloadBytes) {
        const msg = `Monthly download budget reached ₹0 safety cap (${mem.downloadBytes} + ${safeBytes} > ${this.limits.maxMonthlyDownloadBytes} bytes). Existing files are preserved.`;
        await this.recordRejection(msg, now);
        throw new StorageLimitError(429, msg, await this.getSnapshot(now));
      }
      mem.classBOps += 1;
      mem.downloadBytes += safeBytes;
      if (safeBytes > 0) {
        logger.info(
          { provider: this.provider, monthKey, op: 'download', downloadBytes: mem.downloadBytes },
          'Recorded storage download budget'
        );
      }
      return { monthKey };
    }

    await StorageUsageModel.updateOne(
      { provider: this.provider, periodKey: monthKey },
      { $setOnInsert: { storedBytes: 0, downloadBytes: 0, classAOps: 0, classBOps: 0, rejectedCount: 0 } },
      { upsert: true }
    );
    const updated = await StorageUsageModel.findOneAndUpdate(
      {
        provider: this.provider,
        periodKey: monthKey,
        classBOps: { $lte: this.limits.maxMonthlyClassBOps - 1 },
        downloadBytes: { $lte: this.limits.maxMonthlyDownloadBytes - safeBytes },
      },
      { $inc: { classBOps: 1, downloadBytes: safeBytes } },
      { new: true }
    );
    if (!updated) {
      const snap = await this.getSnapshot(now);
      const msg =
        snap.monthlyClassBOps >= this.limits.maxMonthlyClassBOps
          ? `Monthly Class B read budget reached (${snap.monthlyClassBOps}/${this.limits.maxMonthlyClassBOps}). Existing files are preserved.`
          : `Monthly download budget reached ₹0 safety cap (${snap.monthlyDownloadBytes} + ${safeBytes} > ${this.limits.maxMonthlyDownloadBytes} bytes). Existing files are preserved.`;
      await this.recordRejection(msg, now);
      throw new StorageLimitError(429, msg, snap);
    }

    if (safeBytes > 0) {
      logger.info(
        { provider: this.provider, monthKey, op: 'download', downloadBytes: updated.downloadBytes },
        'Recorded storage download budget'
      );
    }
    return { monthKey };
  }

  async recordDownloadBytes(byteLength: number, now: Date = new Date()): Promise<void> {
    if (byteLength <= 0) return;
    const monthKey = currentMonthKey(now);
    if (!this.useMongo) {
      const mem = this.getMemoryMonth(monthKey);
      if (mem.downloadBytes + byteLength > this.limits.maxMonthlyDownloadBytes) {
        const msg = `Monthly download budget reached ₹0 safety cap (${mem.downloadBytes} + ${byteLength} > ${this.limits.maxMonthlyDownloadBytes} bytes).`;
        await this.recordRejection(msg, now);
        throw new StorageLimitError(429, msg, await this.getSnapshot(now));
      }
      mem.downloadBytes += byteLength;
      return;
    }

    const updated = await StorageUsageModel.findOneAndUpdate(
      {
        provider: this.provider,
        periodKey: monthKey,
        downloadBytes: { $lte: this.limits.maxMonthlyDownloadBytes - byteLength },
      },
      { $inc: { downloadBytes: byteLength } },
      { new: true }
    );
    if (!updated) {
      const snap = await this.getSnapshot(now);
      const msg = `Monthly download budget reached ₹0 safety cap (${snap.monthlyDownloadBytes} + ${byteLength} > ${this.limits.maxMonthlyDownloadBytes} bytes).`;
      await this.recordRejection(msg, now);
      throw new StorageLimitError(429, msg, snap);
    }
  }

  async recordDeletion(releasedBytes = 0, now: Date = new Date()): Promise<void> {
    const monthKey = currentMonthKey(now);
    const safeReleased = Math.max(0, releasedBytes);
    if (!this.useMongo) {
      const mem = this.getMemoryMonth(monthKey);
      mem.classAOps += 1;
      this.memory.storedBytes = Math.max(0, this.memory.storedBytes - safeReleased);
      return;
    }

    await StorageUsageModel.updateOne(
      { provider: this.provider, periodKey: monthKey },
      { $inc: { classAOps: 1 } },
      { upsert: true }
    ).catch(() => undefined);

    if (safeReleased > 0) {
      await StorageUsageModel.updateOne(
        { provider: this.provider, periodKey: 'global' },
        [
          {
            $set: {
              storedBytes: {
                $max: [0, { $subtract: [{ $ifNull: ['$storedBytes', 0] }, safeReleased] }],
              },
            },
          },
        ]
      ).catch(() => undefined);
    }
  }
}
