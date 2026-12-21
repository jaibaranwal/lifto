import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, MapPin, Package, Plus, Trash2 } from 'lucide-react';
import { PROPERTY_TYPE_LABELS, PROPERTY_TYPES, type PropertyType } from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { Button, Card, EmptyState, Field, inputCls, Modal, PageHeader } from '../components/ui/Primitives';

export function PropertiesPage() {
  const { activeWorkspaceId, properties, includePrivate, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState<PropertyType>('primary-home');
  const [address, setAddress] = useState('');
  const [defaultRooms, setDefaultRooms] = useState(true);

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
  });

  const locationsQuery = useQuery({
    queryKey: ['locations', activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listLocations(activeWorkspaceId),
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createProperty({
      workspaceId: activeWorkspaceId,
      name: name.trim(),
      type,
      address: address.trim() || undefined,
      createDefaultRooms: defaultRooms,
    });
    await refreshWorkspaceData();
    setCreateOpen(false);
    setName('');
    setAddress('');
    pushToast('success', 'Property created.');
  };

  const allAssets = assetsQuery.data ?? [];
  const portableAssets = allAssets.filter((a) => !a.asset.propertyId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Properties & Locations"
        subtitle="Organise homes, rentals, offices, and nested rooms or storage spaces."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Property
          </Button>
        }
      />

      {properties.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No properties yet"
          description="Add your primary residence, rental unit, or office to organise assets by room."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Add First Property
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {properties.map((prop) => {
            const propAssets = allAssets.filter((a) => a.asset.propertyId === prop.clientId);
            const propLocs = (locationsQuery.data ?? []).filter(
              (l) => l.propertyId === prop.clientId
            );
            return (
              <Card key={prop.clientId} className="flex flex-col justify-between p-5">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-medium text-brand-700 dark:text-blue-400">
                        {PROPERTY_TYPE_LABELS[prop.type]}
                      </span>
                      <h2 className="text-base font-semibold">{prop.name}</h2>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${prop.name}`}
                      onClick={async () => {
                        if (!window.confirm(`Remove property "${prop.name}"? Assets will become portable.`))
                          return;
                        await dataStore.deleteProperty(activeWorkspaceId, prop.clientId);
                        await refreshWorkspaceData();
                        pushToast('info', 'Property removed.');
                      }}
                      className="rounded p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  {prop.address && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">{prop.address}</p>
                  )}
                  <div className="flex gap-4 pt-2 text-xs text-slate-600 dark:text-slate-300">
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {propLocs.length} locations
                    </span>
                    <span className="flex items-center gap-1">
                      <Package className="h-3.5 w-3.5" /> {propAssets.length} assets
                    </span>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <Link to={`/properties/${prop.clientId}`}>
                    <Button variant="secondary" size="sm" className="w-full">
                      Manage Rooms & Assets
                    </Button>
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {portableAssets.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-2 text-sm font-semibold">
            Portable / Unassigned Assets ({portableAssets.length})
          </h2>
          <p className="mb-3 text-xs text-slate-500">
            Assets not tied to a permanent room or property.
          </p>
          <div className="flex flex-wrap gap-2">
            {portableAssets.map((a) => (
              <Link
                key={a.asset.clientId}
                to={`/assets/${a.asset.clientId}`}
                className="rounded-control border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
              >
                {a.asset.name}
              </Link>
            ))}
          </div>
        </Card>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add Property">
        <form onSubmit={handleCreate} className="space-y-3">
          <Field label="Property Name *">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Koramangala Flat, Parents Home"
              className={inputCls}
            />
          </Field>
          <Field label="Property Type">
            <select
              value={type}
              onChange={(e) => setType(e.target.value as PropertyType)}
              className={inputCls}
            >
              {PROPERTY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {PROPERTY_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Address (optional)">
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className={inputCls}
            />
          </Field>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={defaultRooms}
              onChange={(e) => setDefaultRooms(e.target.checked)}
            />
            Create starter rooms (Living Room, Kitchen, Bedroom, Storage)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Property</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
