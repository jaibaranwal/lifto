import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Car,
  Gem,
  Hammer,
  Laptop,
  Lock,
  Package,
  Refrigerator,
  Sofa,
} from 'lucide-react';
import {
  formatCalendarDate,
  formatMoney,
  type AssetCategory,
  type LocationRecord,
  type PropertyRecord,
} from '@lifto/shared';
import { type AssetWithHealth } from '../../data/local/LocalRepository';
import { dataStore } from '../../data/store';
import { HealthBadge, WarrantyBadge } from '../../components/ui/Primitives';

const CATEGORY_ICON: Record<AssetCategory, React.ComponentType<{ className?: string }>> = {
  electronics: Laptop,
  appliance: Refrigerator,
  furniture: Sofa,
  vehicle: Car,
  tools: Hammer,
  'camera-personal': Camera,
  collectible: Gem,
  other: Package,
};

export function AssetCard({
  item,
  propertyMap,
  locationMap,
}: {
  item: AssetWithHealth;
  propertyMap: Map<string, PropertyRecord>;
  locationMap: Map<string, LocationRecord>;
}) {
  const { asset, health, primaryDocument } = item;
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const targetDocId = asset.photoDocumentId ?? primaryDocument?.clientId ?? null;

  useEffect(() => {
    let active = true;
    let url: string | null = null;
    async function loadThumb() {
      if (!targetDocId) {
        setThumbUrl(null);
        return;
      }
      if (primaryDocument && primaryDocument.storageBackend !== 'indexeddb') {
        try {
          const variant = primaryDocument.hasThumbnail
            ? 'thumbnail'
            : primaryDocument.hasPreview
              ? 'preview'
              : primaryDocument.mimeType.startsWith('image/') && !primaryDocument.mimeType.includes('heic')
                ? 'original'
                : null;
          if (!variant) {
            setThumbUrl(null);
            return;
          }
          const res = await dataStore.getDocumentDownloadUrl(
            asset.workspaceId,
            targetDocId,
            variant,
            'inline'
          );
          if (active) setThumbUrl(res.url);
        } catch {
          if (active) setThumbUrl(null);
        }
        return;
      }
      const blobs = await dataStore.getDocumentBlobs(targetDocId);
      if (!active) return;
      const candidate = blobs?.thumbnailBlob ?? blobs?.previewBlob ??
        (blobs?.originalBlob && blobs.originalBlob.type.startsWith('image/') && !blobs.originalBlob.type.includes('heic')
          ? blobs.originalBlob
          : undefined);
      if (candidate) {
        url = URL.createObjectURL(candidate);
        setThumbUrl(url);
      } else {
        setThumbUrl(null);
      }
    }
    loadThumb();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [targetDocId, primaryDocument?.storageBackend, primaryDocument?.hasThumbnail, primaryDocument?.hasPreview]);

  const Icon = CATEGORY_ICON[asset.category] ?? Package;
  const propName = asset.propertyId ? propertyMap.get(asset.propertyId)?.name : null;
  const locName = asset.locationId ? locationMap.get(asset.locationId)?.name : null;

  const borderTone =
    health.attention === 'red'
      ? 'border-red-300/80 dark:border-red-900/70'
      : health.attention === 'yellow'
        ? 'border-amber-300/80 dark:border-amber-900/70'
        : health.attention === 'green'
          ? 'border-emerald-300/70 dark:border-emerald-900/60'
          : 'border-slate-200 dark:border-slate-800';

  return (
    <Link
      to={`/assets/${asset.clientId}`}
      className={`group flex flex-col overflow-hidden rounded-card border bg-white transition-shadow hover:shadow-md dark:bg-[#131924] ${borderTone}`}
    >
      {/* 4:3 Media Area */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-[#0B0F17]">
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt={asset.name}
            className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-slate-400 dark:text-slate-600">
            <Icon className="h-10 w-10" />
          </div>
        )}
        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <HealthBadge attention={health.attention} reason={health.primaryReason} compact />
        </div>
        {asset.visibility === 'private' && (
          <span
            title="Private asset"
            className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium text-white"
          >
            <Lock className="h-3 w-3" />
            Private
          </span>
        )}
      </div>

      {/* Body (max 4 concise lines) */}
      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div>
          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {asset.name}
          </h3>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {[asset.brand, asset.model].filter(Boolean).join(' · ') ||
              [propName, locName].filter(Boolean).join(' · ') ||
              'Portable / Unassigned'}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
            <span className="tabular-nums">Bought {formatCalendarDate(asset.acquisitionDate)}</span>
            {asset.purchasePriceMinor !== undefined && (
              <span className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                {formatMoney(asset.purchasePriceMinor, asset.currency)}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <WarrantyBadge status={health.warranty} summary={health.warrantySummary} />
          </div>

          {health.serviceSummary && (
            <p className="truncate text-xs font-medium text-slate-600 dark:text-slate-300">
              {health.serviceSummary}
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
