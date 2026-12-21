import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Eraser, ShieldCheck, Trash2 } from 'lucide-react';
import { DOCUMENT_TYPE_LABELS } from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { DocumentPreview } from '../components/DocumentPreview';
import { Button, Card, IntegrityBadge, PageHeader } from '../components/ui/Primitives';
import { formatBytes } from '../lib/storageQuota';

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { activeWorkspaceId, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();

  const docQuery = useQuery({
    queryKey: ['document', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.getDocument(activeWorkspaceId, id!),
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.listAuditLogs(activeWorkspaceId, id!),
  });

  const doc = docQuery.data;
  if (!doc) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-slate-500">Document not found.</p>
        <Link to="/documents" className="mt-3 inline-block">
          <Button variant="secondary" size="sm">
            Back to Documents
          </Button>
        </Link>
      </Card>
    );
  }

  const handleVerify = async () => {
    const updated = await dataStore.verifyDocumentIntegrity(activeWorkspaceId, doc.clientId);
    await refreshWorkspaceData();
    pushToast(
      updated.integrity.status === 'verified' ? 'success' : 'error',
      updated.integrity.status === 'verified'
        ? 'SHA-256 matches original ingestion hash.'
        : `Integrity status: ${updated.integrity.status}`
    );
  };

  const handleClearText = async () => {
    await dataStore.clearDocumentExtractedText(activeWorkspaceId, doc.clientId);
    await refreshWorkspaceData();
    pushToast('info', 'Extracted search text cleared; original file and SHA-256 preserved.');
  };

  const handleDelete = async () => {
    if (!window.confirm(`Permanently delete "${doc.originalFilename}" from local storage?`)) {
      return;
    }
    await dataStore.deleteDocument(activeWorkspaceId, doc.clientId);
    await refreshWorkspaceData();
    pushToast('info', 'Document removed.');
    navigate('/documents');
  };

  return (
    <div className="space-y-6">
      <Link
        to="/documents"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Documents
      </Link>

      <PageHeader
        title={doc.originalFilename}
        subtitle={`${DOCUMENT_TYPE_LABELS[doc.documentType]} · ${formatBytes(doc.sizeBytes)} · ${
          doc.mimeType
        }`}
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={handleVerify}>
              <ShieldCheck className="h-4 w-4" />
              Verify SHA-256
            </Button>
            {doc.extraction.rawText && (
              <Button size="sm" variant="secondary" onClick={handleClearText}>
                <Eraser className="h-4 w-4" />
                Clear Extracted Text
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={handleDelete}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-6">
          <DocumentPreview doc={doc} className="h-[420px]" />
        </Card>

        <div className="space-y-4 lg:col-span-6">
          <Card className="space-y-3 p-5">
            <h2 className="text-sm font-semibold">Three-Part Trust Status</h2>
            <div className="flex flex-wrap items-center gap-2">
              <IntegrityBadge status={doc.integrity.status} />
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                Issuer authenticity: {doc.authenticity.status}
              </span>
            </div>
            <div className="rounded-control bg-slate-50 p-3 font-mono text-xs break-all dark:bg-[#0B0F17]">
              SHA-256: {doc.sha256}
            </div>
            {doc.integrity.lastCheckedAt && (
              <div className="text-xs text-slate-500">
                Last verified: {new Date(doc.integrity.lastCheckedAt).toLocaleString()}
              </div>
            )}
          </Card>

          <Card className="space-y-2 p-5">
            <h2 className="text-sm font-semibold">Extracted Text Snapshot</h2>
            {doc.extraction.rawText ? (
              <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-control bg-slate-50 p-3 text-xs text-slate-700 dark:bg-[#0B0F17] dark:text-slate-300">
                {doc.extraction.rawText}
              </pre>
            ) : (
              <p className="text-xs text-slate-500">
                {doc.extraction.rawTextClearedAt
                  ? `Extracted text cleared on ${new Date(
                      doc.extraction.rawTextClearedAt
                    ).toLocaleString()}. Original bytes remain intact.`
                  : 'No extracted text stored.'}
              </p>
            )}
          </Card>

          <Card className="space-y-2 p-5">
            <h2 className="text-sm font-semibold">Audit History ({(auditQuery.data ?? []).length})</h2>
            <ul className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
              {(auditQuery.data ?? []).map((ev) => (
                <li
                  key={ev.clientId}
                  className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5 dark:border-slate-800"
                >
                  <span>
                    <strong className="font-medium">{ev.action}</strong>
                    {ev.detail ? ` — ${ev.detail}` : ''}
                  </span>
                  <span className="shrink-0 text-slate-400">
                    {new Date(ev.at).toLocaleDateString()}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
