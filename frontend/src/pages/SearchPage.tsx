import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  FileText,
  MapPin,
  Package,
  Receipt,
  Search as SearchIcon,
  Wrench,
} from 'lucide-react';
import { formatCalendarDate, formatMoney } from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { dataStore } from '../data/store';
import { Card, EmptyState, PageHeader, inputCls } from '../components/ui/Primitives';

function getSnippet(text: string, query: string): string {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(query.toLowerCase());
  if (idx === -1) return text.slice(0, 140);
  const start = Math.max(0, idx - 40);
  const end = Math.min(text.length, idx + query.length + 80);
  return `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
}

export function SearchPage() {
  const { activeWorkspaceId, activeWorkspace, includePrivate } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQ = searchParams.get('q') ?? '';
  const [inputValue, setInputValue] = useState(urlQ);

  useEffect(() => {
    setInputValue(urlQ);
  }, [urlQ]);

  const query = urlQ.trim();
  const defaultCurrency = activeWorkspace?.currency ?? 'INR';

  const { data, isLoading } = useQuery({
    queryKey: ['search', activeWorkspaceId, query, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.searchWorkspace(activeWorkspaceId, query, { includePrivate }),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputValue.trim();
    if (trimmed) {
      setSearchParams({ q: trimmed });
    } else {
      setSearchParams({});
    }
  };

  const totalMatches = data
    ? data.assets.length +
      data.properties.length +
      data.locations.length +
      data.purchases.length +
      data.documents.length +
      data.serviceLogs.length
    : 0;

  return (
    <div>
      <PageHeader
        title="Global Search"
        subtitle="Search across assets, serial numbers, rooms, invoices, extracted OCR text, and service records."
      />

      <Card className="mb-6 p-4">
        <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={inputValue}
              onChange={(e) => {
                const next = e.target.value;
                setInputValue(next);
                if (next.trim()) {
                  setSearchParams({ q: next }, { replace: true });
                } else {
                  setSearchParams({}, { replace: true });
                }
              }}
              placeholder="Search by product name, brand, invoice #, GSTIN, extracted text, room, or technician..."
              className={`${inputCls} pl-9`}
              aria-label="Global workspace search"
            />
          </div>
          {!includePrivate && (
            <div className="flex items-center rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300">
              Private assets hidden
            </div>
          )}
        </form>
      </Card>

      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924]"
            />
          ))}
        </div>
      ) : totalMatches === 0 ? (
        <EmptyState
          icon={SearchIcon}
          title={query ? `No matches for "${query}"` : 'Nothing in this workspace yet'}
          description={
            query
              ? 'Try searching a different brand, serial number, seller name, or phrase from an uploaded invoice.'
              : 'Add assets, properties, purchases, or documents to search across your household inventory.'
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {query
              ? `Found ${totalMatches} matching record${totalMatches === 1 ? '' : 's'} for "${query}"`
              : `Showing ${totalMatches} workspace record${totalMatches === 1 ? '' : 's'}`}
          </div>

          {data && data.assets.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Package className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Assets ({data.assets.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.assets.map((asset) => (
                  <Link
                    key={asset.clientId}
                    to={`/assets/${asset.clientId}`}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {asset.name}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {[asset.brand, asset.model, asset.serialNumber]
                        .filter(Boolean)
                        .join(' · ') || asset.category}
                    </div>
                    {asset.purchasePriceMinor !== null && (
                      <div className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {formatMoney(asset.purchasePriceMinor, asset.currency || defaultCurrency)}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data && data.documents.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <FileText className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Documents &amp; Extracted Text ({data.documents.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.documents.map((doc) => (
                  <Link
                    key={doc.clientId}
                    to={`/documents/${doc.clientId}`}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {doc.originalFilename}
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {doc.documentType}
                      </span>
                    </div>
                    {doc.extraction.rawText && (
                      <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                        {query ? getSnippet(doc.extraction.rawText, query) : doc.extraction.rawText.slice(0, 140)}
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data && data.purchases.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Receipt className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Purchases &amp; Invoices ({data.purchases.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.purchases.map((p) => (
                  <Link
                    key={p.clientId}
                    to={`/purchases/${p.clientId}`}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {p.sellerName || 'Purchase record'}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {[p.invoiceNumber ? `Invoice #${p.invoiceNumber}` : null, formatCalendarDate(p.purchaseDate)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {p.totalAmountMinor !== null && (
                      <div className="mt-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {formatMoney(p.totalAmountMinor, p.currency || defaultCurrency)}
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data && (data.properties.length > 0 || data.locations.length > 0) && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Building2 className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Properties &amp; Locations ({data.properties.length + data.locations.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.properties.map((prop) => (
                  <Link
                    key={prop.clientId}
                    to={`/properties/${prop.clientId}`}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {prop.name}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {prop.address || prop.type}
                    </div>
                  </Link>
                ))}
                {data.locations.map((loc) => (
                  <Link
                    key={loc.clientId}
                    to={`/properties/${loc.propertyId}`}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {loc.name}
                    </div>
                    <div className="mt-1 text-xs capitalize text-slate-500 dark:text-slate-400">
                      {loc.kind}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {data && data.serviceLogs.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Wrench className="h-4 w-4 text-brand-700 dark:text-blue-400" />
                Service &amp; Repair Logs ({data.serviceLogs.length})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {data.serviceLogs.map((log) => (
                  <Link
                    key={log.clientId}
                    to={log.assetId ? `/assets/${log.assetId}` : '/maintenance'}
                    className="block rounded-card border border-slate-200 bg-white p-4 transition-colors hover:border-brand-600 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-blue-500"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {log.description}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {[formatCalendarDate(log.serviceDate), log.provider].filter(Boolean).join(' · ')}
                      {log.costMinor !== null
                        ? ` · ${formatMoney(log.costMinor, log.currency || defaultCurrency)}`
                        : ''}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
