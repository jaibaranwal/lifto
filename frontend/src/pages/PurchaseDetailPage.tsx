import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Package } from 'lucide-react';
import { formatCalendarDate, formatMoney } from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { dataStore } from '../data/store';
import { DocumentPreview } from '../components/DocumentPreview';
import { Button, Card, PageHeader } from '../components/ui/Primitives';

export function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeWorkspaceId, includePrivate } = useWorkspace();

  const purchaseQuery = useQuery({
    queryKey: ['purchase', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.getPurchase(activeWorkspaceId, id!),
  });

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
  });

  const docsQuery = useQuery({
    queryKey: ['documents', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listDocuments(activeWorkspaceId),
  });

  const purchase = purchaseQuery.data;
  if (!purchase) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-slate-500">Purchase not found.</p>
        <Link to="/purchases" className="mt-3 inline-block">
          <Button variant="secondary" size="sm">
            Back to Purchases
          </Button>
        </Link>
      </Card>
    );
  }

  const assetMap = new Map((assetsQuery.data ?? []).map((a) => [a.asset.clientId, a.asset]));
  const docs = (docsQuery.data ?? []).filter((d) => purchase.documentIds.includes(d.clientId));

  return (
    <div className="space-y-6">
      <Link
        to="/purchases"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Purchases
      </Link>

      <PageHeader
        title={purchase.sellerName || purchase.invoiceNumber || 'Purchase Details'}
        subtitle={`Purchased ${formatCalendarDate(purchase.purchaseDate)}${
          purchase.invoiceNumber ? ` · Invoice #${purchase.invoiceNumber}` : ''
        }`}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="space-y-4 p-5 lg:col-span-7">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-slate-500">Seller</dt>
              <dd className="font-medium">{purchase.sellerName || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Seller Tax ID / GSTIN</dt>
              <dd className="font-mono text-xs">{purchase.sellerTaxId || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Tax Amount</dt>
              <dd className="font-medium tabular-nums">
                {formatMoney(purchase.taxAmountMinor, purchase.currency)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Total Amount</dt>
              <dd className="text-base font-bold tabular-nums">
                {formatMoney(purchase.totalAmountMinor, purchase.currency)}
              </dd>
            </div>
          </dl>

          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase text-slate-500">
              Line Items & Linked Assets
            </h2>
            <ul className="divide-y divide-slate-100 rounded-control border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {purchase.lineItems.map((li) => (
                <li key={li.lineItemId} className="space-y-1.5 px-3.5 py-3 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">
                      {li.description} (×{li.quantity})
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(li.totalMinor, purchase.currency)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {li.linkedAssetIds.length === 0 ? (
                      <span className="text-xs text-slate-400">No active linked asset</span>
                    ) : (
                      li.linkedAssetIds.map((aid) => {
                        const linked = assetMap.get(aid);
                        return linked ? (
                          <Link
                            key={aid}
                            to={`/assets/${aid}`}
                            className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-700 dark:bg-blue-950 dark:text-blue-300"
                          >
                            <Package className="h-3 w-3" />
                            {linked.name}
                          </Link>
                        ) : null;
                      })
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card className="space-y-4 p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold">Attached Documents ({docs.length})</h2>
          {docs.length === 0 ? (
            <p className="text-xs text-slate-500">No documents linked to this purchase.</p>
          ) : (
            docs.map((doc) => <DocumentPreview key={doc.clientId} doc={doc} className="h-64" />)
          )}
        </Card>
      </div>
    </div>
  );
}
