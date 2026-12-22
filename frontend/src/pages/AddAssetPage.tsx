import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  FileUp,
  PenLine,
  ShieldCheck,
} from 'lucide-react';
import {
  addDays,
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  computeWarrantyEndDate,
  getTodayInTimezone,
  isValidCalendarDate,
  SUPPORTED_CURRENCIES,
  toMinorUnits,
  type AssetCategory,
  type InvoiceDraft,
} from '@lifto/shared';
import { apiClient } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import {
  processAndExtractInvoice,
  type ExtractionPreparationResult,
} from '../ocr/InvoiceExtractionService';
import { Button, Card, Field, inputCls, PageHeader } from '../components/ui/Primitives';
import { getBrowserStorageStatus } from '../lib/storageQuota';

type FlowStep = 'capture' | 'extracting' | 'verify';

interface EditableLineItem {
  selected: boolean;
  name: string;
  brand: string;
  model: string;
  serialNumber: string;
  category: AssetCategory;
  priceMajor: string;
  warrantyMonths: string;
}

export function AddAssetPage() {
  const { mode, backendHealth } = useAuth();
  const { activeWorkspace, activeWorkspaceId, properties, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fromPlannedId = searchParams.get('fromPlanned');

  const [step, setStep] = useState<FlowStep>('capture');
  const [progressStage, setProgressStage] = useState('Preparing');
  const [progressPct, setProgressPct] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const [prep, setPrep] = useState<ExtractionPreparationResult | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [quotaWarning, setQuotaWarning] = useState<string | null>(null);

  // Core shared transaction/verification fields
  const defaultCurrency = activeWorkspace?.currency ?? 'INR';
  const today = getTodayInTimezone(activeWorkspace?.timezone ?? 'Asia/Kolkata');

  const [acquisitionDate, setAcquisitionDate] = useState(today);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [sellerName, setSellerName] = useState('');
  const [sellerTaxId, setSellerTaxId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [taxMajor, setTaxMajor] = useState('');
  const [propertyId, setPropertyId] = useState<string>('');
  const [locationId, setLocationId] = useState<string>('');
  const [locations, setLocations] = useState<Array<{ clientId: string; name: string }>>([]);
  const [custodianLabel, setCustodianLabel] = useState('');
  const [visibility, setVisibility] = useState<'workspace' | 'private'>('workspace');
  const [returnWindowDays, setReturnWindowDays] = useState('');
  const [noWarrantyExpected, setNoWarrantyExpected] = useState(false);
  const [noDocumentExpected, setNoDocumentExpected] = useState(false);
  const [notes, setNotes] = useState('');

  // Line items (1 item by default; multiple when detected or added)
  const [items, setItems] = useState<EditableLineItem[]>([
    {
      selected: true,
      name: '',
      brand: '',
      model: '',
      serialNumber: '',
      category: 'electronics',
      priceMajor: '',
      warrantyMonths: '',
    },
  ]);

  const [showOptionalIds, setShowOptionalIds] = useState(false);
  const [showOptionalWarranty, setShowOptionalWarranty] = useState(true);
  const [showOptionalTax, setShowOptionalTax] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    getBrowserStorageStatus().then((st) => {
      if (st.nearQuota) {
        setQuotaWarning(
          `Browser storage is ${st.usagePercent}% full. Export a ZIP backup in Settings.`
        );
      }
    });
  }, []);

  useEffect(() => {
    if (!activeWorkspaceId || !propertyId) {
      setLocations([]);
      setLocationId('');
      return;
    }
    dataStore.listLocations(activeWorkspaceId, propertyId).then((locs) => {
      setLocations(locs);
    });
  }, [activeWorkspaceId, propertyId]);

  // Pre-fill when converting from a PlannedPurchase
  useEffect(() => {
    if (!fromPlannedId || !activeWorkspaceId) return;
    dataStore.listPlannedPurchases(activeWorkspaceId).then((list) => {
      const planned = list.find((p) => p.clientId === fromPlannedId);
      if (!planned) return;
      setPropertyId(planned.targetPropertyId ?? '');
      setLocationId(planned.targetLocationId ?? '');
      setCurrency(planned.currency);
      setVisibility(planned.visibility);
      setNotes(planned.notes ?? '');
      setItems([
        {
          selected: true,
          name: planned.name,
          brand: '',
          model: '',
          serialNumber: '',
          category: planned.category,
          priceMajor:
            planned.expectedPriceMinor !== undefined
              ? String(planned.expectedPriceMinor / 100)
              : '',
          warrantyMonths: '',
        },
      ]);
      setStep('verify');
    });
  }, [fromPlannedId, activeWorkspaceId]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl]);

  const applyDraftToForm = (draft: InvoiceDraft) => {
    const f = draft.fields;
    if (f.purchaseDate.value && isValidCalendarDate(f.purchaseDate.value)) {
      setAcquisitionDate(f.purchaseDate.value);
    }
    if (f.purchasePriceMinor.currency) setCurrency(f.purchasePriceMinor.currency);
    setSellerName(f.sellerName.value ?? '');
    setSellerTaxId(f.sellerTaxId.value ?? '');
    setInvoiceNumber(f.invoiceNumber.value ?? '');
    setTaxMajor(f.taxAmountMinor.value !== null ? String(f.taxAmountMinor.value / 100) : '');
    setReturnWindowDays(
      f.returnWindowDays.value !== null ? String(f.returnWindowDays.value) : ''
    );
    if (draft.status !== 'failed') {
      setShowOptionalTax(true);
    }

    const cat = (ASSET_CATEGORIES as readonly string[]).includes(f.category.value ?? '')
      ? (f.category.value as AssetCategory)
      : 'electronics';

    if (draft.lineItems.length > 1) {
      setItems(
        draft.lineItems.map((li) => ({
          selected: true,
          name: li.description,
          brand: f.brand.value ?? '',
          model: '',
          serialNumber: '',
          category: cat,
          priceMajor: li.amountMinor !== null ? String(li.amountMinor / 100) : '',
          warrantyMonths: f.warrantyMonths.value !== null ? String(f.warrantyMonths.value) : '',
        }))
      );
    } else {
      setItems([
        {
          selected: true,
          name: f.name.value ?? '',
          brand: f.brand.value ?? '',
          model: f.model.value ?? '',
          serialNumber: f.serialNumber.value ?? '',
          category: cat,
          priceMajor:
            f.purchasePriceMinor.value !== null ? String(f.purchasePriceMinor.value / 100) : '',
          warrantyMonths: f.warrantyMonths.value !== null ? String(f.warrantyMonths.value) : '',
        },
      ]);
      setShowOptionalIds(true);
    }
  };

  const getFieldHint = (
    field: { value: unknown; confidence: number } | undefined,
    currentVal: string
  ): string | undefined => {
    if (!prep) return undefined;
    if (field && field.value !== null && field.value !== '' && field.confidence < 0.7) {
      return 'Uncertain OCR reading — verify against document';
    }
    if (!currentVal.trim() && (!field || field.value === null || field.value === '')) {
      return 'Not detected — enter manually if shown on invoice';
    }
    return undefined;
  };

  const fieldCls = (
    field: { value: unknown; confidence: number } | undefined,
    currentVal: string,
    extra = ''
  ) => {
    const needsCheck =
      Boolean(prep) &&
      ((field && field.value !== null && field.confidence < 0.7) ||
        (!currentVal.trim() && (!field || field.value === null || field.value === '')));
    return `${inputCls} ${extra} ${
      needsCheck ? 'border-amber-400 dark:border-amber-700' : ''
    }`;
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setStep('extracting');
    setProgressStage('Computing SHA-256 of original bytes');
    setProgressPct(10);

    try {
      let result: ExtractionPreparationResult;
      if (mode === 'cloud' && activeWorkspaceId && backendHealth.azureOcrConfigured) {
        setProgressStage('Computing SHA-256 & extracting invoice via Cloud OCR');
        setProgressPct(35);
        const prepared = await processAndExtractInvoice(file, {
          defaultCurrency,
          skipOcr: true,
          signal: controller.signal,
        });
        try {
          const fd = new FormData();
          fd.append('file', file, file.name);
          const ocrRes = await apiClient.post<{ data: InvoiceDraft }>(
            `/workspaces/${activeWorkspaceId}/invoices/extract`,
            fd,
            { headers: { 'Content-Type': 'multipart/form-data' } }
          );
          result = { ...prepared, draft: ocrRes.data.data };
        } catch {
          result = await processAndExtractInvoice(file, {
            defaultCurrency,
            signal: controller.signal,
            onStage: (stage, pct) => {
              setProgressStage(stage);
              if (pct !== undefined) setProgressPct(pct);
            },
          });
        }
      } else {
        // Prefer browser-side PDF.js / Tesseract.js extraction before uploading original file (prevents Render Free RAM spikes)
        result = await processAndExtractInvoice(file, {
          defaultCurrency,
          signal: controller.signal,
          onStage: (stage, pct) => {
            setProgressStage(stage);
            if (pct !== undefined) setProgressPct(pct);
          },
        });
      }
      setPrep(result);
      const displayBlob = result.previewBlob ?? result.originalBlob;
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl(URL.createObjectURL(displayBlob));
      applyDraftToForm(result.draft);
      setStep('verify');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to process file');
      setStep('capture');
    }
  };

  const handleCancelOcr = () => {
    abortRef.current?.abort();
  };

  const handleConfirmSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!activeWorkspaceId) return;

    if (!isValidCalendarDate(acquisitionDate)) {
      setFormError('Please enter a valid calendar purchase date (YYYY-MM-DD).');
      return;
    }

    const selectedItems = items.filter((it) => it.selected && it.name.trim().length > 0);
    if (selectedItems.length === 0) {
      setFormError('Please provide at least one asset name to save.');
      return;
    }

    setSaving(true);
    try {
      // 1. Save immutable original Document (if an invoice was uploaded)
      let savedDocId: string | null = null;
      if (prep) {
        const doc = await dataStore.createDocument({
          workspaceId: activeWorkspaceId,
          documentType: 'invoice',
          originalFilename: prep.originalFilename,
          mimeType: prep.mimeType,
          sha256: prep.sha256,
          originalBlob: prep.originalBlob,
          previewBlob: prep.previewBlob,
          thumbnailBlob: prep.thumbnailBlob,
          propertyIds: propertyId ? [propertyId] : [],
          extraction: {
            ocrStatus:
              prep.draft.status === 'failed'
                ? 'failed'
                : prep.draft.status === 'no-embedded-text'
                  ? 'skipped'
                  : 'succeeded',
            ocrProvider: prep.draft.ocrProvider,
            ocrConfidence: prep.draft.fields.name.confidence || undefined,
            extractedAt: new Date().toISOString(),
            rawText: prep.draft.rawText || null,
          },
        });
        savedDocId = doc.clientId;
      }

      // 2. Save optional custom asset photo
      let photoDocId: string | null = null;
      if (photoFile) {
        const mime = photoFile.type.startsWith('image/') ? photoFile.type : 'image/jpeg';
        if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') {
          const photoDoc = await dataStore.createDocument({
            workspaceId: activeWorkspaceId,
            documentType: 'condition-photo',
            originalFilename: photoFile.name,
            mimeType: mime,
            originalBlob: photoFile,
          });
          photoDocId = photoDoc.clientId;
        }
      }

      // 3. Create Purchase transaction header when purchase/seller/invoice/doc info exists
      const totalMinorFromLines = selectedItems.reduce(
        (sum, it) => sum + (toMinorUnits(it.priceMajor, currency) ?? 0),
        0
      );
      const taxMinor = toMinorUnits(taxMajor, currency);

      const purchase = await dataStore.createPurchase({
        workspaceId: activeWorkspaceId,
        sellerName: sellerName.trim() || undefined,
        sellerTaxId: sellerTaxId.trim() || undefined,
        invoiceNumber: invoiceNumber.trim() || undefined,
        purchaseDate: acquisitionDate,
        taxAmountMinor: taxMinor,
        totalAmountMinor: totalMinorFromLines > 0 ? totalMinorFromLines : undefined,
        currency,
        documentIds: savedDocId ? [savedDocId] : [],
        lineItems: selectedItems.map((it, idx) => {
          const amt = toMinorUnits(it.priceMajor, currency);
          return {
            lineItemId: `line-${idx + 1}`,
            description: it.name.trim(),
            quantity: 1,
            unitPriceMinor: amt,
            totalMinor: amt,
            linkedAssetIds: [],
          };
        }),
      });

      const createdAssetIds: string[] = [];
      const rwDays = returnWindowDays.trim() ? Number(returnWindowDays) : null;

      for (let i = 0; i < selectedItems.length; i++) {
        const item = selectedItems[i];
        const priceMinor = toMinorUnits(item.priceMajor, currency);

        const asset = await dataStore.createAsset({
          workspaceId: activeWorkspaceId,
          visibility,
          custodianLabel: custodianLabel.trim() || undefined,
          propertyId: propertyId || null,
          locationId: locationId || null,
          purchaseId: purchase.clientId,
          purchaseLineItemId: `line-${i + 1}`,
          name: item.name.trim(),
          brand: item.brand.trim() || undefined,
          model: item.model.trim() || undefined,
          serialNumber: item.serialNumber.trim() || undefined,
          category: item.category,
          lifecycleState: 'owned',
          acquisitionDate,
          purchasePriceMinor: priceMinor,
          currency,
          noWarrantyExpected,
          noDocumentExpected: noDocumentExpected && !savedDocId,
          primaryDocumentId: savedDocId,
          photoDocumentId: photoDocId,
          ocrStatus: prep
            ? prep.draft.status === 'failed'
              ? 'failed'
              : prep.draft.status === 'no-embedded-text'
                ? 'skipped'
                : 'succeeded'
            : 'none',
          ocrConfidence: prep?.draft.fields.name.confidence || undefined,
          verified: true,
          verifiedAt: new Date().toISOString(),
          editedAfterOcr: [],
          tags: [],
          notes: notes.trim() || undefined,
        });
        createdAssetIds.push(asset.clientId);

        // Create Warranty Coverage if months supplied
        const wMonths = item.warrantyMonths.trim() ? Number(item.warrantyMonths) : 0;
        if (wMonths > 0) {
          await dataStore.createCoverage({
            workspaceId: activeWorkspaceId,
            assetId: asset.clientId,
            kind: 'manufacturer-warranty',
            provider: item.brand.trim() || sellerName.trim() || 'Manufacturer',
            startDate: acquisitionDate,
            endDate: computeWarrantyEndDate(acquisitionDate, wMonths),
            durationMonths: wMonths,
            source: prep?.draft.fields.warrantyMonths.value ? 'invoice' : 'user',
            documentId: savedDocId,
            status: 'active',
          });
        }

        // Create Return Window Coverage if days supplied
        if (rwDays !== null && rwDays > 0) {
          await dataStore.createCoverage({
            workspaceId: activeWorkspaceId,
            assetId: asset.clientId,
            kind: 'return-window',
            provider: sellerName.trim() || 'Seller Return Policy',
            startDate: acquisitionDate,
            endDate: addDays(acquisitionDate, rwDays),
            source: prep?.draft.fields.returnWindowDays.value ? 'invoice' : 'user',
            documentId: savedDocId,
            status: 'active',
          });
        }
      }

      // Link Purchase lineItems + Document(s) back to created Assets
      const updatedLineItems = purchase.lineItems.map((li, idx) => ({
        ...li,
        linkedAssetIds: createdAssetIds[idx] ? [createdAssetIds[idx]] : [],
      }));
      await dataStore.updatePurchase(activeWorkspaceId, purchase.clientId, {
        lineItems: updatedLineItems,
      });

      if (savedDocId) {
        await dataStore.updateDocumentLinks(activeWorkspaceId, savedDocId, {
          assetIds: createdAssetIds,
          purchaseIds: [purchase.clientId],
        });
      }
      if (photoDocId) {
        await dataStore.updateDocumentLinks(activeWorkspaceId, photoDocId, {
          assetIds: createdAssetIds,
        });
      }

      if (fromPlannedId) {
        await dataStore.updatePlannedPurchase(activeWorkspaceId, fromPlannedId, {
          status: 'purchased',
          convertedAssetId: createdAssetIds[0] ?? null,
        });
      }

      await refreshWorkspaceData();
      pushToast(
        'success',
        createdAssetIds.length > 1
          ? `Saved ${createdAssetIds.length} verified assets linked to one invoice.`
          : 'Asset verified and saved.'
      );
      navigate(createdAssetIds.length === 1 ? `/assets/${createdAssetIds[0]}` : '/assets');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save asset.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Add Asset"
        subtitle="Step-by-step capture, SHA-256 preservation, and mandatory verification."
      />

      {quotaWarning && (
        <div className="flex items-center gap-2 rounded-control border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{quotaWarning}</span>
        </div>
      )}

      {/* Stepper */}
      <div className="flex items-center gap-2 text-xs font-medium">
        <span
          className={`rounded-full px-3 py-1 ${
            step === 'capture'
              ? 'bg-brand-700 text-white'
              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
          }`}
        >
          1. Capture
        </span>
        <span className="text-slate-400">→</span>
        <span
          className={`rounded-full px-3 py-1 ${
            step === 'extracting'
              ? 'bg-brand-700 text-white'
              : step === 'verify'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          2. Extract & Hash
        </span>
        <span className="text-slate-400">→</span>
        <span
          className={`rounded-full px-3 py-1 ${
            step === 'verify'
              ? 'bg-brand-700 text-white'
              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
          }`}
        >
          3. Verify & Save
        </span>
      </div>

      {/* STEP 1: CAPTURE */}
      {step === 'capture' && (
        <div className="grid gap-4 sm:grid-cols-3">
          {/* Separate Camera input */}
          <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed border-slate-300 bg-white p-6 text-center transition-colors hover:border-brand-700 dark:border-slate-700 dark:bg-[#131924] dark:hover:border-blue-500">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-blue-950 dark:text-blue-300">
              <Camera className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-semibold">Take Photo</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Use mobile camera for paper bills & warranty cards
              </div>
            </div>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChosen}
              className="sr-only"
            />
          </label>

          {/* Separate Upload Photo / PDF input */}
          <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed border-slate-300 bg-white p-6 text-center transition-colors hover:border-brand-700 dark:border-slate-700 dark:bg-[#131924] dark:hover:border-blue-500">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-blue-950 dark:text-blue-300">
              <FileUp className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-semibold">Upload Photo or PDF</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                JPG, PNG, WebP, HEIC/HEIF, or digital PDF (max 10 MB)
              </div>
            </div>
            <input
              type="file"
              accept="image/*,application/pdf,.heic,.heif"
              onChange={handleFileChosen}
              className="sr-only"
            />
          </label>

          {/* Manual Entry */}
          <button
            type="button"
            onClick={() => {
              setPrep(null);
              setStep('verify');
            }}
            className="flex flex-col items-center justify-center gap-3 rounded-card border border-slate-200 bg-white p-6 text-center transition-colors hover:border-brand-700 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <PenLine className="h-6 w-6" />
            </div>
            <div>
              <div className="text-sm font-semibold">Enter Manually</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Log an asset directly with or without an invoice
              </div>
            </div>
          </button>
        </div>
      )}

      {/* STEP 2: EXTRACTING */}
      {step === 'extracting' && (
        <Card className="p-8 text-center">
          <div className="mx-auto max-w-md space-y-4">
            <div className="text-sm font-semibold">{progressStage}</div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full bg-brand-700 transition-all dark:bg-blue-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Processing runs privately on your device. Original bytes remain untouched.
            </p>
            <Button type="button" variant="secondary" onClick={handleCancelOcr}>
              Skip OCR & Enter Manually
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 3: MANDATORY VERIFICATION FORM */}
      {step === 'verify' && (
        <form onSubmit={handleConfirmSave} className="grid gap-6 lg:grid-cols-12">
          {/* Left Panel: Original Preview & Ingestion Integrity */}
          <div className="space-y-4 lg:col-span-5">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Original Document</h2>
                <button
                  type="button"
                  onClick={() => {
                    setStep('capture');
                    setPrep(null);
                  }}
                  className="text-xs font-medium text-brand-700 dark:text-blue-400"
                >
                  Change file
                </button>
              </div>

              {prep ? (
                <>
                  <div className="flex h-72 items-center justify-center overflow-hidden rounded-control border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17]">
                    {prep.mimeType === 'application/pdf' && previewObjectUrl ? (
                      <iframe
                        title={prep.originalFilename}
                        src={previewObjectUrl}
                        className="h-full w-full"
                      />
                    ) : previewObjectUrl ? (
                      <img
                        src={previewObjectUrl}
                        alt={prep.originalFilename}
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      <div className="p-4 text-center text-xs text-slate-500">
                        <FileText className="mx-auto mb-2 h-8 w-8" />
                        Original file preserved
                      </div>
                    )}
                  </div>
                  <div className="rounded-control bg-slate-50 p-2.5 text-xs dark:bg-[#0B0F17]">
                    <div className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      SHA-256 hashed on original bytes
                    </div>
                    <div className="mt-1 truncate font-mono text-[11px] text-slate-500">
                      {prep.sha256}
                    </div>
                  </div>
                  {prep.draft.warning && (
                    <div className="rounded-control border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                      {prep.draft.warning}
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-control border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  No invoice attached. You can attach one now or save without a document.
                </div>
              )}

              <Field label="Optional asset photo (card thumbnail)">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-control file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-medium dark:text-slate-300 dark:file:bg-slate-800"
                />
              </Field>
            </Card>
          </div>

          {/* Right Panel: Editable Verification Form */}
          <div className="space-y-4 lg:col-span-7">
            <Card className="space-y-5 p-5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <h2 className="text-base font-semibold">Verify & Confirm Details</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nothing is saved until you click Confirm and save.
                  </p>
                </div>
                {prep && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    Needs Review
                  </span>
                )}
              </div>

              {formError && (
                <div className="rounded-control border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/60 dark:text-red-200">
                  {formError}
                </div>
              )}

              {/* Items / Line Items */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Asset(s) from this purchase ({items.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        {
                          selected: true,
                          name: '',
                          brand: prev[0]?.brand ?? '',
                          model: '',
                          serialNumber: '',
                          category: prev[0]?.category ?? 'electronics',
                          priceMajor: '',
                          warrantyMonths: prev[0]?.warrantyMonths ?? '',
                        },
                      ])
                    }
                    className="text-xs font-medium text-brand-700 dark:text-blue-400"
                  >
                    + Add another line item
                  </button>
                </div>

                {items.map((item, idx) => (
                  <div
                    key={idx}
                    className="space-y-3 rounded-control border border-slate-200 p-3.5 dark:border-slate-800"
                  >
                    {items.length > 1 && (
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-2 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((row, r) =>
                                  r === idx ? { ...row, selected: e.target.checked } : row
                                )
                              )
                            }
                          />
                          Create Asset #{idx + 1}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((_, r) => r !== idx))
                          }
                          className="text-xs text-red-600"
                        >
                          Remove
                        </button>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field
                        label="Asset Name *"
                        hint={getFieldHint(idx === 0 ? prep?.draft.fields.name : undefined, item.name)}
                      >
                        <input
                          type="text"
                          required={item.selected}
                          value={item.name}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, r) =>
                                r === idx ? { ...row, name: e.target.value } : row
                              )
                            )
                          }
                          placeholder="e.g., Air Purifier AP-300"
                          className={fieldCls(idx === 0 ? prep?.draft.fields.name : undefined, item.name)}
                        />
                      </Field>

                      <Field label="Category *">
                        <select
                          value={item.category}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, r) =>
                                r === idx
                                  ? { ...row, category: e.target.value as AssetCategory }
                                  : row
                              )
                            )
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

                      <Field
                        label={`Price (${currency})`}
                        hint={getFieldHint(idx === 0 ? prep?.draft.fields.purchasePriceMinor : undefined, item.priceMajor)}
                      >
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={item.priceMajor}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, r) =>
                                r === idx ? { ...row, priceMajor: e.target.value } : row
                              )
                            )
                          }
                          placeholder="0.00"
                          className={fieldCls(
                            idx === 0 ? prep?.draft.fields.purchasePriceMinor : undefined,
                            item.priceMajor,
                            'tabular-nums'
                          )}
                        />
                      </Field>

                      <Field
                        label="Brand"
                        hint={getFieldHint(idx === 0 ? prep?.draft.fields.brand : undefined, item.brand)}
                      >
                        <input
                          type="text"
                          value={item.brand}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, r) =>
                                r === idx ? { ...row, brand: e.target.value } : row
                              )
                            )
                          }
                          placeholder="e.g., Sony, LG, Bosch"
                          className={fieldCls(idx === 0 ? prep?.draft.fields.brand : undefined, item.brand)}
                        />
                      </Field>
                    </div>

                    {showOptionalIds && (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field
                          label="Model"
                          hint={getFieldHint(idx === 0 ? prep?.draft.fields.model : undefined, item.model)}
                        >
                          <input
                            type="text"
                            value={item.model}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((row, r) =>
                                  r === idx ? { ...row, model: e.target.value } : row
                                )
                              )
                            }
                            className={fieldCls(idx === 0 ? prep?.draft.fields.model : undefined, item.model)}
                          />
                        </Field>
                        <Field label="Serial Number">
                          <input
                            type="text"
                            value={item.serialNumber}
                            onChange={(e) =>
                              setItems((prev) =>
                                prev.map((row, r) =>
                                  r === idx ? { ...row, serialNumber: e.target.value } : row
                                )
                              )
                            }
                            className={inputCls}
                          />
                        </Field>
                      </div>
                    )}

                    {showOptionalWarranty && (
                      <Field
                        label="Manufacturer Warranty (months)"
                        hint={getFieldHint(idx === 0 ? prep?.draft.fields.warrantyMonths : undefined, item.warrantyMonths)}
                      >
                        <input
                          type="number"
                          min="0"
                          max="240"
                          value={item.warrantyMonths}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row, r) =>
                                r === idx ? { ...row, warrantyMonths: e.target.value } : row
                              )
                            )
                          }
                          placeholder="e.g., 12 or 24"
                          className={fieldCls(
                            idx === 0 ? prep?.draft.fields.warrantyMonths : undefined,
                            item.warrantyMonths,
                            'tabular-nums'
                          )}
                        />
                      </Field>
                    )}
                  </div>
                ))}
              </div>

              {/* Essential Purchase & Placement */}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Purchase Date (YYYY-MM-DD) *"
                  hint={getFieldHint(prep?.draft.fields.purchaseDate, acquisitionDate)}
                >
                  <input
                    type="date"
                    required
                    value={acquisitionDate}
                    onChange={(e) => setAcquisitionDate(e.target.value)}
                    className={fieldCls(prep?.draft.fields.purchaseDate, acquisitionDate, 'tabular-nums')}
                  />
                </Field>

                <Field label="Currency">
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className={inputCls}
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Property">
                  <select
                    value={propertyId}
                    onChange={(e) => setPropertyId(e.target.value)}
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
                    value={locationId}
                    disabled={!propertyId}
                    onChange={(e) => setLocationId(e.target.value)}
                    className={inputCls}
                  >
                    <option value="">Unassigned in property</option>
                    {locations.map((l) => (
                      <option key={l.clientId} value={l.clientId}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field
                  label="Seller / Retailer"
                  hint={getFieldHint(prep?.draft.fields.sellerName, sellerName)}
                >
                  <input
                    type="text"
                    value={sellerName}
                    onChange={(e) => setSellerName(e.target.value)}
                    placeholder="e.g., Retail Store / Marketplace"
                    className={fieldCls(prep?.draft.fields.sellerName, sellerName)}
                  />
                </Field>

                <Field label="Custodian / Member">
                  <input
                    type="text"
                    value={custodianLabel}
                    onChange={(e) => setCustodianLabel(e.target.value)}
                    placeholder="e.g., Meera, Rohan"
                    className={inputCls}
                  />
                </Field>
              </div>

              {/* Progressive Disclosure Toggles */}
              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowOptionalIds((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  <span>Identification (Model & Serial Number)</span>
                  {showOptionalIds ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => setShowOptionalWarranty((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  <span>Warranty & Return Window Options</span>
                  {showOptionalWarranty ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showOptionalWarranty && (
                  <div className="grid gap-3 pt-1 sm:grid-cols-2">
                    <Field label="Return Window (days)">
                      <input
                        type="number"
                        min="0"
                        max="365"
                        value={returnWindowDays}
                        onChange={(e) => setReturnWindowDays(e.target.value)}
                        placeholder="e.g., 7 or 14"
                        className={`${inputCls} tabular-nums`}
                      />
                    </Field>
                    <div className="flex flex-col justify-center gap-2 pt-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={noWarrantyExpected}
                          onChange={(e) => setNoWarrantyExpected(e.target.checked)}
                        />
                        No warranty applies to this item
                      </label>
                      {!prep && (
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={noDocumentExpected}
                            onChange={(e) => setNoDocumentExpected(e.target.checked)}
                          />
                          No invoice/proof needed
                        </label>
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowOptionalTax((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  <span>Invoice & Tax Details (Invoice #, GSTIN, Tax)</span>
                  {showOptionalTax ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showOptionalTax && (
                  <div className="grid gap-3 pt-1 sm:grid-cols-3">
                    <Field
                      label="Invoice Number"
                      hint={getFieldHint(prep?.draft.fields.invoiceNumber, invoiceNumber)}
                    >
                      <input
                        type="text"
                        value={invoiceNumber}
                        onChange={(e) => setInvoiceNumber(e.target.value)}
                        className={fieldCls(prep?.draft.fields.invoiceNumber, invoiceNumber)}
                      />
                    </Field>
                    <Field
                      label="Seller Tax ID / GSTIN"
                      hint={getFieldHint(prep?.draft.fields.sellerTaxId, sellerTaxId)}
                    >
                      <input
                        type="text"
                        value={sellerTaxId}
                        onChange={(e) => setSellerTaxId(e.target.value)}
                        className={fieldCls(prep?.draft.fields.sellerTaxId, sellerTaxId)}
                      />
                    </Field>
                    <Field
                      label={`Tax Amount (${currency})`}
                      hint={getFieldHint(prep?.draft.fields.taxAmountMinor, taxMajor)}
                    >
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxMajor}
                        onChange={(e) => setTaxMajor(e.target.value)}
                        className={fieldCls(prep?.draft.fields.taxAmountMinor, taxMajor, 'tabular-nums')}
                      />
                    </Field>
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Visibility">
                  <select
                    value={visibility}
                    onChange={(e) => setVisibility(e.target.value as 'workspace' | 'private')}
                    className={inputCls}
                  >
                    <option value="workspace">Shared with Household</option>
                    <option value="private">Private (Hidden in shared view)</option>
                  </select>
                </Field>
                <Field label="Notes">
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes"
                    className={inputCls}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <Button type="button" variant="secondary" onClick={() => navigate('/assets')}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving}>
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? 'Saving…' : 'Confirm and Save'}
                </Button>
              </div>
            </Card>
          </div>
        </form>
      )}
    </div>
  );
}
