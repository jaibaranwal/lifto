export interface BrowserStorageStatus {
  supported: boolean;
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
  nearQuota: boolean;
  persisted: boolean | null;
}

export async function getBrowserStorageStatus(): Promise<BrowserStorageStatus> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return {
      supported: false,
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
      nearQuota: false,
      persisted: null,
    };
  }
  try {
    const estimate = await navigator.storage.estimate();
    const usageBytes = estimate.usage ?? 0;
    const quotaBytes = estimate.quota ?? 0;
    const usagePercent = quotaBytes > 0 ? Math.round((usageBytes / quotaBytes) * 100) : 0;
    let persisted: boolean | null = null;
    if (navigator.storage.persisted) {
      persisted = await navigator.storage.persisted();
    }
    return {
      supported: true,
      usageBytes,
      quotaBytes,
      usagePercent,
      nearQuota: usagePercent >= 80,
      persisted,
    };
  } catch {
    return {
      supported: false,
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
      nearQuota: false,
      persisted: null,
    };
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported browsers
  }
  return false;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
