import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileText, FileUp, Search, ShieldCheck } from 'lucide-react';
import {
  DOCUMENT_TYPE_LABELS,
  DOCUMENT_TYPES,
  type DocumentType,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { Button, Card, EmptyState, inputCls, IntegrityBadge, PageHeader } from '../components/ui/Primitives';
import { formatBytes } from '../lib/storageQuota';
import { inferMimeType } from '../ocr/InvoiceExtractionService';
import { sha256Blob } from '../lib/sha256';
import { decodeHeicToJpeg, isHeicFile, resizeImageBlob } from '../ocr/heicDecode';
import { extractPdfEmbeddedText } from '../ocr/pdfText';

export function DocumentsPage() {
  const { activeWorkspaceId, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [integrityFilter, setIntegrityFilter] = useState<string>('all');
  const [uploadType, setUploadType] = useState<DocumentType>('invoice');

  const docsQuery = useQuery({
    queryKey: ['documents', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listDocuments(activeWorkspaceId),
  });

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, true],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate: true }),
  });

  const assetMap = useMemo(
    () => new Map((assetsQuery.data ?? []).map((a) => [a.asset.clientId, a.asset.name])),
    [assetsQuery.data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (docsQuery.data ?? []).filter((d) => {
      if (typeFilter !== 'all' && d.documentType !== typeFilter) return false;
      if (integrityFilter !== 'all' && d.integrity.status !== integrityFilter) return false;
      if (q) {
        const hay = `${d.originalFilename} ${d.extraction.rawText ?? ''} ${d.sha256}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docsQuery.data, search, typeFilter, integrityFilter]);

  const handleStandaloneUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const mime = inferMimeType(file);
    if (!mime) {
      pushToast('error', 'Unsupported file format.');
      return;
    }
    try {
      const sha256 = await sha256Blob(file);
      let previewBlob: Blob | undefined;
      let thumbnailBlob: Blob | undefined;
      let rawText: string | null = null;

      if (mime === 'application/pdf') {
        const pdfRes = await extractPdfEmbeddedText(file, 5).catch(() => null);
        if (pdfRes) {
          thumbnailBlob = pdfRes.thumbnailBlob;
          rawText = pdfRes.text || null;
        }
      } else if (isHeicFile(file, file.name)) {
        previewBlob = await decodeHeicToJpeg(file).catch(() => undefined);
        if (previewBlob) thumbnailBlob = await resizeImageBlob(previewBlob, 480, 0.78).catch(() => undefined);
      } else {
        thumbnailBlob = await resizeImageBlob(file, 480, 0.78).catch(() => undefined);
      }

      await dataStore.createDocument({
        workspaceId: activeWorkspaceId,
        documentType: uploadType,
        originalFilename: file.name,
        mimeType: mime,
        sha256,
        originalBlob: file,
        previewBlob,
        thumbnailBlob,
        extraction: {
          ocrStatus: rawText ? 'succeeded' : 'none',
          ocrProvider: rawText ? 'pdfjs-text' : undefined,
          rawText,
        },
      });
      await refreshWorkspaceData();
      pushToast('success', 'Document uploaded and SHA-256 recorded.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Upload failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents Vault"
        subtitle="Immutable originals, SHA-256 hashes, and searchable extracted invoice text."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Document type for upload"
              value={uploadType}
              onChange={(e) => setUploadType(e.target.value as DocumentType)}
              className="h-9 rounded-control border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-[#0B0F17]"
            >
              {DOCUMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DOCUMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
            <label className="cursor-pointer">
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control bg-brand-700 px-3 text-xs font-medium text-white hover:bg-brand-800 dark:bg-blue-600">
                <FileUp className="h-3.5 w-3.5" />
                Upload File
              </span>
              <input
                type="file"
                accept="image/*,application/pdf,.heic,.heif"
                onChange={handleStandaloneUpload}
                className="sr-only"
              />
            </label>
          </div>
        }
      />

      <Card className="p-3.5">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename, invoice text, SHA-256…"
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            aria-label="Filter by document type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className={inputCls}
          >
            <option value="all">All document types</option>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by integrity status"
            value={integrityFilter}
            onChange={(e) => setIntegrityFilter(e.target.value)}
            className={inputCls}
          >
            <option value="all">All integrity states</option>
            <option value="verified">Verified</option>
            <option value="unchecked">Unchecked (Recorded)</option>
            <option value="mismatch">Mismatch</option>
            <option value="file-missing">File Missing</option>
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No documents found"
          description="Upload invoices, warranty cards, manuals, or insurance files directly or through Add Asset."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((doc) => (
            <Card key={doc.clientId} className="flex flex-col justify-between p-4">
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[11px] font-medium uppercase text-slate-500">
                      {DOCUMENT_TYPE_LABELS[doc.documentType]}
                    </span>
                    <h2 className="truncate text-sm font-semibold">{doc.originalFilename}</h2>
                    <div className="text-xs text-slate-500">
                      {formatBytes(doc.sizeBytes)} · {doc.mimeType}
                    </div>
                  </div>
                </div>

                <IntegrityBadge status={doc.integrity.status} />

                <div className="truncate rounded bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-500 dark:bg-[#0B0F17]">
                  {doc.sha256}
                </div>

                {doc.assetIds.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {doc.assetIds.map((aid) => (
                      <Link
                        key={aid}
                        to={`/assets/${aid}`}
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                      >
                        {assetMap.get(aid) ?? 'Linked asset'}
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const updated = await dataStore.verifyDocumentIntegrity(
                      activeWorkspaceId,
                      doc.clientId
                    );
                    await refreshWorkspaceData();
                    pushToast(
                      updated.integrity.status === 'verified' ? 'success' : 'error',
                      `Integrity: ${updated.integrity.status}`
                    );
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verify
                </Button>
                <Link to={`/documents/${doc.clientId}`}>
                  <Button size="sm" variant="secondary">
                    Open & Audit
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
