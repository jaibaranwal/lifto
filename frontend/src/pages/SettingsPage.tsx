import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  Laptop,
  Lock,
  Moon,
  Plus,
  Shield,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { getBrowserTimezone } from '@lifto/shared';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useTheme } from '../app/ThemeContext';
import { useToast } from '../app/ToastContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { cloudStore } from '../data/cloud/CloudRepository';
import { localStore } from '../data/local/LocalRepository';
import { dataStore } from '../data/store';
import { exportWorkspaceZip, restoreWorkspaceZip, type RestoreSummary } from '../lib/backupZip';
import {
  formatBytes,
  getBrowserStorageStatus,
  requestPersistentStorage,
} from '../lib/storageQuota';
import { Button, Card, Field, Modal, PageHeader, inputCls } from '../components/ui/Primitives';

const COMMON_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'];
const COMMON_TIMEZONES = Array.from(
  new Set([
    'Asia/Kolkata',
    getBrowserTimezone(),
    'UTC',
    'America/New_York',
    'Europe/London',
    'Asia/Singapore',
  ])
);

export function SettingsPage() {
  const {
    mode,
    user,
    isAuthenticated,
    localModeEnabled,
    backendHealth,
    linkGoogle,
    unlinkGoogle,
    logout,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const { pushToast } = useToast();
  const {
    workspaces,
    activeWorkspace,
    activeWorkspaceId,
    setActiveWorkspaceId,
    includePrivate,
    setIncludePrivate,
    refreshWorkspaceData,
  } = useWorkspace();

  // Edit active workspace state
  const [wsName, setWsName] = useState('');
  const [wsType, setWsType] = useState<'personal' | 'household'>('household');
  const [wsCurrency, setWsCurrency] = useState('INR');
  const [wsTimezone, setWsTimezone] = useState('Asia/Kolkata');
  const [warrantyDays, setWarrantyDays] = useState(30);
  const [returnDays, setReturnDays] = useState(7);
  const [serviceDays, setServiceDays] = useState(14);
  const [savingWs, setSavingWs] = useState(false);

  // Create new workspace modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState<'personal' | 'household'>('household');
  const [newWsCurrency, setNewWsCurrency] = useState('INR');

  // Backup / Restore / Account Security
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreSummary, setRestoreSummary] = useState<RestoreSummary | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [migrationStatus, setMigrationStatus] = useState<string | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');

  // Account Password / Delete state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!activeWorkspace) return;
    setWsName(activeWorkspace.name);
    setWsType(activeWorkspace.type);
    setWsCurrency(activeWorkspace.currency);
    setWsTimezone(activeWorkspace.timezone);
    setWarrantyDays(activeWorkspace.settings.health.warrantyExpiringDays);
    setReturnDays(activeWorkspace.settings.health.returnWindowAlertDays);
    setServiceDays(activeWorkspace.settings.health.serviceDueSoonDays);
  }, [activeWorkspace]);

  const storageQuery = useQuery({
    queryKey: ['storage-status', activeWorkspaceId],
    queryFn: getBrowserStorageStatus,
  });

  const localRecordsQuery = useQuery({
    queryKey: ['local-legacy-records'],
    queryFn: async () => {
      const list = await localStore.listWorkspaces();
      let assetCount = 0;
      for (const w of list) {
        const assets = await localStore.listAssetsWithHealth(w.clientId, { includePrivate: true });
        assetCount += assets.length;
      }
      return { workspaceCount: list.length, assetCount };
    },
  });

  const handleSaveWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    setSavingWs(true);
    try {
      await dataStore.updateWorkspace(activeWorkspace.clientId, {
        name: wsName.trim() || activeWorkspace.name,
        type: wsType,
        currency: wsCurrency,
        locale: wsCurrency === 'USD' ? 'en-US' : 'en-IN',
        timezone: wsTimezone,
        settings: {
          health: {
            warrantyExpiringDays: Number(warrantyDays) || 30,
            returnWindowAlertDays: Number(returnDays) || 7,
            serviceDueSoonDays: Number(serviceDays) || 14,
          },
        },
      });
      await refreshWorkspaceData();
      pushToast('success', 'Workspace preferences saved.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to update workspace');
    } finally {
      setSavingWs(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    try {
      const created = await dataStore.createWorkspace({
        name: newWsName.trim(),
        type: newWsType,
        currency: newWsCurrency,
        timezone: getBrowserTimezone(),
      });
      await refreshWorkspaceData();
      setActiveWorkspaceId(created.clientId);
      setNewWsName('');
      setCreateOpen(false);
      pushToast('success', `Created workspace "${created.name}".`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create workspace');
    }
  };

  const handleRequestPersistence = async () => {
    const granted = await requestPersistentStorage();
    await storageQuery.refetch();
    if (granted) {
      pushToast('success', 'Browser granted persistent storage for this origin.');
    } else {
      pushToast(
        'info',
        'Persistent storage was not automatically granted. Export ZIP backups regularly.'
      );
    }
  };

  const handleExportZip = async () => {
    if (!activeWorkspaceId) return;
    setExporting(true);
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
        pushToast('success', 'Downloaded Cloud ZIP backup.');
        return;
      }
      const { blob, filename, manifest } = await exportWorkspaceZip(localStore, activeWorkspaceId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      pushToast(
        'success',
        `Backup exported (${manifest.counts.assets} assets, ${manifest.counts.documents} files).`
      );
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'Export failed'));
    } finally {
      setExporting(false);
    }
  };

  const handleMigrateLocalToCloud = async () => {
    if (mode !== 'cloud' || !isAuthenticated || !activeWorkspaceId) return;
    setMigrating(true);
    setMigrationStatus('Inspecting browser-local workspaces…');
    try {
      const localWorkspaces = await localStore.listWorkspaces();
      if (localWorkspaces.length === 0) {
        setMigrationStatus('No local workspaces found in IndexedDB.');
        return;
      }

      let totalDocsUploaded = 0;
      let totalCreated = 0;
      let totalSkipped = 0;

      for (const localWs of localWorkspaces) {
        const [props, locs, assetsWithHealth, purchases, coverages, docs] = await Promise.all([
          localStore.listProperties(localWs.clientId),
          localStore.listLocations(localWs.clientId),
          localStore.listAssetsWithHealth(localWs.clientId, { includePrivate: true }),
          localStore.listPurchases(localWs.clientId),
          localStore.listCoverages(localWs.clientId),
          localStore.listDocuments(localWs.clientId),
        ]);

        // Skip completely empty default workspaces
        if (props.length === 0 && assetsWithHealth.length === 0 && docs.length === 0) continue;

        setMigrationStatus(`Uploading records from "${localWs.name}"…`);
        const batchRes = await apiClient.post<{
          created: number;
          skipped: number;
        }>(`/workspaces/${activeWorkspaceId}/sync/import/batch`, {
          properties: props,
          locations: locs,
          assets: assetsWithHealth.map((a) => a.asset),
          purchases,
          coverages,
        });
        totalCreated += batchRes.data.created;
        totalSkipped += batchRes.data.skipped;

        for (const doc of docs) {
          const blobs = await localStore.getDocumentBlobs(doc.clientId);
          if (!blobs?.originalBlob) continue;
          setMigrationStatus(`Uploading document ${doc.originalFilename}…`);
          await cloudStore.createDocument({
            clientId: doc.clientId,
            workspaceId: activeWorkspaceId,
            documentType: doc.documentType,
            originalFilename: doc.originalFilename,
            mimeType: doc.mimeType,
            sha256: doc.sha256,
            originalBlob: blobs.originalBlob,
            previewBlob: blobs.previewBlob,
            thumbnailBlob: blobs.thumbnailBlob,
            assetIds: doc.assetIds,
            purchaseIds: doc.purchaseIds,
            propertyIds: doc.propertyIds,
            extraction: doc.extraction,
          });
          totalDocsUploaded += 1;
        }
      }

      await refreshWorkspaceData();
      const summaryMsg = `Import complete: ${totalCreated} created, ${totalSkipped} skipped (already present), ${totalDocsUploaded} files verified via SHA-256.`;
      setMigrationStatus(summaryMsg);
      pushToast('success', 'Browser data imported into your workspace.');
    } catch (err) {
      const msg = getApiErrorMessage(err, 'Cloud migration failed');
      setMigrationStatus(`Migration paused with error (safe to retry): ${msg}`);
      pushToast('error', msg);
    } finally {
      setMigrating(false);
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoring(true);
    setRestoreSummary(null);
    try {
      const summary = await restoreWorkspaceZip(localStore, file);
      setRestoreSummary(summary);
      await refreshWorkspaceData();
      await storageQuery.refetch();
      setActiveWorkspaceId(summary.manifest.workspace.clientId);
      pushToast(
        'success',
        `Restored "${summary.manifest.workspace.name}" (${summary.verifiedFiles} verified files).`
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to restore ZIP archive');
    } finally {
      setRestoring(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await apiClient.patch('/users/me/password', {
        ...(user?.hasPassword ? { currentPassword } : {}),
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      pushToast('success', 'Password updated. Sign in again to continue.');
      await logout();
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'Failed to update password'));
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAccount(true);
    try {
      await apiClient.delete('/users/me', {
        data: user?.hasPassword
          ? { password: deletePassword }
          : { confirmDelete: deleteConfirmText },
      });
      pushToast('info', 'Account deleted.');
      await logout();
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'Could not delete account'));
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleClearAll = async () => {
    if (clearConfirmText !== 'CLEAR') return;
    try {
      await localStore.clearAllLocalData();
      await localStore.ensureDefaultWorkspace();
      await refreshWorkspaceData();
      await storageQuery.refetch();
      setRestoreSummary(null);
      setClearConfirmText('');
      setClearModalOpen(false);
      pushToast('success', 'All local IndexedDB data cleared.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to clear local data');
    }
  };

  const st = storageQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings &amp; Portability"
        subtitle="Manage workspace preferences, themes, privacy visibility, local browser storage, and ZIP backups."
      />

      {/* Appearance */}
      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Appearance</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Choose how LIFTO renders on this device. Saved persistently in local storage.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:max-w-md">
          {(
            [
              { id: 'light', label: 'Light', Icon: Sun },
              { id: 'dark', label: 'Dark', Icon: Moon },
              { id: 'system', label: 'System', Icon: Laptop },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTheme(id)}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-control border px-3 py-2 text-sm font-medium transition-colors ${
                theme === id
                  ? 'border-brand-700 bg-brand-50 text-brand-800 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </Card>

      {/* Workspaces & Active Preferences */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Workspace &amp; Health Preferences
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Switch households or configure currency, timezone, and health alert lead times.
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New Workspace
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          {workspaces.map((ws) => (
            <button
              key={ws.clientId}
              type="button"
              onClick={() => setActiveWorkspaceId(ws.clientId)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                ws.clientId === activeWorkspaceId
                  ? 'border-brand-700 bg-brand-700 text-white dark:border-blue-600 dark:bg-blue-600'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300'
              }`}
            >
              {ws.name} ({ws.currency})
            </button>
          ))}
        </div>

        <form onSubmit={handleSaveWorkspace} className="grid gap-4 sm:grid-cols-2">
          <Field label="Workspace Name">
            <input
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              className={inputCls}
              required
            />
          </Field>

          <Field label="Workspace Type">
            <select
              value={wsType}
              onChange={(e) => setWsType(e.target.value as 'personal' | 'household')}
              className={inputCls}
            >
              <option value="household">Household</option>
              <option value="personal">Personal</option>
            </select>
          </Field>

          <Field label="Default Currency">
            <select
              value={wsCurrency}
              onChange={(e) => setWsCurrency(e.target.value)}
              className={inputCls}
            >
              {COMMON_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Workspace Timezone (IANA)">
            <select
              value={wsTimezone}
              onChange={(e) => setWsTimezone(e.target.value)}
              className={inputCls}
            >
              {COMMON_TIMEZONES.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </Field>

          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <Field label="Warranty Alert (days)">
              <input
                type="number"
                min={1}
                max={180}
                value={warrantyDays}
                onChange={(e) => setWarrantyDays(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
            <Field label="Return Alert (days)">
              <input
                type="number"
                min={1}
                max={60}
                value={returnDays}
                onChange={(e) => setReturnDays(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
            <Field label="Service Alert (days)">
              <input
                type="number"
                min={1}
                max={90}
                value={serviceDays}
                onChange={(e) => setServiceDays(Number(e.target.value))}
                className={inputCls}
              />
            </Field>
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" disabled={savingWs}>
              {savingWs ? 'Saving...' : 'Save Workspace Settings'}
            </Button>
          </div>
        </form>

        <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 text-slate-500" />
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Include private assets in household views
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                When disabled, private assets and their linked private purchases/documents are excluded from Dashboard, Assets, and Search.
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={includePrivate}
            onChange={(e) => setIncludePrivate(e.target.checked)}
            aria-label="Include private assets in household views"
            className="h-5 w-5 accent-brand-700"
          />
        </div>
      </Card>

      {/* Backup & Restore */}
      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Backup &amp; Restore (Portability Archive)
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Exports a versioned ZIP archive containing `manifest.json`, workspace records, and untouched original invoice bytes with SHA-256 verification.
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <Button onClick={handleExportZip} disabled={exporting || !activeWorkspaceId}>
            <Download className="h-4 w-4" />
            {exporting ? 'Creating ZIP...' : 'Export Backup (.zip)'}
          </Button>

          <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-control border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">
            <Upload className="h-4 w-4" />
            <span>{restoring ? 'Restoring...' : 'Restore from ZIP'}</span>
            <input
              type="file"
              accept=".zip,application/zip"
              onChange={handleRestoreFile}
              disabled={restoring}
              className="sr-only"
            />
          </label>
        </div>

        {restoreSummary && (
          <div className="mt-4 rounded-card border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              Restored workspace &quot;{restoreSummary.manifest.workspace.name}&quot;
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4">
              <span>Properties: {restoreSummary.restoredCounts.properties ?? 0}</span>
              <span>Assets: {restoreSummary.restoredCounts.assets ?? 0}</span>
              <span>Purchases: {restoreSummary.restoredCounts.purchases ?? 0}</span>
              <span>Verified files: {restoreSummary.verifiedFiles}</span>
            </div>
            {restoreSummary.skippedDuplicates > 0 && (
              <div className="mt-1">
                Skipped duplicate records: {restoreSummary.skippedDuplicates}
              </div>
            )}
            {restoreSummary.warnings.length > 0 && (
              <ul className="mt-2 list-disc pl-4 text-amber-800 dark:text-amber-300">
                {restoreSummary.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      {/* Account Security & Connected Sign-In */}
      {isAuthenticated && user && (
        <Card className="space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <Shield className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Account &amp; Security
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Signed in as <strong>{user.name}</strong> ({user.email}) · Sign-in methods:{' '}
                {user.authProviders.join(', ')}
              </p>
            </div>
            {user.authProviders.includes('google') ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={!user.hasPassword}
                onClick={async () => {
                  try {
                    await unlinkGoogle();
                    pushToast('success', 'Unlinked Google Sign-In.');
                  } catch (err) {
                    pushToast('error', err instanceof Error ? err.message : 'Failed to unlink Google');
                  }
                }}
              >
                {user.hasPassword ? 'Unlink Google' : 'Set Password Before Unlinking Google'}
              </Button>
            ) : (
              <div className="max-w-[260px]">
                <GoogleSignInButton
                  enabled={backendHealth.googleSignInEnabled}
                  clientId={backendHealth.googleClientId}
                  labelText="continue_with"
                  onCredential={async (cred) => {
                    try {
                      await linkGoogle(cred);
                      pushToast('success', 'Linked Google account.');
                    } catch (err) {
                      pushToast('error', err instanceof Error ? err.message : 'Could not link Google');
                    }
                  }}
                />
              </div>
            )}
          </div>

          <div className="grid gap-6 border-t border-slate-200 pt-4 dark:border-slate-800 lg:grid-cols-2">
            <form onSubmit={handleUpdatePassword} className="space-y-3">
              <div className="text-sm font-medium">
                {user.hasPassword ? 'Change Password' : 'Set Account Password'}
              </div>
              {user.hasPassword && (
                <Field label="Current Password">
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={inputCls}
                    required
                  />
                </Field>
              )}
              <Field label="New Password" hint="Minimum 10 characters">
                <input
                  type="password"
                  minLength={10}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Button size="sm" type="submit" disabled={savingPassword}>
                {savingPassword ? 'Updating…' : user.hasPassword ? 'Update Password' : 'Set Password'}
              </Button>
            </form>

            <form onSubmit={handleDeleteAccount} className="space-y-3">
              <div className="text-sm font-medium text-red-700 dark:text-red-400">
                Delete Account
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Permanently deletes your account. Shared households with other members require ownership transfer first.
              </p>
              {user.hasPassword ? (
                <Field label="Confirm Password">
                  <input
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    className={inputCls}
                    required
                  />
                </Field>
              ) : (
                <Field label='Type "DELETE" to confirm'>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="DELETE"
                    className={inputCls}
                    required
                  />
                </Field>
              )}
              <Button size="sm" variant="danger" type="submit" disabled={deletingAccount}>
                <Trash2 className="h-3.5 w-3.5" />
                {deletingAccount ? 'Deleting…' : 'Delete My Account'}
              </Button>
            </form>
          </div>
        </Card>
      )}

      {/* Browser Cache & Legacy Import (only shown when local mode opted-in or legacy browser records exist) */}
      {(localModeEnabled || (localRecordsQuery.data?.assetCount ?? 0) > 0) && (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
                <HardDrive className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Device Browser Storage
              </h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Detected {localRecordsQuery.data?.assetCount ?? 0} browser-local record(s) on this device. You can import them into this workspace with duplicate protection or clear browser storage.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {mode === 'cloud' && isAuthenticated && (localRecordsQuery.data?.assetCount ?? 0) > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={migrating}
                  onClick={() => void handleMigrateLocalToCloud()}
                >
                  <Database className="h-4 w-4" />
                  {migrating ? 'Importing…' : 'Import Browser Records to Account'}
                </Button>
              )}
              {st?.persisted !== true && (
                <Button size="sm" variant="secondary" onClick={handleRequestPersistence}>
                  Request Persistent Storage
                </Button>
              )}
              <Button size="sm" variant="danger" onClick={() => setClearModalOpen(true)}>
                <Trash2 className="h-4 w-4" />
                Clear Browser Storage
              </Button>
            </div>
          </div>

          {st?.supported && (
            <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center justify-between">
                <span>
                  Used: {formatBytes(st.usageBytes)} / {formatBytes(st.quotaBytes)} ({st.usagePercent}%)
                </span>
                <span>
                  Persistence: {st.persisted === true ? 'Granted' : 'Best-effort'}
                </span>
              </div>
            </div>
          )}

          {migrationStatus && (
            <p className="rounded-control border border-slate-200 bg-slate-50 p-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {migrationStatus}
            </p>
          )}
        </Card>
      )}

      {backendHealth.storageUsage && backendHealth.storageUsage.warnings.length > 0 && (
        <Card className="border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="font-semibold">Storage Budget Notice</div>
          <p className="mt-1">{backendHealth.storageUsage.warnings.join(' ')}</p>
        </Card>
      )}

      {/* New Workspace Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Workspace">
        <form onSubmit={handleCreateWorkspace} className="space-y-4">
          <Field label="Workspace Name">
            <input
              type="text"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="e.g., Family Home or Personal Gear"
              className={inputCls}
              required
            />
          </Field>
          <Field label="Workspace Type">
            <select
              value={newWsType}
              onChange={(e) => setNewWsType(e.target.value as 'personal' | 'household')}
              className={inputCls}
            >
              <option value="household">Household</option>
              <option value="personal">Personal</option>
            </select>
          </Field>
          <Field label="Currency">
            <select
              value={newWsCurrency}
              onChange={(e) => setNewWsCurrency(e.target.value)}
              className={inputCls}
            >
              {COMMON_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Workspace</Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Clear Modal */}
      <Modal
        open={clearModalOpen}
        onClose={() => {
          setClearModalOpen(false);
          setClearConfirmText('');
        }}
        title="Confirm Local Data Wipe"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-control border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              This deletes every workspace, asset, invoice, and document stored in IndexedDB on this browser. Type <strong>CLEAR</strong> below to confirm.
            </span>
          </div>
          <Field label='Type "CLEAR" to confirm'>
            <input
              type="text"
              value={clearConfirmText}
              onChange={(e) => setClearConfirmText(e.target.value)}
              placeholder="CLEAR"
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setClearModalOpen(false);
                setClearConfirmText('');
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={clearConfirmText !== 'CLEAR'}
              onClick={handleClearAll}
            >
              Erase Local Database
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
