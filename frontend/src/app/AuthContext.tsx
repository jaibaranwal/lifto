import React, { createContext, useContext, useEffect, useState } from 'react';
import type { AuthUserDto } from '@lifto/shared';
import {
  apiClient,
  getAccessToken,
  getApiErrorMessage,
  refreshSessionSingleFlight,
  setAccessToken,
  subscribeAuthBroadcast,
} from '../api/client';

export const LOCAL_MODE_ENABLED = Boolean(
  import.meta.env.DEV && import.meta.env.VITE_ENABLE_LOCAL_MODE === 'true'
);

export interface BackendHealthStatus {
  reachable: boolean;
  databaseConnected: boolean;
  googleSignInEnabled?: boolean;
  googleClientId?: string | null;
  aiEnabled?: boolean;
  aiProvider?: string | null;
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
  emailSignupEnabled?: boolean;
  webPushConfigured?: boolean;
}

export interface OnboardingPayload {
  workspaceName: string;
  workspaceType: 'personal' | 'household';
  currency: string;
  locale: string;
  timezone: string;
}

interface AuthContextValue {
  user: AuthUserDto | null;
  isAuthenticated: boolean;
  mode: 'local' | 'cloud';
  localModeEnabled: boolean;
  setMode: (mode: 'local' | 'cloud') => void;
  backendHealth: BackendHealthStatus;
  refreshBackendHealth: () => Promise<void>;
  refreshSystemCapabilities: () => Promise<void>;
  authLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<{ isNewUser: boolean }>;
  register: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ emailDelivered: boolean; provider: string; devVerificationToken?: string }>;
  completeOnboarding: (payload: OnboardingPayload) => Promise<void>;
  linkGoogle: (credential: string) => Promise<void>;
  unlinkGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [mode, setModeState] = useState<'local' | 'cloud'>(() => {
    if (
      LOCAL_MODE_ENABLED &&
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('lifto.mode') === 'local'
    ) {
      return 'local';
    }
    return 'cloud';
  });
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [backendHealth, setBackendHealth] = useState<BackendHealthStatus>({
    reachable: false,
    databaseConnected: false,
  });

  const setMode = (next: 'local' | 'cloud') => {
    const resolved = next === 'local' && !LOCAL_MODE_ENABLED ? 'cloud' : next;
    setModeState(resolved);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('lifto.mode', resolved);
    }
  };

  const refreshSystemCapabilities = async () => {
    try {
      const res = await apiClient.get<{
        databaseConnected: boolean;
        storageBackend: 'filebase' | 'r2' | 's3' | 'local-disk';
        filebaseConfigured: boolean;
        r2Configured: boolean;
        r2Status: string;
        storageUsage: BackendHealthStatus['storageUsage'];
        googleSignInEnabled: boolean;
        aiConfigured: boolean;
        aiProvider: string | null;
        azureOcrConfigured: boolean;
        emailConfigured: boolean;
        webPushConfigured: boolean;
      }>('/system/capabilities', { timeout: 3000 });
      setBackendHealth((prev) => ({
        ...prev,
        reachable: true,
        ...res.data,
        aiEnabled: res.data.aiConfigured,
        openaiConfigured: res.data.aiProvider === 'openai',
      }));
    } catch {
      // Ignore if unauthenticated
    }
  };

  const refreshBackendHealth = async () => {
    try {
      const [healthRes, googleRes] = await Promise.all([
        apiClient.get<{
          database: { connected: boolean };
          capabilities?: {
            googleSignInEnabled?: boolean;
            aiEnabled?: boolean;
            emailConfigured?: boolean;
            emailSignupEnabled?: boolean;
          };
        }>('/health', { timeout: 3000 }),
        apiClient
          .get<{ enabled: boolean; clientId: string | null }>('/auth/google/config', {
            timeout: 3000,
          })
          .catch(() => ({ data: { enabled: false, clientId: null } })),
      ]);
      setBackendHealth((prev) => ({
        ...prev,
        reachable: true,
        databaseConnected: Boolean(healthRes.data.database?.connected),
        googleSignInEnabled: Boolean(
          googleRes.data.enabled || healthRes.data.capabilities?.googleSignInEnabled
        ),
        googleClientId: googleRes.data.clientId,
        aiEnabled: Boolean(healthRes.data.capabilities?.aiEnabled),
        emailConfigured: Boolean(healthRes.data.capabilities?.emailConfigured),
        emailSignupEnabled: healthRes.data.capabilities?.emailSignupEnabled ?? true,
      }));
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
    const isLocalMode =
      LOCAL_MODE_ENABLED &&
      typeof localStorage !== 'undefined' &&
      localStorage.getItem('lifto.mode') === 'local';

    async function boot() {
      void refreshBackendHealth();
      if (!isLocalMode) {
        const existing = getAccessToken();
        if (existing) {
          try {
            const res = await apiClient.get<{ data: AuthUserDto }>('/users/me');
            if (active) {
              setUser(res.data.data);
              void refreshSystemCapabilities();
            }
          } catch {
            if (active) {
              setAccessToken(null, false);
              setUser(null);
            }
          }
        } else {
          // Coalesce cold-boot / StrictMode double-mount refresh to a single HTTP call
          const refreshed = await refreshSessionSingleFlight(false);
          if (active && refreshed?.user) {
            setUser(refreshed.user);
            void refreshSystemCapabilities();
          } else if (active && refreshed?.accessToken) {
            await refreshUser();
            void refreshSystemCapabilities();
          } else if (active) {
            setUser(null);
          }
        }
      }
      if (active) setAuthLoading(false);
    }
    void boot();

    const unsub = subscribeAuthBroadcast((evt) => {
      if (evt.type === 'LOGGED_OUT') {
        setUser(null);
        setAccessToken(null, false);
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
      void refreshSystemCapabilities();
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Login failed'));
    }
  };

  const loginWithGoogle = async (credential: string) => {
    try {
      const res = await apiClient.post<{
        user: AuthUserDto;
        accessToken: string;
        isNewUser: boolean;
      }>('/auth/google', { credential });
      setAccessToken(res.data.accessToken, true);
      setUser(res.data.user);
      setMode('cloud');
      void refreshSystemCapabilities();
      return { isNewUser: Boolean(res.data.isNewUser) };
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Google Sign-In failed'));
    }
  };

  const register = async (name: string, email: string, password: string) => {
    try {
      const res = await apiClient.post<{
        user: AuthUserDto;
        accessToken: string;
        emailDispatch: { delivered: boolean; provider: string };
        devVerificationToken?: string;
      }>('/auth/register', { name, email, password });
      setAccessToken(res.data.accessToken, true);
      setUser(res.data.user);
      setMode('cloud');
      void refreshSystemCapabilities();
      return {
        emailDelivered: res.data.emailDispatch.delivered,
        provider: res.data.emailDispatch.provider,
        devVerificationToken: res.data.devVerificationToken,
      };
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Registration failed'));
    }
  };

  const completeOnboarding = async (payload: OnboardingPayload) => {
    try {
      const res = await apiClient.post<{ user: AuthUserDto }>('/auth/onboarding', payload);
      setUser(res.data.user);
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Could not save onboarding settings'));
    }
  };

  const linkGoogle = async (credential: string) => {
    try {
      const res = await apiClient.post<{ data: AuthUserDto }>('/auth/google/link', { credential });
      setUser(res.data.data);
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Could not link Google account'));
    }
  };

  const unlinkGoogle = async () => {
    try {
      const res = await apiClient.delete<{ data: AuthUserDto }>('/auth/google/link');
      setUser(res.data.data);
    } catch (err) {
      throw new Error(getApiErrorMessage(err, 'Could not unlink Google account'));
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
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        mode: LOCAL_MODE_ENABLED ? mode : 'cloud',
        localModeEnabled: LOCAL_MODE_ENABLED,
        setMode,
        backendHealth,
        refreshBackendHealth,
        refreshSystemCapabilities,
        authLoading,
        login,
        loginWithGoogle,
        register,
        completeOnboarding,
        linkGoogle,
        unlinkGoogle,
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
