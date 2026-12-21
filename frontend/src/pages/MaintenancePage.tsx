import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CalendarClock, Plus, Trash2, Wrench } from 'lucide-react';
import {
  formatCalendarDate,
  formatMoney,
  getTodayInTimezone,
  SERVICE_LOG_TYPE_LABELS,
  SERVICE_LOG_TYPES,
  toMinorUnits,
  type ServiceLogType,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader } from '../components/ui/Primitives';
import { inferMimeType } from '../ocr/InvoiceExtractionService';
import { sha256Blob } from '../lib/sha256';

export function MaintenancePage() {
  const { activeWorkspace, activeWorkspaceId, properties, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const today = getTodayInTimezone(activeWorkspace?.timezone ?? 'Asia/Kolkata');
  const currency = activeWorkspace?.currency ?? 'INR';

  const [planOpen, setPlanOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);

  // Plan form
  const [targetType, setTargetType] = useState<'asset' | 'property'>('asset');
  const [targetAssetId, setTargetAssetId] = useState('');
  const [targetPropertyId, setTargetPropertyId] = useState('');
  const [planTitle, setPlanTitle] = useState('');
  const [planKind, setPlanKind] = useState<'recurring' | 'one-time'>('recurring');
  const [intervalMonths, setIntervalMonths] = useState('6');
  const [nextDueDate, setNextDueDate] = useState(today);
  const [assignedMember, setAssignedMember] = useState('');

  // Log form
  const [logTargetType, setLogTargetType] = useState<'asset' | 'property'>('asset');
  const [logAssetId, setLogAssetId] = useState('');
  const [logPropertyId, setLogPropertyId] = useState('');
  const [logPlanId, setLogPlanId] = useState('');
  const [logType, setLogType] = useState<ServiceLogType>('maintenance');
  const [logDate, setLogDate] = useState(today);
  const [logProvider, setLogProvider] = useState('');
  const [logCost, setLogCost] = useState('');
  const [logDesc, setLogDesc] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, true],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate: true }),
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

  const assets = (assetsQuery.data ?? []).map((a) => a.asset);
  const assetMap = new Map(assets.map((a) => [a.clientId, a]));
  const propMap = new Map(properties.map((p) => [p.clientId, p]));

  const activePlans = (plansQuery.data ?? []).filter((p) => p.active);
  const logs = logsQuery.data ?? [];

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    const assetId = targetType === 'asset' ? targetAssetId || null : null;
    const propertyId =
      targetType === 'property'
        ? targetPropertyId || null
        : assetId
          ? assetMap.get(assetId)?.propertyId ?? null
          : null;

    if (!assetId && !propertyId) {
      pushToast('error', 'Select an asset or property.');
      return;
    }

    await dataStore.createMaintenancePlan({
      workspaceId: activeWorkspaceId,
      assetId,
      propertyId,
      title: planTitle.trim(),
      kind: planKind,
      intervalMonths: planKind === 'recurring' ? Number(intervalMonths) || 6 : undefined,
      nextDueDate,
      assignedMemberLabel: assignedMember.trim() || undefined,
      currency,
      active: true,
    });
    await refreshWorkspaceData();
    setPlanOpen(false);
    setPlanTitle('');
    pushToast('success', 'Maintenance plan added.');
  };

  const handleCreateLog = async (e: React.FormEvent) => {
    e.preventDefault();
    const assetId = logTargetType === 'asset' ? logAssetId || null : null;
    const propertyId =
      logTargetType === 'property'
        ? logPropertyId || null
        : assetId
          ? assetMap.get(assetId)?.propertyId ?? null
          : null;

    if (!assetId && !propertyId) {
      pushToast('error', 'Select an asset or property.');
      return;
    }

    const documentIds: string[] = [];
    if (receiptFile) {
      const mime = inferMimeType(receiptFile);
      if (mime) {
        const sha = await sha256Blob(receiptFile);
        const doc = await dataStore.createDocument({
          workspaceId: activeWorkspaceId,
          documentType: 'service-receipt',
          originalFilename: receiptFile.name,
          mimeType: mime,
          sha256: sha,
          originalBlob: receiptFile,
          assetIds: assetId ? [assetId] : [],
          propertyIds: propertyId ? [propertyId] : [],
        });
        documentIds.push(doc.clientId);
      }
    }

    await dataStore.createServiceLog({
      workspaceId: activeWorkspaceId,
      assetId,
      propertyId,
      maintenancePlanId: logPlanId || null,
      type: logType,
      serviceDate: logDate,
      provider: logProvider.trim() || undefined,
      description: logDesc.trim(),
      costMinor: toMinorUnits(logCost, currency),
      currency,
      coveredByCoverageId: null,
      outcome: 'resolved',
      documentIds,
    });

    await refreshWorkspaceData();
    setLogOpen(false);
    setLogDesc('');
    setLogCost('');
    setLogPlanId('');
    setReceiptFile(null);
    pushToast('success', 'Service log recorded.');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maintenance & Service"
        subtitle="Schedule recurring or one-time care for both individual assets and entire properties."
        actions={
          <>
            <Button variant="secondary" onClick={() => setPlanOpen(true)}>
              <CalendarClock className="h-4 w-4" />
              New Plan
            </Button>
            <Button onClick={() => setLogOpen(true)}>
              <Plus className="h-4 w-4" />
              Log Service
            </Button>
          </>
        }
      />

      {/* Active Plans */}
      <Card className="space-y-3 p-5">
        <h2 className="text-sm font-semibold">Active Maintenance Plans ({activePlans.length})</h2>
        {activePlans.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No maintenance plans yet"
            description="Add recurring tasks like HVAC filter cleanings, water purifier service, or vehicle checks."
            action={
              <Button size="sm" onClick={() => setPlanOpen(true)}>
                Create Plan
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {activePlans.map((plan) => {
              const overdue = plan.nextDueDate < today;
              const targetLabel = plan.assetId
                ? assetMap.get(plan.assetId)?.name ?? 'Asset'
                : plan.propertyId
                  ? `Property: ${propMap.get(plan.propertyId)?.name ?? 'Property'}`
                  : 'General';
              return (
                <div
                  key={plan.clientId}
                  className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{plan.title}</span>
                      {overdue && (
                        <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-950 dark:text-red-300">
                          Overdue
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {targetLabel} · Due {formatCalendarDate(plan.nextDueDate)}
                      {plan.kind === 'recurring' && plan.intervalMonths
                        ? ` · Every ${plan.intervalMonths}m`
                        : ' · One-time'}
                      {plan.assignedMemberLabel ? ` · Assigned: ${plan.assignedMemberLabel}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setLogTargetType(plan.assetId ? 'asset' : 'property');
                        setLogAssetId(plan.assetId ?? '');
                        setLogPropertyId(plan.propertyId ?? '');
                        setLogPlanId(plan.clientId);
                        setLogDesc(`Completed: ${plan.title}`);
                        setLogOpen(true);
                      }}
                    >
                      Mark Complete
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await dataStore.deleteMaintenancePlan(activeWorkspaceId, plan.clientId);
                        await refreshWorkspaceData();
                        pushToast('info', 'Plan deleted.');
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Service & Repair History */}
      <Card className="space-y-3 p-5">
        <h2 className="text-sm font-semibold">Service & Repair History ({logs.length})</h2>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">No service logs recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.map((log) => {
              const target = log.assetId
                ? assetMap.get(log.assetId)?.name ?? 'Asset'
                : log.propertyId
                  ? `Property: ${propMap.get(log.propertyId)?.name ?? 'Property'}`
                  : 'General';
              return (
                <div key={log.clientId} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div>
                    <div className="font-medium">
                      {SERVICE_LOG_TYPE_LABELS[log.type]} ·{' '}
                      {log.assetId ? (
                        <Link
                          to={`/assets/${log.assetId}`}
                          className="text-brand-700 hover:underline dark:text-blue-400"
                        >
                          {target}
                        </Link>
                      ) : (
                        <span>{target}</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{log.description}</p>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {formatCalendarDate(log.serviceDate)}
                      {log.provider ? ` · ${log.provider}` : ''}
                      {log.documentIds.length > 0 ? ` · ${log.documentIds.length} receipt(s)` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 font-semibold tabular-nums">
                    {formatMoney(log.costMinor, log.currency)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Modal: Create Plan */}
      <Modal open={planOpen} onClose={() => setPlanOpen(false)} title="Create Maintenance Plan">
        <form onSubmit={handleCreatePlan} className="space-y-3">
          <Field label="Applies To">
            <select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as 'asset' | 'property')}
              className={inputCls}
            >
              <option value="asset">Specific Asset</option>
              <option value="property">Entire Property</option>
            </select>
          </Field>

          {targetType === 'asset' ? (
            <Field label="Asset *">
              <select
                required
                value={targetAssetId}
                onChange={(e) => setTargetAssetId(e.target.value)}
                className={inputCls}
              >
                <option value="">Choose an asset…</option>
                {assets.map((a) => (
                  <option key={a.clientId} value={a.clientId}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Property *">
              <select
                required
                value={targetPropertyId}
                onChange={(e) => setTargetPropertyId(e.target.value)}
                className={inputCls}
              >
                <option value="">Choose a property…</option>
                {properties.map((p) => (
                  <option key={p.clientId} value={p.clientId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field label="Task Title *">
            <input
              required
              value={planTitle}
              onChange={(e) => setPlanTitle(e.target.value)}
              placeholder="e.g., AC filter clean or Chimney service"
              className={inputCls}
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Schedule">
              <select
                value={planKind}
                onChange={(e) => setPlanKind(e.target.value as 'recurring' | 'one-time')}
                className={inputCls}
              >
                <option value="recurring">Recurring</option>
                <option value="one-time">One-time</option>
              </select>
            </Field>
            {planKind === 'recurring' && (
              <Field label="Interval (months)">
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={intervalMonths}
                  onChange={(e) => setIntervalMonths(e.target.value)}
                  className={inputCls}
                />
              </Field>
            )}
            <Field label="Next Due Date *">
              <input
                type="date"
                required
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Assigned Member">
              <input
                value={assignedMember}
                onChange={(e) => setAssignedMember(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Plan</Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Log Service */}
      <Modal open={logOpen} onClose={() => setLogOpen(false)} title="Record Service / Repair">
        <form onSubmit={handleCreateLog} className="space-y-3">
          <Field label="Applies To">
            <select
              value={logTargetType}
              onChange={(e) => setLogTargetType(e.target.value as 'asset' | 'property')}
              className={inputCls}
            >
              <option value="asset">Specific Asset</option>
              <option value="property">Property-Level Work</option>
            </select>
          </Field>

          {logTargetType === 'asset' ? (
            <Field label="Asset *">
              <select
                required
                value={logAssetId}
                onChange={(e) => setLogAssetId(e.target.value)}
                className={inputCls}
              >
                <option value="">Choose an asset…</option>
                {assets.map((a) => (
                  <option key={a.clientId} value={a.clientId}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Property *">
              <select
                required
                value={logPropertyId}
                onChange={(e) => setLogPropertyId(e.target.value)}
                className={inputCls}
              >
                <option value="">Choose a property…</option>
                {properties.map((p) => (
                  <option key={p.clientId} value={p.clientId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Type">
              <select
                value={logType}
                onChange={(e) => setLogType(e.target.value as ServiceLogType)}
                className={inputCls}
              >
                {SERVICE_LOG_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {SERVICE_LOG_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Service Date *">
              <input
                type="date"
                required
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Description *">
            <input
              required
              value={logDesc}
              onChange={(e) => setLogDesc(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Provider / Technician">
              <input
                value={logProvider}
                onChange={(e) => setLogProvider(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label={`Cost (${currency})`}>
              <input
                type="number"
                step="0.01"
                min="0"
                value={logCost}
                onChange={(e) => setLogCost(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Attach Service Receipt (optional)">
            <input
              type="file"
              accept="image/*,application/pdf,.heic,.heif"
              onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-control file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">
              <Wrench className="h-4 w-4" />
              Save Log
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
