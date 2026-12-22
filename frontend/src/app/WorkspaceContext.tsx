import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PropertyRecord, WorkspaceRecord } from '@lifto/shared';
import { LOCAL_MODE_ENABLED, useAuth } from './AuthContext';
import { cloudStore } from '../data/cloud/CloudRepository';
import { localStore } from '../data/local/LocalRepository';
import { setStoreMode } from '../data/store';

interface WorkspaceContextValue {
  workspaces: WorkspaceRecord[];
  activeWorkspace: WorkspaceRecord | null;
  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;
  properties: PropertyRecord[];
  selectedPropertyId: string;
  setSelectedPropertyId: (id: string) => void;
  includePrivate: boolean;
  setIncludePrivate: (val: boolean) => void;
  isLoading: boolean;
  refreshWorkspaceData: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function storageKeyForMode(mode: 'local' | 'cloud', userId?: string): string {
  return mode === 'cloud' && userId
    ? `lifto.activeWorkspaceId.cloud.${userId}`
    : 'lifto.activeWorkspaceId.local';
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { mode, user, isAuthenticated, authLoading } = useAuth();
  const effectiveMode = LOCAL_MODE_ENABLED && mode === 'local' ? 'local' : 'cloud';
  setStoreMode(effectiveMode);

  const storageKey = storageKeyForMode(effectiveMode, user?.id);
  const [activeId, setActiveId] = useState<string>(() => {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey)) || '';
  });
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [includePrivate, setIncludePrivate] = useState<boolean>(true);

  useEffect(() => {
    setStoreMode(effectiveMode);
    const nextStored =
      (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey)) || '';
    setActiveId(nextStored);
    setSelectedPropertyId('all');
    queryClient.removeQueries();
  }, [effectiveMode, user?.id, storageKey, queryClient]);

  const canQueryWorkspaces =
    !authLoading &&
    (effectiveMode === 'local'
      ? LOCAL_MODE_ENABLED
      : Boolean(isAuthenticated && user?.emailVerified));

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', effectiveMode, user?.id ?? 'anon'],
    enabled: canQueryWorkspaces,
    queryFn: async () => {
      if (effectiveMode === 'local') {
        const list = await localStore.listWorkspaces();
        return list.length > 0 ? list : [await localStore.ensureDefaultWorkspace()];
      }
      return cloudStore.listWorkspaces();
    },
  });

  const workspaces =
    canQueryWorkspaces && workspacesQuery.isFetched ? (workspacesQuery.data ?? []) : [];
  const activeWorkspace =
    workspaces.find((w) => w.clientId === activeId) ?? workspaces[0] ?? null;
  const activeWorkspaceId = activeWorkspace?.clientId ?? '';

  useEffect(() => {
    if (activeWorkspaceId && canQueryWorkspaces) {
      localStorage.setItem(storageKey, activeWorkspaceId);
    }
  }, [activeWorkspaceId, storageKey, canQueryWorkspaces]);

  const propertiesQuery = useQuery({
    queryKey: ['properties', effectiveMode, activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId) && canQueryWorkspaces && workspacesQuery.isFetched,
    queryFn: () =>
      (effectiveMode === 'cloud' ? cloudStore : localStore).listProperties(activeWorkspaceId),
  });

  const setActiveWorkspaceId = (id: string) => {
    setActiveId(id);
    setSelectedPropertyId('all');
  };

  const refreshWorkspaceData = async () => {
    await queryClient.invalidateQueries();
  };

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        activeWorkspaceId,
        setActiveWorkspaceId,
        properties: propertiesQuery.data ?? [],
        selectedPropertyId,
        setSelectedPropertyId,
        includePrivate,
        setIncludePrivate,
        isLoading: canQueryWorkspaces ? workspacesQuery.isLoading || authLoading : authLoading,
        refreshWorkspaceData,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
