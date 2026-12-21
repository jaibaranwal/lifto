import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Edit3,
  FilePlus,
  History,
  MapPin,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  ASSET_LIFECYCLE_STATES,
  COVERAGE_KIND_LABELS,
  COVERAGE_KINDS,
  formatCalendarDate,
  formatMoney,
  getTodayInTimezone,
  LIFECYCLE_LABELS,
  SERVICE_LOG_TYPE_LABELS,
  SERVICE_LOG_TYPES,
  toMinorUnits,
  type AssetCategory,
  type AssetLifecycleState,
  type CoverageKind,
  type DocumentType,
  type ServiceLogType,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { DocumentPreview } from '../components/DocumentPreview';
import {
  Button,
  Card,
  Field,
  HealthBadge,
  inputCls,
  IntegrityBadge,
  Modal,
  PageHeader,
  WarrantyBadge,
} from '../components/ui/Primitives';
import { inferMimeType } from '../ocr/InvoiceExtractionService';
import { decodeHeicToJpeg, isHeicFile, resizeImageBlob } from '../ocr/heicDecode';
import { sha256Blob } from '../lib/sha256';

type TabKey = 'overview' | 'purchase' | 'documents' | 'coverage' | 'maintenance' | 'timeline';

export function AssetDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { activeWorkspace, activeWorkspaceId, properties, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const [tab, setTab] = useState<TabKey>('overview');

  const [editOpen, setEditOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [coverageOpen, setCoverageOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);

  const assetQuery = useQuery({
    queryKey: ['asset-detail', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.getAssetWithHealth(activeWorkspaceId, id!),
  });

  const locationsQuery = useQuery({
    queryKey: ['locations', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listLocations(activeWorkspaceId),
  });

  const docsQuery = useQuery({
    queryKey: ['asset-docs', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: async () => {
      const all = await dataStore.listDocuments(activeWorkspaceId);
      return all.filter((d) => d.assetIds.includes(id!));
    },
  });

  const purchaseQuery = useQuery({
    queryKey: ['asset-purchase', activeWorkspaceId, assetQuery.data?.asset.purchaseId],
    enabled: Boolean(activeWorkspaceId && assetQuery.data?.asset.purchaseId),
    queryFn: () => dataStore.getPurchase(activeWorkspaceId, assetQuery.data!.asset.purchaseId!),
  });

  const logsQuery = useQuery({
    queryKey: ['asset-logs', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: async () => {
      const all = await dataStore.listServiceLogs(activeWorkspaceId);
      return all.filter((l) => l.assetId === id);
    },
  });

  const timelineQuery = useQuery({
    queryKey: ['asset-timeline', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.listTimelineEvents(activeWorkspaceId, id!),
  });

  // Modal state hooks
  const item = assetQuery.data;
  const asset = item?.asset;
  const currency = asset?.currency ?? activeWorkspace?.currency ?? 'INR';
  const today = getTodayInTimezone(activeWorkspace?.timezone ?? 'Asia/Kolkata');

  const [editForm, setEditForm] = useState({
    name: '',
    brand: '',
    model: '',
    serialNumber: '',
    category: 'electronics' as AssetCategory,
    lifecycleState: 'owned' as AssetLifecycleState,
    custodianLabel: '',
    visibility: 'workspace' as 'workspace' | 'private',
    priceMajor: '',
    notes: '',
    noWarrantyExpected: false,
    noDocumentExpected: false,
  });

  const [movePropertyId, setMovePropertyId] = useState('');
  const [moveLocationId, setMoveLocationId] = useState('');

  const [covKind, setCovKind] = useState<CoverageKind>('manufacturer-warranty');
  const [covProvider, setCovProvider] = useState('');
  const [covStart, setCovStart] = useState(today);
  const [covEnd, setCovEnd] = useState('');
  const [covPolicy, setCovPolicy] = useState('');

  const [planTitle, setPlanTitle] = useState('');
  const [planKind, setPlanKind] = useState<'recurring' | 'one-time'>('recurring');
  const [planInterval, setPlanInterval] = useState('6');
  const [planDue, setPlanDue] = useState(today);
  const [planMember, setPlanMember] = useState('');

  const [logType, setLogType] = useState<ServiceLogType>('maintenance');
  const [logDate, setLogDate] = useState(today);
  const [logProvider, setLogProvider] = useState('');
  const [logCost, setLogCost] = useState('');
  const [logDesc, setLogDesc] = useState('');
  const [logPlanId, setLogPlanId] = useState('');

  if (assetQuery.isLoading) {
    return <Card className="p-8 text-sm text-slate-500">Loading asset details…</Card>;
  }

  if (!item || !asset) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">Asset not found.</p>
        <Link to="/assets" className="mt-3 inline-block">
          <Button variant="secondary" size="sm">
            Back to Assets
          </Button>
        </Link>
      </Card>
    );
  }

  const allLocations = locationsQuery.data ?? [];
  const propertyName = asset.propertyId
    ? properties.find((p) => p.clientId === asset.propertyId)?.name
    : null;
  const locationName = asset.locationId
    ? allLocations.find((l) => l.clientId === asset.locationId)?.name
    : null;

  const openEditModal = () => {
    setEditForm({
      name: asset.name,
      brand: asset.brand ?? '',
      model: asset.model ?? '',
      serialNumber: asset.serialNumber ?? '',
      category: asset.category,
      lifecycleState: asset.lifecycleState,
      custodianLabel: asset.custodianLabel ?? '',
      visibility: asset.visibility,
      priceMajor:
        asset.purchasePriceMinor !== undefined ? String(asset.purchasePriceMinor / 100) : '',
      notes: asset.notes ?? '',
      noWarrantyExpected: asset.noWarrantyExpected,
      noDocumentExpected: asset.noDocumentExpected,
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.updateAsset(activeWorkspaceId, asset.clientId, {
      name: editForm.name.trim(),
      brand: editForm.brand.trim() || undefined,
      model: editForm.model.trim() || undefined,
      serialNumber: editForm.serialNumber.trim() || undefined,
      category: editForm.category,
      lifecycleState: editForm.lifecycleState,
      custodianLabel: editForm.custodianLabel.trim() || undefined,
      visibility: editForm.visibility,
      purchasePriceMinor: toMinorUnits(editForm.priceMajor, currency),
      notes: editForm.notes.trim() || undefined,
      noWarrantyExpected: editForm.noWarrantyExpected,
      noDocumentExpected: editForm.noDocumentExpected,
    });
    await refreshWorkspaceData();
    setEditOpen(false);
    pushToast('success', 'Asset updated.');
  };

  const handleMoveSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.updateAsset(activeWorkspaceId, asset.clientId, {
      propertyId: movePropertyId || null,
      locationId: moveLocationId || null,
    });
    await refreshWorkspaceData();
    setMoveOpen(false);
    pushToast('success', 'Asset location updated.');
  };

  const handleDeleteAsset = async () => {
    if (
      !window.confirm(
        `Delete "${asset.name}"? Shared invoices linked to other assets will be preserved.`
      )
    ) {
      return;
    }
    await dataStore.deleteAsset(activeWorkspaceId, asset.clientId);
    await refreshWorkspaceData();
    pushToast('success', 'Asset deleted (shared records preserved).');
    navigate('/assets');
  };

  const handleAttachDocument = async (
    e: React.ChangeEvent<HTMLInputElement>,
    docType: DocumentType
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const mime = inferMimeType(file);
    if (!mime) {
      pushToast('error', 'Unsupported file type.');
      return;
    }
    const hash = await sha256Blob(file);
    let previewBlob: Blob | undefined;
    let thumbnailBlob: Blob | undefined;
    if (isHeicFile(file, file.name)) {
      try {
        previewBlob = await decodeHeicToJpeg(file);
        thumbnailBlob = await resizeImageBlob(previewBlob, 480, 0.78);
      } catch {
        // Keep original HEIC bytes
      }
    } else if (mime.startsWith('image/')) {
      thumbnailBlob = await resizeImageBlob(file, 480, 0.78).catch(() => undefined);
    }

    const doc = await dataStore.createDocument({
      workspaceId: activeWorkspaceId,
      documentType: docType,
      originalFilename: file.name,
      mimeType: mime,
      sha256: hash,
      originalBlob: file,
      previewBlob,
      thumbnailBlob,
      assetIds: [asset.clientId],
      purchaseIds: asset.purchaseId ? [asset.purchaseId] : [],
    });

    if (!asset.primaryDocumentId && docType === 'invoice') {
      await dataStore.updateAsset(activeWorkspaceId, asset.clientId, {
        primaryDocumentId: doc.clientId,
      });
    }
    await refreshWorkspaceData();
    pushToast('success', 'Document attached with SHA-256 hash recorded.');
  };

  const handleVerifyIntegrity = async (docId: string) => {
    const updated = await dataStore.verifyDocumentIntegrity(activeWorkspaceId, docId);
    await refreshWorkspaceData();
    pushToast(
      updated.integrity.status === 'verified' ? 'success' : 'error',
      updated.integrity.status === 'verified'
        ? 'File unchanged since ingestion (SHA-256 matched).'
        : `Integrity status: ${updated.integrity.status}`
    );
  };

  const handleAddCoverage = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createCoverage({
      workspaceId: activeWorkspaceId,
      assetId: asset.clientId,
      kind: covKind,
      provider: covProvider.trim() || undefined,
      policyNumber: covPolicy.trim() || undefined,
      startDate: covStart || undefined,
      endDate: covEnd || undefined,
      source: 'user',
      documentId: asset.primaryDocumentId,
      status: 'active',
    });
    await refreshWorkspaceData();
    setCoverageOpen(false);
    setCovProvider('');
    setCovPolicy('');
    setCovEnd('');
    pushToast('success', 'Coverage added.');
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createMaintenancePlan({
      workspaceId: activeWorkspaceId,
      assetId: asset.clientId,
      propertyId: asset.propertyId,
      title: planTitle.trim(),
      kind: planKind,
      intervalMonths: planKind === 'recurring' ? Number(planInterval) || 6 : undefined,
      nextDueDate: planDue,
      assignedMemberLabel: planMember.trim() || undefined,
      currency,
      active: true,
    });
    await refreshWorkspaceData();
    setPlanOpen(false);
    setPlanTitle('');
    pushToast('success', 'Maintenance plan scheduled.');
  };

  const handleAddServiceLog = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createServiceLog({
      workspaceId: activeWorkspaceId,
      assetId: asset.clientId,
      propertyId: asset.propertyId,
      maintenancePlanId: logPlanId || null,
      type: logType,
      serviceDate: logDate,
      provider: logProvider.trim() || undefined,
      description: logDesc.trim(),
      costMinor: toMinorUnits(logCost, currency),
      currency,
      coveredByCoverageId: null,
      outcome: 'resolved',
      documentIds: [],
    });
    await refreshWorkspaceData();
    setLogOpen(false);
    setLogDesc('');
    setLogCost('');
    setLogPlanId('');
    pushToast('success', 'Service log recorded.');
  };

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: 'overview', label: 'Overview' },
    { key: 'purchase', label: 'Purchase' },
    { key: 'documents', label: `Documents (${(docsQuery.data ?? []).length})` },
    { key: 'coverage', label: `Coverage (${item.coverages.length})` },
    { key: 'maintenance', label: `Care & Service (${item.maintenancePlans.length})` },
    { key: 'timeline', label: 'Timeline' },
  ];

  const moveLocations = allLocations.filter((l) => l.propertyId === movePropertyId);

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/assets"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Assets
        </Link>
      </div>

      <PageHeader
        title={asset.name}
        subtitle={[
          asset.brand,
          asset.model,
          ASSET_CATEGORY_LABELS[asset.category],
          LIFECYCLE_LABELS[asset.lifecycleState],
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setMovePropertyId(asset.propertyId ?? '');
                setMoveLocationId(asset.locationId ?? '');
                setMoveOpen(true);
              }}
            >
              <MapPin className="h-4 w-4" />
              Move
            </Button>
            <Button variant="secondary" size="sm" onClick={openEditModal}>
              <Edit3 className="h-4 w-4" />
              Edit
            </Button>
            <Button variant="danger" size="sm" onClick={handleDeleteAsset}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </>
        }
      />

      {/* Status Banner */}
      <div className="flex flex-wrap items-center gap-2">
        <HealthBadge attention={item.health.attention} reason={item.health.primaryReason} />
        <WarrantyBadge status={item.health.warranty} summary={item.health.warrantySummary} />
        <IntegrityBadge status={item.health.integrity} />
        {asset.verified && (
          <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
            <CheckCircle2 className="h-3.5 w-3.5" />
            User Verified
          </span>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? 'border-brand-700 text-brand-700 dark:border-blue-400 dark:text-blue-400'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: OVERVIEW */}
      {tab === 'overview' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="space-y-4 p-5 lg:col-span-7">
            <h2 className="text-sm font-semibold">Ownership Record</h2>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-slate-500">Purchase Date</dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {formatCalendarDate(asset.acquisitionDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Purchase Price</dt>
                <dd className="mt-0.5 font-medium tabular-nums">
                  {formatMoney(asset.purchasePriceMinor, asset.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Property & Location</dt>
                <dd className="mt-0.5 font-medium">
                  {[propertyName, locationName].filter(Boolean).join(' → ') ||
                    'Portable / Unassigned'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Custodian</dt>
                <dd className="mt-0.5 font-medium">{asset.custodianLabel || 'Household'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Serial Number</dt>
                <dd className="mt-0.5 font-mono text-xs">{asset.serialNumber || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Visibility</dt>
                <dd className="mt-0.5 capitalize">{asset.visibility}</dd>
              </div>
            </dl>
            {asset.notes && (
              <div className="border-t border-slate-100 pt-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300">
                <div className="text-xs text-slate-500">Notes</div>
                <p className="mt-1">{asset.notes}</p>
              </div>
            )}
          </Card>

          <Card className="space-y-3 p-5 lg:col-span-5">
            <h2 className="text-sm font-semibold">Primary Document Preview</h2>
            {item.primaryDocument ? (
              <DocumentPreview doc={item.primaryDocument} className="h-64" />
            ) : (
              <div className="flex h-48 flex-col items-center justify-center rounded-control border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800">
                <Package className="mb-2 h-6 w-6" />
                No primary invoice attached. Attach one in the Documents tab.
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB: PURCHASE */}
      {tab === 'purchase' && (
        <Card className="space-y-4 p-5">
          {purchaseQuery.data ? (
            <>
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <Receipt className="h-4 w-4" />
                  Purchase Transaction
                </h2>
                <Link
                  to={`/purchases/${purchaseQuery.data.clientId}`}
                  className="text-xs font-medium text-brand-700 dark:text-blue-400"
                >
                  Open full receipt →
                </Link>
              </div>
              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-slate-500">Seller</dt>
                  <dd className="font-medium">{purchaseQuery.data.sellerName || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Invoice #</dt>
                  <dd className="font-mono text-xs">{purchaseQuery.data.invoiceNumber || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Tax / GSTIN</dt>
                  <dd className="font-mono text-xs">{purchaseQuery.data.sellerTaxId || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Invoice Total</dt>
                  <dd className="font-semibold tabular-nums">
                    {formatMoney(purchaseQuery.data.totalAmountMinor, purchaseQuery.data.currency)}
                  </dd>
                </div>
              </dl>
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">Line Items</h3>
                <ul className="divide-y divide-slate-100 rounded-control border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
                  {purchaseQuery.data.lineItems.map((li) => (
                    <li key={li.lineItemId} className="flex items-center justify-between px-3 py-2">
                      <span>{li.description}</span>
                      <span className="tabular-nums font-medium">
                        {formatMoney(li.totalMinor, purchaseQuery.data!.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">No purchase header linked to this asset.</p>
          )}
        </Card>
      )}

      {/* TAB: DOCUMENTS */}
      {tab === 'documents' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Linked Documents</h2>
            <div className="flex flex-wrap gap-2">
              <label className="cursor-pointer">
                <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-slate-300 bg-white px-3 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                  <FilePlus className="h-3.5 w-3.5" />
                  Attach Invoice / Warranty / Manual
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.heic,.heif"
                  onChange={(e) => handleAttachDocument(e, 'invoice')}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          {(docsQuery.data ?? []).length === 0 ? (
            <Card className="p-6 text-center text-sm text-slate-500">
              No documents attached yet.
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {(docsQuery.data ?? []).map((doc) => (
                <Card key={doc.clientId} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{doc.originalFilename}</div>
                      <div className="text-xs text-slate-500">
                        {doc.documentType} · {Math.round(doc.sizeBytes / 1024)} KB
                      </div>
                    </div>
                    <IntegrityBadge status={doc.integrity.status} />
                  </div>
                  <DocumentPreview doc={doc} className="h-56" />
                  <div className="rounded-control bg-slate-50 p-2 font-mono text-[11px] text-slate-600 dark:bg-[#0B0F17] dark:text-slate-400">
                    SHA-256: {doc.sha256}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleVerifyIntegrity(doc.clientId)}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verify Integrity
                    </Button>
                    <Link to={`/documents/${doc.clientId}`}>
                      <Button size="sm" variant="ghost">
                        Inspect & Audit
                      </Button>
                    </Link>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: COVERAGE */}
      {tab === 'coverage' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Warranties, Return Windows & Insurance</h2>
            <Button size="sm" onClick={() => setCoverageOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Coverage
            </Button>
          </div>
          {item.coverages.length === 0 ? (
            <Card className="p-6 text-center text-sm text-slate-500">
              No coverage records added yet.
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {item.coverages.map((cov) => (
                <Card key={cov.clientId} className="flex items-start justify-between gap-3 p-4">
                  <div className="space-y-1 text-sm">
                    <div className="font-semibold">{COVERAGE_KIND_LABELS[cov.kind]}</div>
                    <div className="text-xs text-slate-500">
                      {cov.provider || 'Provider unspecified'} · Source: {cov.source}
                    </div>
                    <div className="text-xs tabular-nums">
                      {cov.startDate ? formatCalendarDate(cov.startDate) : '—'} →{' '}
                      {cov.endDate ? formatCalendarDate(cov.endDate) : 'No end date'}
                    </div>
                    {cov.policyNumber && (
                      <div className="font-mono text-xs text-slate-500">#{cov.policyNumber}</div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await dataStore.deleteCoverage(activeWorkspaceId, cov.clientId);
                      await refreshWorkspaceData();
                      pushToast('info', 'Coverage removed.');
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-red-600" />
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: MAINTENANCE & SERVICE */}
      {tab === 'maintenance' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Maintenance Plans & Service History</h2>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPlanOpen(true)}>
                <CalendarClock className="h-4 w-4" />
                Add Plan
              </Button>
              <Button size="sm" onClick={() => setLogOpen(true)}>
                <Wrench className="h-4 w-4" />
                Log Service / Repair
              </Button>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h3 className="text-xs font-semibold uppercase text-slate-500">
                Scheduled Plans ({item.maintenancePlans.length})
              </h3>
              {item.maintenancePlans.length === 0 ? (
                <p className="text-xs text-slate-500">No recurring or one-time plans yet.</p>
              ) : (
                <ul className="space-y-2">
                  {item.maintenancePlans.map((p) => (
                    <li
                      key={p.clientId}
                      className="flex items-center justify-between gap-2 rounded-control border border-slate-200 p-2.5 text-sm dark:border-slate-800"
                    >
                      <div>
                        <div className="font-medium">{p.title}</div>
                        <div className="text-xs text-slate-500">
                          Due {formatCalendarDate(p.nextDueDate)}
                          {p.kind === 'recurring' && p.intervalMonths
                            ? ` · Every ${p.intervalMonths}m`
                            : ' · One-time'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setLogPlanId(p.clientId);
                          setLogDesc(`Completed: ${p.title}`);
                          setLogOpen(true);
                        }}
                      >
                        Complete
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="space-y-3 p-4">
              <h3 className="text-xs font-semibold uppercase text-slate-500">
                Service & Repair Logs ({(logsQuery.data ?? []).length})
              </h3>
              {(logsQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No service logs recorded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {(logsQuery.data ?? []).map((log) => (
                    <li
                      key={log.clientId}
                      className="rounded-control border border-slate-200 p-2.5 text-sm dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium">{SERVICE_LOG_TYPE_LABELS[log.type]}</span>
                        <span className="font-semibold tabular-nums">
                          {formatMoney(log.costMinor, log.currency)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {log.description}
                      </p>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {formatCalendarDate(log.serviceDate)}
                        {log.provider ? ` · ${log.provider}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* TAB: TIMELINE */}
      {tab === 'timeline' && (
        <Card className="p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
            <History className="h-4 w-4" />
            Lifecycle Timeline
          </h2>
          {(timelineQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No timeline events recorded yet.</p>
          ) : (
            <ol className="space-y-3 border-l-2 border-slate-200 pl-4 dark:border-slate-800">
              {(timelineQuery.data ?? []).map((ev) => (
                <li key={ev.clientId} className="relative">
                  <div className="text-sm font-medium">{ev.title}</div>
                  <div className="text-xs text-slate-500">
                    {new Date(ev.occurredAt).toLocaleString()} · {ev.type}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      )}

      {/* MODALS */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit Asset">
        <form onSubmit={handleSaveEdit} className="space-y-3">
          <Field label="Name *">
            <input
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Brand">
              <input
                value={editForm.brand}
                onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Model">
              <input
                value={editForm.model}
                onChange={(e) => setEditForm({ ...editForm, model: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Serial Number">
              <input
                value={editForm.serialNumber}
                onChange={(e) => setEditForm({ ...editForm, serialNumber: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label={`Price (${currency})`}>
              <input
                type="number"
                step="0.01"
                value={editForm.priceMajor}
                onChange={(e) => setEditForm({ ...editForm, priceMajor: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Category">
              <select
                value={editForm.category}
                onChange={(e) =>
                  setEditForm({ ...editForm, category: e.target.value as AssetCategory })
                }
                className={inputCls}
              >
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {ASSET_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Lifecycle State">
              <select
                value={editForm.lifecycleState}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    lifecycleState: e.target.value as AssetLifecycleState,
                  })
                }
                className={inputCls}
              >
                {ASSET_LIFECYCLE_STATES.map((st) => (
                  <option key={st} value={st}>
                    {LIFECYCLE_LABELS[st]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Custodian">
              <input
                value={editForm.custodianLabel}
                onChange={(e) => setEditForm({ ...editForm, custodianLabel: e.target.value })}
                className={inputCls}
              />
            </Field>
            <Field label="Visibility">
              <select
                value={editForm.visibility}
                onChange={(e) =>
                  setEditForm({ ...editForm, visibility: e.target.value as 'workspace' | 'private' })
                }
                className={inputCls}
              >
                <option value="workspace">Shared with Household</option>
                <option value="private">Private</option>
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <input
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
              className={inputCls}
            />
          </Field>
          <div className="flex flex-col gap-1.5 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editForm.noWarrantyExpected}
                onChange={(e) => setEditForm({ ...editForm, noWarrantyExpected: e.target.checked })}
              />
              No warranty applies
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={editForm.noDocumentExpected}
                onChange={(e) => setEditForm({ ...editForm, noDocumentExpected: e.target.checked })}
              />
              No document proof required
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      <Modal open={moveOpen} onClose={() => setMoveOpen(false)} title="Move Asset Location">
        <form onSubmit={handleMoveSave} className="space-y-3">
          <Field label="Property">
            <select
              value={movePropertyId}
              onChange={(e) => {
                setMovePropertyId(e.target.value);
                setMoveLocationId('');
              }}
              className={inputCls}
            >
              <option value="">Portable / Unassigned</option>
              {properties.map((p) => (
                <option key={p.clientId} value={p.clientId}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Room / Location">
            <select
              value={moveLocationId}
              disabled={!movePropertyId}
              onChange={(e) => setMoveLocationId(e.target.value)}
              className={inputCls}
            >
              <option value="">Unassigned in property</option>
              {moveLocations.map((l) => (
                <option key={l.clientId} value={l.clientId}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setMoveOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Location</Button>
          </div>
        </form>
      </Modal>

      <Modal open={coverageOpen} onClose={() => setCoverageOpen(false)} title="Add Coverage / Warranty">
        <form onSubmit={handleAddCoverage} className="space-y-3">
          <Field label="Coverage Type">
            <select
              value={covKind}
              onChange={(e) => setCovKind(e.target.value as CoverageKind)}
              className={inputCls}
            >
              {COVERAGE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {COVERAGE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Provider / Insurer">
            <input
              value={covProvider}
              onChange={(e) => setCovProvider(e.target.value)}
              placeholder="e.g., AppleCare+, Manufacturer"
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start Date">
              <input
                type="date"
                value={covStart}
                onChange={(e) => setCovStart(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="End Date">
              <input
                type="date"
                required
                value={covEnd}
                onChange={(e) => setCovEnd(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Policy / Certificate #">
            <input
              value={covPolicy}
              onChange={(e) => setCovPolicy(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCoverageOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Coverage</Button>
          </div>
        </form>
      </Modal>

      <Modal open={planOpen} onClose={() => setPlanOpen(false)} title="Schedule Maintenance Plan">
        <form onSubmit={handleAddPlan} className="space-y-3">
          <Field label="Task Title *">
            <input
              required
              value={planTitle}
              onChange={(e) => setPlanTitle(e.target.value)}
              placeholder="e.g., Filter replacement, Annual service"
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Schedule Type">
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
                  value={planInterval}
                  onChange={(e) => setPlanInterval(e.target.value)}
                  className={inputCls}
                />
              </Field>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Next Due Date *">
              <input
                type="date"
                required
                value={planDue}
                onChange={(e) => setPlanDue(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label="Assigned Member">
              <input
                value={planMember}
                onChange={(e) => setPlanMember(e.target.value)}
                placeholder="Optional"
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

      <Modal open={logOpen} onClose={() => setLogOpen(false)} title="Log Service or Repair">
        <form onSubmit={handleAddServiceLog} className="space-y-3">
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
              placeholder="What work was completed?"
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
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLogOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Service Log</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
