import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import type { DocumentRecord } from '@lifto/shared';
import { dataStore } from '../data/store';
import { Button } from './ui/Primitives';

export function DocumentPreview({
  doc,
  className = 'h-72',
  showDownload = true,
}: {
  doc: DocumentRecord;
  className?: string;
  showDownload?: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const urlsToRevoke: string[] = [];

    async function load() {
      setLoading(true);
      if (doc.storageBackend !== 'indexeddb') {
        try {
          const origRes = await dataStore.getDocumentDownloadUrl(
            doc.workspaceId,
            doc.clientId,
            'original',
            'inline'
          );
          if (!active) return;
          setOriginalUrl(origRes.url);

          if (doc.mimeType.includes('heic') && doc.hasPreview) {
            const prevRes = await dataStore.getDocumentDownloadUrl(
              doc.workspaceId,
              doc.clientId,
              'preview',
              'inline'
            );
            if (!active) return;
            setUrl(prevRes.url);
          } else if (doc.mimeType === 'application/pdf' && doc.hasThumbnail) {
            const thumbRes = await dataStore.getDocumentDownloadUrl(
              doc.workspaceId,
              doc.clientId,
              'thumbnail',
              'inline'
            );
            if (!active) return;
            setUrl(thumbRes.url);
          } else if (!doc.mimeType.includes('heic')) {
            setUrl(origRes.url);
          } else {
            setUrl(null);
          }
        } catch {
          if (active) {
            setUrl(null);
            setOriginalUrl(null);
          }
        } finally {
          if (active) setLoading(false);
        }
        return;
      }

      const blobs = await dataStore.getDocumentBlobs(doc.clientId);
      if (!active) return;

      if (blobs?.originalBlob) {
        const orig = URL.createObjectURL(blobs.originalBlob);
        urlsToRevoke.push(orig);
        setOriginalUrl(orig);

        if (doc.mimeType === 'application/pdf') {
          if (blobs.thumbnailBlob) {
            const thumb = URL.createObjectURL(blobs.thumbnailBlob);
            urlsToRevoke.push(thumb);
            setUrl(thumb);
          } else {
            setUrl(orig);
          }
        } else if (doc.mimeType === 'image/heic' || doc.mimeType === 'image/heif') {
          if (blobs.previewBlob) {
            const prev = URL.createObjectURL(blobs.previewBlob);
            urlsToRevoke.push(prev);
            setUrl(prev);
          } else {
            setUrl(null);
          }
        } else {
          setUrl(orig);
        }
      } else {
        setUrl(null);
        setOriginalUrl(null);
      }
      setLoading(false);
    }

    void load();
    return () => {
      active = false;
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [doc.clientId, doc.workspaceId, doc.mimeType, doc.storageBackend, doc.hasPreview, doc.hasThumbnail]);

  const handleDownloadOriginal = async () => {
    if (doc.storageBackend !== 'indexeddb') {
      const signed = await dataStore.getDocumentDownloadUrl(
        doc.workspaceId,
        doc.clientId,
        'original',
        'attachment'
      );
      window.open(signed.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!originalUrl) return;
    const a = document.createElement('a');
    a.href = originalUrl;
    a.download = doc.originalFilename;
    a.click();
  };

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center rounded-control bg-slate-100 dark:bg-slate-800 ${className}`}
      >
        <span className="text-xs text-slate-500">Loading preview…</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        className={`relative flex items-center justify-center overflow-hidden rounded-control border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17] ${className}`}
      >
        {doc.mimeType === 'application/pdf' && originalUrl ? (
          <iframe title={doc.originalFilename} src={originalUrl} className="h-full w-full" />
        ) : url ? (
          <img
            src={url}
            alt={doc.originalFilename}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 p-4 text-center text-slate-500">
            <FileText className="h-8 w-8" />
            <p className="text-xs">
              {doc.mimeType.includes('heic')
                ? 'HEIC original preserved. Preview derivative unavailable.'
                : 'Preview unavailable — download original file.'}
            </p>
          </div>
        )}
      </div>
      {showDownload && originalUrl && (
        <Button size="sm" variant="secondary" type="button" onClick={handleDownloadOriginal}>
          <Download className="h-3.5 w-3.5" />
          Download Original ({doc.originalFilename})
        </Button>
      )}
    </div>
  );
}
