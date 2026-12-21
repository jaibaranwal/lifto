import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowRightCircle, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import {
  ASSET_CATEGORIES,
  ASSET_CATEGORY_LABELS,
  formatMoney,
  toMinorUnits,
  type AssetCategory,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader } from '../components/ui/Primitives';

export function PlannedPurchasesPage() {
  const { activeWorkspace, activeWorkspaceId, properties, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('electronics');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [expectedPrice, setExpectedPrice] = useState('');
  const [budget, setBudget] = useState('');
  const [targetPropertyId, setTargetPropertyId] = useState('');
  const [notes, setNotes] = useState('');

  const currency = activeWorkspace?.currency ?? 'INR';

  const plannedQuery = useQuery({
    queryKey: ['planned', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listPlannedPurchases(activeWorkspaceId),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createPlannedPurchase({
      workspaceId: activeWorkspaceId,
      visibility: 'workspace',
      targetPropertyId: targetPropertyId || null,
      targetLocationId: null,
      name: name.trim(),
      category,
      priority,
      expectedPriceMinor: toMinorUnits(expectedPrice, currency),
      budgetMinor: toMinorUnits(budget, currency),
      currency,
      status: 'planned',
      notes: notes.trim() || undefined,
    });
    await refreshWorkspaceData();
    setOpen(false);
    setName('');
    setExpectedPrice('');
    setBudget('');
    setNotes('');
    pushToast('success', 'Added to Planned Purchases (excluded from owned counts).');
  };

  const items = plannedQuery.data ?? [];
  const activeItems = items.filter((i) => i.status !== 'purchased' && i.status !== 'cancelled');
  const propMap = new Map(properties.map((p) => [p.clientId, p.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Planned Purchases"
        subtitle="Track upcoming purchases and budgets separately without inflating owned asset totals."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Planned Item
          </Button>
        }
      />

      {activeItems.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No planned purchases"
          description="Keep a clean wishlist with target prices, budgets, and property placement before buying."
          action={
            <Button onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Planned Item
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeItems.map((item) => (
            <Card key={item.clientId} className="flex flex-col justify-between p-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                        item.priority === 'high'
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.priority} priority
                    </span>
                    <h2 className="mt-1 text-base font-semibold">{item.name}</h2>
                    <div className="text-xs text-slate-500">
                      {ASSET_CATEGORY_LABELS[item.category]}
                      {item.targetPropertyId ? ` · ${propMap.get(item.targetPropertyId) ?? ''}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete ${item.name}`}
                    onClick={async () => {
                      await dataStore.deletePlannedPurchase(activeWorkspaceId, item.clientId);
                      await refreshWorkspaceData();
                      pushToast('info', 'Planned item removed.');
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex gap-4 text-xs">
                  <div>
                    <span className="text-slate-500">Expected: </span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(item.expectedPriceMinor, item.currency)}
                    </span>
                  </div>
                  {item.budgetMinor !== undefined && (
                    <div>
                      <span className="text-slate-500">Budget: </span>
                      <span className="font-semibold tabular-nums">
                        {formatMoney(item.budgetMinor, item.currency)}
                      </span>
                    </div>
                  )}
                </div>

                {item.notes && (
                  <p className="text-xs text-slate-600 dark:text-slate-400">{item.notes}</p>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Link to={`/assets/new?fromPlanned=${item.clientId}`}>
                  <Button size="sm" variant="secondary" className="w-full">
                    <ArrowRightCircle className="h-4 w-4" />
                    Mark Purchased → Convert to Asset
                  </Button>
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Add Planned Purchase">
        <form onSubmit={handleCreate} className="space-y-3">
          <Field label="Item Name *">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., 65-inch OLED TV"
              className={inputCls}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as AssetCategory)}
                className={inputCls}
              >
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {ASSET_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Priority">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'low' | 'medium' | 'high')}
                className={inputCls}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </Field>
            <Field label={`Expected Price (${currency})`}>
              <input
                type="number"
                step="0.01"
                value={expectedPrice}
                onChange={(e) => setExpectedPrice(e.target.value)}
                className={inputCls}
              />
            </Field>
            <Field label={`Budget (${currency})`}>
              <input
                type="number"
                step="0.01"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className={inputCls}
              />
            </Field>
          </div>
          <Field label="Target Property">
            <select
              value={targetPropertyId}
              onChange={(e) => setTargetPropertyId(e.target.value)}
              className={inputCls}
            >
              <option value="">Unassigned</option>
              {properties.map((p) => (
                <option key={p.clientId} value={p.clientId}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Planned Item</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
