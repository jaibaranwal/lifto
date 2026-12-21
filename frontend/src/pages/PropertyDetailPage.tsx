import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, Plus, Trash2 } from 'lucide-react';
import {
  LOCATION_KIND_LABELS,
  LOCATION_KINDS,
  PROPERTY_TYPE_LABELS,
  type LocationKind,
} from '@lifto/shared';
import { useWorkspace } from '../app/WorkspaceContext';
import { useToast } from '../app/ToastContext';
import { dataStore } from '../data/store';
import { AssetCard } from '../features/assets/AssetCard';
import { Button, Card, Field, inputCls, Modal, PageHeader } from '../components/ui/Primitives';

export function PropertyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { activeWorkspaceId, properties, includePrivate, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const [selectedLocId, setSelectedLocId] = useState<string>('all');
  const [locOpen, setLocOpen] = useState(false);
  const [locName, setLocName] = useState('');
  const [locKind, setLocKind] = useState<LocationKind>('room');
  const [parentLocId, setParentLocId] = useState('');

  const propertyQuery = useQuery({
    queryKey: ['property', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.getProperty(activeWorkspaceId, id!),
  });

  const locationsQuery = useQuery({
    queryKey: ['locations', activeWorkspaceId, id],
    enabled: Boolean(activeWorkspaceId && id),
    queryFn: () => dataStore.listLocations(activeWorkspaceId, id!),
  });

  const assetsQuery = useQuery({
    queryKey: ['assets-health', activeWorkspaceId, includePrivate],
    enabled: Boolean(activeWorkspaceId),
    queryFn: () => dataStore.listAssetsWithHealth(activeWorkspaceId, { includePrivate }),
  });

  const prop = propertyQuery.data;
  if (!prop) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-slate-500">Property not found.</p>
        <Link to="/properties" className="mt-3 inline-block">
          <Button variant="secondary" size="sm">
            Back to Properties
          </Button>
        </Link>
      </Card>
    );
  }

  const locations = locationsQuery.data ?? [];
  const propAssets = (assetsQuery.data ?? []).filter((a) => a.asset.propertyId === prop.clientId);
  const displayedAssets = propAssets.filter((a) =>
    selectedLocId === 'all'
      ? true
      : selectedLocId === 'unassigned'
        ? !a.asset.locationId
        : a.asset.locationId === selectedLocId
  );

  const propertyMap = new Map(properties.map((p) => [p.clientId, p]));
  const locationMap = new Map(locations.map((l) => [l.clientId, l]));

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    await dataStore.createLocation({
      workspaceId: activeWorkspaceId,
      propertyId: prop.clientId,
      parentLocationId: parentLocId || null,
      name: locName.trim(),
      kind: locKind,
    });
    await refreshWorkspaceData();
    setLocOpen(false);
    setLocName('');
    setParentLocId('');
    pushToast('success', 'Location added.');
  };

  return (
    <div className="space-y-6">
      <Link
        to="/properties"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Properties
      </Link>

      <PageHeader
        title={prop.name}
        subtitle={`${PROPERTY_TYPE_LABELS[prop.type]}${prop.address ? ` · ${prop.address}` : ''}`}
        actions={
          <Button onClick={() => setLocOpen(true)}>
            <Plus className="h-4 w-4" />
            Add Room / Location
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="space-y-2 p-4 lg:col-span-4">
          <h2 className="text-sm font-semibold">Locations ({locations.length})</h2>
          <button
            type="button"
            onClick={() => setSelectedLocId('all')}
            className={`flex w-full items-center justify-between rounded-control px-3 py-2 text-left text-sm ${
              selectedLocId === 'all'
                ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <span>All in {prop.name}</span>
            <span className="tabular-nums text-xs">{propAssets.length}</span>
          </button>

          {locations.map((loc) => {
            const parent = loc.parentLocationId ? locationMap.get(loc.parentLocationId) : null;
            const count = propAssets.filter((a) => a.asset.locationId === loc.clientId).length;
            return (
              <div
                key={loc.clientId}
                className={`flex items-center justify-between rounded-control px-3 py-2 text-sm ${
                  selectedLocId === loc.clientId
                    ? 'bg-brand-50 font-semibold text-brand-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedLocId(loc.clientId)}
                  className="flex flex-1 items-center gap-2 text-left"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {parent ? `${parent.name} / ` : ''}
                    {loc.name}
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-xs text-slate-500">{count}</span>
                  <button
                    type="button"
                    aria-label={`Delete ${loc.name}`}
                    onClick={async () => {
                      await dataStore.deleteLocation(activeWorkspaceId, loc.clientId);
                      if (selectedLocId === loc.clientId) setSelectedLocId('all');
                      await refreshWorkspaceData();
                      pushToast('info', 'Location removed.');
                    }}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </Card>

        <div className="lg:col-span-8">
          {displayedAssets.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              No assets assigned to this location yet.
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {displayedAssets.map((item) => (
                <AssetCard
                  key={item.asset.clientId}
                  item={item}
                  propertyMap={propertyMap}
                  locationMap={locationMap}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <Modal open={locOpen} onClose={() => setLocOpen(false)} title="Add Room or Storage Space">
        <form onSubmit={handleCreateLocation} className="space-y-3">
          <Field label="Name *">
            <input
              required
              value={locName}
              onChange={(e) => setLocName(e.target.value)}
              placeholder="e.g., Master Bedroom, Pantry, Loft Shelf"
              className={inputCls}
            />
          </Field>
          <Field label="Kind">
            <select
              value={locKind}
              onChange={(e) => setLocKind(e.target.value as LocationKind)}
              className={inputCls}
            >
              {LOCATION_KINDS.map((k) => (
                <option key={k} value={k}>
                  {LOCATION_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Parent Location (optional)">
            <select
              value={parentLocId}
              onChange={(e) => setParentLocId(e.target.value)}
              className={inputCls}
            >
              <option value="">Top-level in property</option>
              {locations.map((l) => (
                <option key={l.clientId} value={l.clientId}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setLocOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Location</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
