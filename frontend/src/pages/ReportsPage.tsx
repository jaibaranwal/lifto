import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Package, ShieldCheck, Wrench } from 'lucide-react';
import {
  ASSET_CATEGORY_LABELS,
  LIFECYCLE_LABELS,
  TERMINAL_LIFECYCLE_STATES,
  formatMoney,
  getTodayInTimezone,
} from '@lifto/shared';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { localStore } from '../data/local/LocalRepository';
import { dataStore } from '../data/store';
import { exportWorkspaceZip } from '../lib/backupZip';
import { Button, Card, EmptyState, PageHeader } from '../components/ui/Primitives';

function csvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function ReportsPage() {
  const { mode } = useAuth();
  const { activeWorkspaceId, activeWorkspace, includePrivate } = useWorkspace();
  const { pushToast } = useToast();
  const currency = activeWorkspace?.currency ?? 'INR';
  const tz = activeWorkspace?.timezone ?? 'Asia/Kolkata';

  const { data, isLoading } = useQuery({
    queryKey: ['reports', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: async () => {
      const [assetsWithHealth, properties, locations, purchases, serviceLogs, planned, docs] =
        await Promise.all([
          dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
          dataStore.listProperties(activeWorkspaceId),
          dataStore.listLocations(activeWorkspaceId),
          dataStore.listPurchases(activeWorkspaceId),
          dataStore.listServiceLogs(activeWorkspaceId),
          dataStore.listPlannedPurchases(activeWorkspaceId),
          dataStore.listDocuments(activeWorkspaceId),
        ]);
      return {
        assetsWithHealth,
        properties,
        locations,
        purchases,
        serviceLogs,
        planned,
        docs,
      };
    },
  });

  const handleExportCsv = () => {
    if (!data) return;
    const propMap = new Map(data.properties.map((p) => [p.clientId, p.name]));
    const locMap = new Map(data.locations.map((l) => [l.clientId, l.name]));

    const headers = [
      'Asset ID',
      'Name',
      'Category',
      'Lifecycle State',
      'Brand',
      'Model',
      'Serial Number',
      'Property',
      'Location',
      'Acquisition Date',
      'Purchase Price',
      'Currency',
      'Health Attention',
      'Warranty Status',
      'Integrity Status',
      'Verified',
    ];

    const rows = data.assetsWithHealth.map(({ asset, health }) => [
      asset.clientId,
      asset.name,
      ASSET_CATEGORY_LABELS[asset.category],
      LIFECYCLE_LABELS[asset.lifecycleState],
      asset.brand ?? '',
      asset.model ?? '',
      asset.serialNumber ?? '',
      asset.propertyId ? propMap.get(asset.propertyId) ?? '' : '',
      asset.locationId ? locMap.get(asset.locationId) ?? '' : '',
      asset.acquisitionDate ?? '',
      asset.purchasePriceMinor != null ? (asset.purchasePriceMinor / 100).toFixed(2) : '',
      asset.currency,
      health.attention,
      health.warranty,
      health.integrity,
      asset.verified ? 'Yes' : 'No',
    ]);

    const csv = [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (activeWorkspace?.name ?? 'lifto').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.download = `lifto-inventory-${slug}-${getTodayInTimezone(tz)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', 'Downloaded CSV inventory report.');
  };

  const handleExportZip = async () => {
    if (!activeWorkspaceId) return;
    try {
      if (mode === 'cloud') {
        const res = await apiClient.get<Blob>(`/workspaces/${activeWorkspaceId}/export`, {
          responseType: 'blob',
        });
        const url = URL.createObjectURL(res.data);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lifto-cloud-backup-${activeWorkspaceId.slice(0, 8)}.zip`;
        a.click();
        URL.revokeObjectURL(url);
        pushToast('success', 'Downloaded Cloud ZIP archive.');
        return;
      }
      const { blob, filename } = await exportWorkspaceZip(localStore, activeWorkspaceId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      pushToast('success', `Exported full ZIP archive (${filename}).`);
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'ZIP export failed'));
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-card bg-white dark:bg-[#131924]" />
          ))}
        </div>
      </div>
    );
  }

  const assets = data?.assetsWithHealth ?? [];
  const ownedAssets = assets.filter((a) => !TERMINAL_LIFECYCLE_STATES.has(a.asset.lifecycleState));
  const totalOwnedValuation = ownedAssets.reduce(
    (sum, item) => sum + (item.asset.purchasePriceMinor ?? 0),
    0
  );
  const totalMaintenanceSpend = (data?.serviceLogs ?? []).reduce(
    (sum, log) => sum + (log.costMinor ?? 0),
    0
  );
  const plannedBudget = (data?.planned ?? [])
    .filter((p) => p.status === 'planned' || p.status === 'researching')
    .reduce((sum, p) => sum + (p.budgetMinor ?? p.expectedPriceMinor ?? 0), 0);

  const healthCounts = {
    green: ownedAssets.filter((a) => a.health.attention === 'green').length,
    yellow: ownedAssets.filter((a) => a.health.attention === 'yellow').length,
    red: ownedAssets.filter((a) => a.health.attention === 'red').length,
    grey: ownedAssets.filter((a) => a.health.attention === 'grey').length,
  };

  const categoryBreakdown = Object.entries(
    ownedAssets.reduce<Record<string, { count: number; totalMinor: number }>>((acc, { asset }) => {
      const key = ASSET_CATEGORY_LABELS[asset.category];
      const curr = acc[key] ?? { count: 0, totalMinor: 0 };
      acc[key] = {
        count: curr.count + 1,
        totalMinor: curr.totalMinor + (asset.purchasePriceMinor ?? 0),
      };
      return acc;
    }, {})
  ).sort((a, b) => b[1].totalMinor - a[1].totalMinor);

  const propertyMap = new Map((data?.properties ?? []).map((p) => [p.clientId, p.name]));
  const propertyBreakdown = Object.entries(
    ownedAssets.reduce<Record<string, { count: number; totalMinor: number }>>((acc, { asset }) => {
      const key = asset.propertyId
        ? propertyMap.get(asset.propertyId) ?? 'Assigned Property'
        : 'Portable / Unassigned';
      const curr = acc[key] ?? { count: 0, totalMinor: 0 };
      acc[key] = {
        count: curr.count + 1,
        totalMinor: curr.totalMinor + (asset.purchasePriceMinor ?? 0),
      };
      return acc;
    }, {})
  ).sort((a, b) => b[1].count - a[1].count);

  return (
    <div>
      <PageHeader
        title="Reports &amp; Exports"
        subtitle="Portfolio valuation, maintenance spend, health breakdown, and portable exports computed from local records."
        actions={
          <>
            <Button variant="secondary" onClick={handleExportCsv} disabled={assets.length === 0}>
              <Download className="h-4 w-4" />
              Export CSV
            </Button>
            <Button onClick={handleExportZip}>
              <Download className="h-4 w-4" />
              Export Full ZIP
            </Button>
          </>
        }
      />

      {assets.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No inventory data to report yet"
          description="Add assets, purchases, or service logs to generate valuation, maintenance cost, and insurance-ready CSV exports."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Owned Asset Value</span>
                <Package className="h-4 w-4 text-brand-700 dark:text-blue-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {formatMoney(totalOwnedValuation, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Across {ownedAssets.length} active owned asset{ownedAssets.length === 1 ? '' : 's'}
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Maintenance &amp; Repair Spend</span>
                <Wrench className="h-4 w-4 text-brand-700 dark:text-blue-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {formatMoney(totalMaintenanceSpend, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {data?.serviceLogs.length ?? 0} logged service record
                {(data?.serviceLogs.length ?? 0) === 1 ? '' : 's'}
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Verification &amp; Health</span>
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {healthCounts.green} Healthy
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {healthCounts.yellow} attention · {healthCounts.red} action · {healthCounts.grey} pending
              </div>
            </Card>

            <Card className="p-4">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>Planned Budget</span>
                <BarChart3 className="h-4 w-4 text-brand-700 dark:text-blue-400" />
              </div>
              <div className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {formatMoney(plannedBudget, currency)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {(data?.docs.length ?? 0)} stored document{(data?.docs.length ?? 0) === 1 ? '' : 's'}
              </div>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                Category Breakdown
              </h2>
              <div className="space-y-3">
                {categoryBreakdown.map(([label, stats]) => {
                  const pct =
                    totalOwnedValuation > 0
                      ? Math.round((stats.totalMinor / totalOwnedValuation) * 100)
                      : Math.round((stats.count / Math.max(ownedAssets.length, 1)) * 100);
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {label} ({stats.count})
                        </span>
                        <span className="text-slate-600 dark:text-slate-400">
                          {formatMoney(stats.totalMinor, currency)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-brand-700 dark:bg-blue-500"
                          style={{ width: `${Math.max(pct, 4)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                Distribution by Property
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="pb-2 font-medium">Property</th>
                      <th className="pb-2 font-medium">Items</th>
                      <th className="pb-2 text-right font-medium">Recorded Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {propertyBreakdown.map(([name, stats]) => (
                      <tr key={name}>
                        <td className="py-2.5 font-medium text-slate-800 dark:text-slate-200">
                          {name}
                        </td>
                        <td className="py-2.5 text-slate-600 dark:text-slate-400">{stats.count}</td>
                        <td className="py-2.5 text-right font-medium text-slate-800 dark:text-slate-200">
                          {formatMoney(stats.totalMinor, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
