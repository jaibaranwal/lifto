import React, { createContext, useContext, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PropertyRecord, WorkspaceRecord } from '@lifto/shared';
import { useAuth } from './AuthContext';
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
  const { mode, user, authLoading } = useAuth();
  setStoreMode(mode);

  const storageKey = storageKeyForMode(mode, user?.id);
  const [activeId, setActiveId] = useState<string>(() => {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey)) || '';
  });
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [includePrivate, setIncludePrivate] = useState<boolean>(true);

  useEffect(() => {
    setStoreMode(mode);
    const nextStored =
      (typeof localStorage !== 'undefined' && localStorage.getItem(storageKey)) || '';
    setActiveId(nextStored);
    setSelectedPropertyId('all');
    queryClient.removeQueries();
  }, [mode, user?.id, storageKey, queryClient]);

  const workspacesQuery = useQuery({
    queryKey: ['workspaces', mode, user?.id ?? 'local'],
    enabled: !authLoading,
    queryFn: async () => {
      const store = mode === 'cloud' ? cloudStore : localStore;
      const list = await store.listWorkspaces();
      if (list.length === 0) {
        const created = await store.ensureDefaultWorkspace();
        return [created];
      }
      return list;
    },
  });

  // Never emit a stale workspace UUID belonging to a previous mode while new workspaces are loading
  const workspaces = workspacesQuery.isFetched ? (workspacesQuery.data ?? []) : [];
  const activeWorkspace =
    workspaces.find((w) => w.clientId === activeId) ?? workspaces[0] ?? null;
  const activeWorkspaceId = activeWorkspace?.clientId ?? '';

  useEffect(() => {
    if (activeWorkspaceId) {
      localStorage.setItem(storageKey, activeWorkspaceId);
    }
  }, [activeWorkspaceId, storageKey]);

  const propertiesQuery = useQuery({
    queryKey: ['properties', mode, activeWorkspaceId],
    enabled: Boolean(activeWorkspaceId) && !authLoading && workspacesQuery.isFetched,
    queryFn: () => (mode === 'cloud' ? cloudStore : localStore).listProperties(activeWorkspaceId),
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
        isLoading: workspacesQuery.isLoading || authLoading,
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
