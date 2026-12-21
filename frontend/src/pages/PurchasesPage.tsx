import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileText, Receipt } from 'lucide-react';
import { formatCalendarDate, formatMoney } from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { dataStore } from '../data/store';
import { Card, EmptyState, PageHeader } from '../components/ui/Primitives';

export function PurchasesPage() {
  const { activeWorkspaceId } = useWorkspace();
  const purchasesQuery = useQuery({
    queryKey: ['purchases', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listPurchases(activeWorkspaceId),
  });

  const purchases = purchasesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases"
        subtitle="Transaction headers, sellers, tax details, and multi-item receipt links."
      />

      {purchases.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No purchases logged yet"
          description="Purchases are created automatically when you add an asset from an invoice or manual entry."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-[#0B0F17]">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Seller / Invoice #</th>
                <th className="px-4 py-3">Line Items</th>
                <th className="px-4 py-3">Documents</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {purchases.map((p) => (
                <tr key={p.clientId} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {formatCalendarDate(p.purchaseDate)}
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      to={`/purchases/${p.clientId}`}
                      className="font-medium text-brand-700 hover:underline dark:text-blue-400"
                    >
                      {p.sellerName || p.invoiceNumber || 'Purchase record'}
                    </Link>
                    {p.invoiceNumber && p.sellerName && (
                      <div className="font-mono text-xs text-slate-500">#{p.invoiceNumber}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {p.lineItems.length} item(s)
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="inline-flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-slate-400" /> {p.documentIds.length}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">
                    {formatMoney(p.totalAmountMinor, p.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
