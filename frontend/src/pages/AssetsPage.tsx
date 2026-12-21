import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Package, Plus, Search } from 'lucide-react';
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  ASSET_LIFECYCLE_STATES,
  LIFECYCLE_LABELS,
  TERMINAL_LIFECYCLE_STATES,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { dataStore } from '../data/store';
import { AssetCard } from '../features/assets/AssetCard';
import { Button, Card, EmptyState, inputCls, PageHeader } from '../components/ui/Primitives';

export function AssetsPage() {
  const { activeWorkspaceId, properties, selectedPropertyId, includePrivate } = useWorkspace();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [healthFilter, setHealthFilter] = useState<string>('all');
  const [warrantyFilter, setWarrantyFilter] = useState<string>('all');
  const [lifecycleFilter, setLifecycleFilter] = useState<string>('active-only');
  const [sortBy, setSortBy] = useState<string>('newest');

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
  });

  const locationsQuery = useQuery({
    queryKey: ['locations', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listLocations(activeWorkspaceId),
  });

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.clientId, p])),
    [properties]
  );
  const locationMap = useMemo(
    () => new Map((locationsQuery.data ?? []).map((l) => [l.clientId, l])),
    [locationsQuery.data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (assetsQuery.data ?? []).filter((item) => {
      const a = item.asset;
      if (selectedPropertyId !== 'all' && a.propertyId !== selectedPropertyId) return false;
      if (category !== 'all' && a.category !== category) return false;
      if (healthFilter !== 'all' && item.health.attention !== healthFilter) return false;
      if (warrantyFilter !== 'all' && item.health.warranty !== warrantyFilter) return false;
      if (lifecycleFilter === 'active-only' && TERMINAL_LIFECYCLE_STATES.has(a.lifecycleState)) {
        return false;
      }
      if (
        lifecycleFilter !== 'all' &&
        lifecycleFilter !== 'active-only' &&
        a.lifecycleState !== lifecycleFilter
      ) {
        return false;
      }
      if (q) {
        const hay = [
          a.name,
          a.brand ?? '',
          a.model ?? '',
          a.serialNumber ?? '',
          a.notes ?? '',
          item.primaryDocument?.extraction.rawText ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const attentionRank = { red: 0, yellow: 1, grey: 2, green: 3 };
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.asset.name.localeCompare(b.asset.name);
      if (sortBy === 'purchase-desc')
        return b.asset.acquisitionDate.localeCompare(a.asset.acquisitionDate);
      if (sortBy === 'attention')
        return attentionRank[a.health.attention] - attentionRank[b.health.attention];
      return b.asset.createdAt.localeCompare(a.asset.createdAt);
    });
  }, [
    assetsQuery.data,
    search,
    selectedPropertyId,
    category,
    healthFilter,
    warrantyFilter,
    lifecycleFilter,
    sortBy,
  ]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Assets"
        subtitle={`${filtered.length} item(s) matching current filters`}
        actions={
          <Link to="/assets/new">
            <Button>
              <Plus className="h-4 w-4" />
              Add Asset
            </Button>
          </Link>
        }
      />

      <Card className="p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, brand, serial, invoice text…"
              className={`${inputCls} pl-9`}
            />
          </div>

          <select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className={inputCls}
          >
            <option value="all">All categories</option>
            {ASSET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {ASSET_CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by health state"
            value={healthFilter}
            onChange={(e) => setHealthFilter(e.target.value)}
            className={inputCls}
          >
            <option value="all">All health states</option>
            <option value="red">Action required (Red)</option>
            <option value="yellow">Needs attention (Yellow)</option>
            <option value="green">Healthy (Green)</option>
            <option value="grey">Pending / Unknown (Grey)</option>
          </select>

          <select
            aria-label="Filter by warranty status"
            value={warrantyFilter}
            onChange={(e) => setWarrantyFilter(e.target.value)}
            className={inputCls}
          >
            <option value="all">All warranties</option>
            <option value="active">Active</option>
            <option value="expiring-soon">Expiring soon</option>
            <option value="expired">Expired</option>
            <option value="unknown">Unknown</option>
          </select>

          <select
            aria-label="Sort assets"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className={inputCls}
          >
            <option value="newest">Recently added</option>
            <option value="attention">Attention priority</option>
            <option value="purchase-desc">Purchase date (newest)</option>
            <option value="name">Name (A–Z)</option>
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Lifecycle:</span>
          <select
            aria-label="Filter by lifecycle state"
            value={lifecycleFilter}
            onChange={(e) => setLifecycleFilter(e.target.value)}
            className="rounded-control border border-slate-300 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0F17]"
          >
            <option value="active-only">Active (Owned / In-Care)</option>
            <option value="all">All including archived</option>
            {ASSET_LIFECYCLE_STATES.map((st) => (
              <option key={st} value={st}>
                {LIFECYCLE_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No assets match your filters"
          description="Add a new asset from an invoice or clear your search filters."
          action={
            <Link to="/assets/new">
              <Button>
                <Plus className="h-4 w-4" />
                Add Asset
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {filtered.map((item) => (
            <AssetCard
              key={item.asset.clientId}
              item={item}
              propertyMap={propertyMap}
              locationMap={locationMap}
            />
          ))}
        </div>
      )}
    </div>
  );
}
