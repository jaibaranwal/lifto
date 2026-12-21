import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AuthUserDto } from '@lifto/shared';
import {
  apiClient,
  getApiErrorMessage,
  setAccessToken,
  subscribeAuthBroadcast,
} from '../api/client';

export interface BackendHealthStatus {
  reachable: boolean;
  databaseConnected: boolean;
  storageBackend?: 'filebase' | 'r2' | 's3' | 'local-disk';
  filebaseConfigured?: boolean;
  r2Configured?: boolean;
  r2Status?: string;
  storageUsage?: {
    storedBytes: number;
    monthlyDownloadBytes: number;
    monthlyClassAOps: number;
    monthlyClassBOps: number;
    warnings: string[];
    limits: {
      maxStoredBytes: number;
      maxMonthlyDownloadBytes: number;
      maxMonthlyClassAOps: number;
      maxMonthlyClassBOps: number;
    };
  } | null;
  openaiConfigured?: boolean;
  openaiModel?: string;
  azureOcrConfigured?: boolean;
  emailConfigured?: boolean;
  webPushConfigured?: boolean;
}

interface AuthContextValue {
  user: AuthUserDto | null;
  isAuthenticated: boolean;
  mode: 'local' | 'cloud';
  setMode: (mode: 'local' | 'cloud') => void;
  backendHealth: BackendHealthStatus;
  refreshBackendHealth: () => Promise<void>;
  authLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<{ emailDelivered: boolean; provider: string }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [mode, setModeState] = useState<'local' | 'cloud'>(() => {
    return (typeof localStorage !== 'undefined' &&
      localStorage.getItem('lifto.mode') === 'cloud')
      ? 'cloud'
      : 'local';
  });
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>({
    reachable: false,
    databaseConnected: false,
  });

  const setMode = (next: 'local' | 'cloud') => {
    setModeState(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('lifto.mode', next);
    }
  };

  const refreshBackendHealth = async () => {
    try {
      const res = await apiClient.get<{
        database: { connected: boolean };
        integrations: {
          storageBackend: 'filebase' | 'r2' | 's3' | 'local-disk';
          filebaseConfigured?: boolean;
          r2Configured: boolean;
          r2Status?: string;
          storageUsage?: BackendHealthStatus['storageUsage'];
          openaiConfigured: boolean;
          openaiModel: string;
          azureOcrConfigured: boolean;
          emailConfigured: boolean;
          webPushConfigured: boolean;
        };
      }>('/health', { timeout: 3000 });
      setBackendHealth({
        reachable: true,
        databaseConnected: Boolean(res.data.database?.connected),
        ...res.data.integrations,
      });
    } catch {
      setBackendHealth({ reachable: false, databaseConnected: false });
    }
  };

  const refreshUser = async () => {
    try {
      const res = await apiClient.get<{ data: AuthUserDto }>('/users/me');
      setUser(res.data.data);
    } catch {
      setUser(null);
      setAccessToken(null, false);
    }
  };

  useEffect(() => {
    let active = true;
    async function boot() {
      await refreshBackendHealth();
      // Attempt silent cookie refresh only if user previously used cloud mode
      if (mode === 'cloud') {
        try {
          const res = await apiClient.post<{ accessToken: string; user: AuthUserDto }>(
            '/auth/refresh'
          );
          if (active) {
            setAccessToken(res.data.accessToken, false);
            setUser(res.data.user);
          }
        } catch {
          if (active) {
            setAccessToken(null, false);
            setUser(null);
            setMode('local');
          }
        }
      }
      if (active) setAuthLoading(false);
    }
    void boot();

    const unsub = subscribeAuthBroadcast((evt) => {
      if (evt.type === 'LOGGED_OUT') {
        setUser(null);
        setMode('local');
      } else if (evt.type === 'TOKEN_UPDATED') {
        void refreshUser();
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  const login = async (email: string, password: string) => {
    try {
      const res = await apiClient.post<{ user: AuthUserDto; accessToken: string }>('/auth/login', {
        email,
        password,
      });
      setAccessToken(res.data.accessToken, true);
      setUser(res.data.user);
      setMode('cloud');
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Login failed'));
    }
  };

  const register = async (name: string, email: string, password: string) => {
    try {
      const res = await apiClient.post<{
        user: AuthUserDto;
        accessToken: string;
        emailDispatch: { delivered: boolean; provider: string };
      }>('/auth/register', { name, email, password });
      setAccessToken(res.data.accessToken, true);
      setUser(res.data.user);
      setMode('cloud');
      return {
        emailDelivered: res.data.emailDispatch.delivered,
        provider: res.data.emailDispatch.provider,
      };
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Registration failed'));
    }
  };

  const logout = async () => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Clear local session regardless
    }
    setAccessToken(null, true);
    setUser(null);
    setMode('local');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        mode: user ? mode : 'local',
        setMode,
        backendHealth,
        refreshBackendHealth,
        authLoading,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
