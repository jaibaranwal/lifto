import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  FileText,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  ASSET_CATEGORY_LABELS,
  formatCalendarDate,
  formatMoney,
  getTodayInTimezone,
  TERMINAL_LIFECYCLE_STATES,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { localStore } from '../data/local/LocalRepository';
import { dataStore } from '../data/store';
import { useAuth } from '../app/AuthContext';
import { loadSampleHousehold } from '../data/local/sampleData';
import { AssetCard } from '../features/assets/AssetCard';
import { Button, Card, EmptyState, HealthBadge, PageHeader } from '../components/ui/Primitives';

export function DashboardPage() {
  const {
    activeWorkspace,
    activeWorkspaceId,
    properties,
    selectedPropertyId,
    includePrivate,
    refreshWorkspaceData,
  } = useWorkspace();
  const { pushToast } = useToast();
  const { mode } = useAuth();

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
  });

  const plannedQuery = useQuery({
    queryKey: ['planned', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listPlannedPurchases(activeWorkspaceId),
  });

  const purchasesQuery = useQuery({
    queryKey: ['purchases', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listPurchases(activeWorkspaceId),
  });

  const plansQuery = useQuery({
    queryKey: ['maintenance-plans', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listMaintenancePlans(activeWorkspaceId),
  });

  const logsQuery = useQuery({
    queryKey: ['service-logs', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listServiceLogs(activeWorkspaceId),
  });

  const locationsQuery = useQuery({
    queryKey: ['locations', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listLocations(activeWorkspaceId),
  });

  const allItems = assetsQuery.data ?? [];
  const filteredItems = allItems.filter((item) =>
    selectedPropertyId === 'all' ? true : item.asset.propertyId === selectedPropertyId
  );

  const ownedActive = filteredItems.filter(
    (item) => !TERMINAL_LIFECYCLE_STATES.has(item.asset.lifecycleState)
  );

  const plannedActive = (plannedQuery.data ?? []).filter(
    (p) =>
      p.status !== 'purchased' &&
      p.status !== 'cancelled' &&
      (selectedPropertyId === 'all' || p.targetPropertyId === selectedPropertyId)
  );

  const activeWarranties = ownedActive.filter(
    (i) => i.health.warranty === 'active' || i.health.warranty === 'expiring-soon'
  );
  const expiringWarranties = ownedActive.filter((i) => i.health.warranty === 'expiring-soon');
  const attentionItems = ownedActive.filter(
    (i) => i.health.attention === 'red' || i.health.attention === 'yellow'
  );

  const today = getTodayInTimezone(activeWorkspace?.timezone ?? 'Asia/Kolkata');
  const allPlans = (plansQuery.data ?? []).filter(
    (p) =>
      p.active &&
      (selectedPropertyId === 'all' ||
        p.propertyId === selectedPropertyId ||
        ownedActive.some((a) => a.asset.clientId === p.assetId))
  );
  const overduePlans = allPlans.filter((p) => p.nextDueDate < today);
  const upcomingPlans = allPlans.filter((p) => p.nextDueDate >= today);

  const serviceLogs = logsQuery.data ?? [];
  const currency = activeWorkspace?.currency ?? 'INR';
  const totalMaintenanceSpendMinor = serviceLogs
    .filter((l) => l.currency === currency && l.costMinor)
    .reduce((sum, l) => sum + (l.costMinor ?? 0), 0);

  const categoryBreakdown = Object.entries(
    ownedActive.reduce<Record<string, number>>((acc, item) => {
      acc[item.asset.category] = (acc[item.asset.category] ?? 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);

  const propertyMap = new Map(properties.map((p) => [p.clientId, p]));
  const locationMap = new Map((locationsQuery.data ?? []).map((l) => [l.clientId, l]));

  const handleLoadSample = async () => {
    if (mode === 'cloud') {
      pushToast('info', 'Switch to Local-First Mode in Settings or add real items in Cloud Mode.');
      return;
    }
    if (!activeWorkspaceId) return;
    await loadSampleHousehold(localStore, activeWorkspaceId);
    await refreshWorkspaceData();
    pushToast('success', 'Loaded clearly labelled sample household records.');
  };

  if (!assetsQuery.isLoading && allItems.length === 0 && properties.length === 0) {
    return (
      <div>
        <PageHeader
          title={`Welcome to ${activeWorkspace?.name ?? 'LIFTO'}`}
          subtitle="Start from an invoice or receipt, organise by home and room, and track every warranty and service log privately on your device."
        />
        <EmptyState
          icon={Package}
          title="Your ownership ledger is empty"
          description="Add your first asset from a photo, PDF invoice, or manual entry. You can also load clearly fictional sample records to explore the workflow."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link to="/assets/new">
                <Button>
                  <Plus className="h-4 w-4" />
                  Add First Asset
                </Button>
              </Link>
              <Button variant="secondary" onClick={handleLoadSample}>
                <Sparkles className="h-4 w-4" />
                Load Fictional Sample Household
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="Household Overview"
        subtitle={`${activeWorkspace?.name ?? 'Workspace'} · ${
          selectedPropertyId === 'all'
            ? 'All properties'
            : propertyMap.get(selectedPropertyId)?.name ?? 'Property'
        }`}
        actions={
          <>
            <Link to="/planned">
              <Button variant="secondary" size="sm">
                <ShoppingBag className="h-4 w-4" />
                Planned ({plannedActive.length})
              </Button>
            </Link>
            <Link to="/assets/new">
              <Button size="sm">
                <Plus className="h-4 w-4" />
                Add Asset
              </Button>
            </Link>
          </>
        }
      />

      {/* Primary KPI Strip (Strictly computed from IndexedDB records) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Owned Assets</span>
            <Package className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{ownedActive.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Planned</span>
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{plannedActive.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active Warranties</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{activeWarranties.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Expiring Soon</span>
            <CalendarClock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{expiringWarranties.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Overdue Care</span>
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </div>
          <div className="mt-2 text-2xl font-bold tabular-nums">{overduePlans.length}</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Service Spend</span>
            <Wrench className="h-4 w-4" />
          </div>
          <div className="mt-2 text-lg font-bold tabular-nums sm:text-xl">
            {formatMoney(totalMaintenanceSpendMinor, currency)}
          </div>
        </Card>
      </div>

      {/* Quick Action / Attention & Maintenance Row */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        {/* Needs Attention */}
        <Card className="min-w-0 overflow-hidden p-4 lg:col-span-1">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Needs Attention ({attentionItems.length})</h2>
            <Link to="/assets" className="shrink-0 text-xs font-medium text-brand-700 dark:text-blue-400">
              View all
            </Link>
          </div>
          {attentionItems.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No overdue maintenance, closing return windows, or expiring coverages right now.
            </p>
          ) : (
            <ul className="space-y-2">
              {attentionItems.slice(0, 5).map((item) => (
                <li key={item.asset.clientId} className="min-w-0">
                  <Link
                    to={`/assets/${item.asset.clientId}`}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-control border border-slate-100 p-2 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{item.asset.name}</div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {item.health.primaryReason}
                      </div>
                    </div>
                    <div className="shrink-0">
                      <HealthBadge attention={item.health.attention} compact />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Upcoming & Overdue Maintenance */}
        <Card className="min-w-0 overflow-hidden p-4 lg:col-span-1">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="min-w-0 text-sm font-semibold">
              Maintenance Schedule ({overduePlans.length} overdue · {upcomingPlans.length} upcoming)
            </h2>
            <Link to="/maintenance" className="shrink-0 text-xs font-medium text-brand-700 dark:text-blue-400">
              Open
            </Link>
          </div>
          {allPlans.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No maintenance plans scheduled yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {allPlans.slice(0, 5).map((plan) => {
                const isOverdue = plan.nextDueDate < today;
                return (
                  <li
                    key={plan.clientId}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-control border border-slate-100 p-2 dark:border-slate-800"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{plan.title}</div>
                      <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {plan.assetId ? 'Asset plan' : 'Property plan'}
                        {plan.assignedMemberLabel ? ` · ${plan.assignedMemberLabel}` : ''}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${
                        isOverdue
                          ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {formatCalendarDate(plan.nextDueDate)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {/* Distribution & Recent Purchases */}
        <Card className="min-w-0 overflow-hidden p-4 lg:col-span-1">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Category & Property Summary</h2>
            <Link to="/reports" className="shrink-0 text-xs font-medium text-brand-700 dark:text-blue-400">
              Reports
            </Link>
          </div>
          {categoryBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500">Add assets to view real category distribution.</p>
          ) : (
            <div className="space-y-2">
              {categoryBreakdown.slice(0, 4).map(([cat, count]) => (
                <div key={cat} className="flex items-center justify-between text-xs">
                  <span className="text-slate-700 dark:text-slate-300">
                    {ASSET_CATEGORY_LABELS[cat as keyof typeof ASSET_CATEGORY_LABELS] ?? cat}
                  </span>
                  <span className="font-semibold tabular-nums">{count}</span>
                </div>
              ))}
              <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5" /> Properties
                  </span>
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {properties.length}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                  <span className="flex items-center gap-1">
                    <Receipt className="h-3.5 w-3.5" /> Purchases logged
                  </span>
                  <span className="font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {(purchasesQuery.data ?? []).length}
                  </span>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Recently Added Assets */}
      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Recent Assets</h2>
          <Link to="/assets" className="text-sm font-medium text-brand-700 dark:text-blue-400">
            All {ownedActive.length} assets →
          </Link>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ownedActive.slice(0, 4).map((item) => (
            <AssetCard
              key={item.asset.clientId}
              item={item}
              propertyMap={propertyMap}
              locationMap={locationMap}
            />
          ))}
        </div>
      </div>

      {/* Recent Purchases */}
      {(purchasesQuery.data ?? []).length > 0 && (
        <Card className="min-w-0 overflow-hidden p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Recent Purchases</h2>
            <Link to="/purchases" className="text-xs font-medium text-brand-700 dark:text-blue-400">
              All purchases
            </Link>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(purchasesQuery.data ?? []).slice(0, 4).map((p) => (
              <Link
                key={p.clientId}
                to={`/purchases/${p.clientId}`}
                className="flex min-w-0 items-center justify-between gap-3 py-2.5 text-sm hover:opacity-80"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {p.sellerName || p.invoiceNumber || 'Purchase record'}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {formatCalendarDate(p.purchaseDate)} · {p.lineItems.length} item(s)
                    {p.documentIds.length > 0 ? (
                      <span className="ml-2 inline-flex items-center gap-1">
                        <FileText className="h-3 w-3" /> {p.documentIds.length} doc
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="shrink-0 font-semibold tabular-nums">
                  {formatMoney(p.totalAmountMinor, p.currency)}
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
