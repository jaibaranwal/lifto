import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUserDto } from '@lifto/shared';

vi.mock('heic2any', () => ({ default: vi.fn() }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock('tesseract.js', () => ({ createWorker: vi.fn() }));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    Navigate: ({ to }: { to: string }) => <div data-redirect={to} />,
  };
});

const mockUseAuth = vi.fn();

vi.mock('../app/AuthContext', async () => {
  const actual = await vi.importActual<typeof import('../app/AuthContext')>('../app/AuthContext');
  return {
    ...actual,
    useAuth: () => mockUseAuth(),
  };
});

vi.mock('../app/ToastContext', () => ({
  useToast: () => ({ pushToast: vi.fn(), toasts: [], dismissToast: vi.fn() }),
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../app/ThemeContext', () => ({
  useTheme: () => ({ theme: 'system', resolvedTheme: 'light', setTheme: vi.fn() }),
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../app/WorkspaceContext', () => ({
  useWorkspace: () => ({
    workspaces: [],
    currentWorkspace: null,
    workspacesLoading: false,
    setCurrentWorkspaceId: vi.fn(),
    refreshWorkspaces: vi.fn(),
  }),
  WorkspaceProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../layouts/AppLayout', () => ({
  AppLayout: () => <div data-testid="protected-app-shell">Protected LIFTO Shell</div>,
}));

import { LOCAL_MODE_ENABLED } from '../app/AuthContext';
import { ProtectedRouteGate, OnboardingRouteGate } from '../app/App';
import { AuthPage } from '../pages/AuthPage';
import axios from 'axios';
import { refreshSessionSingleFlight, setAccessToken } from '../api/client';

function makeAuthState(overrides: Record<string, unknown> = {}) {
  return {
    user: null,
    isAuthenticated: false,
    mode: 'cloud' as const,
    localModeEnabled: false,
    setMode: vi.fn(),
    backendHealth: {
      reachable: true,
      databaseConnected: true,
      googleSignInEnabled: false,
      googleClientId: null,
      aiEnabled: false,
      emailConfigured: false,
    },
    refreshBackendHealth: vi.fn(),
    refreshSystemCapabilities: vi.fn(),
    authLoading: false,
    login: vi.fn(),
    loginWithGoogle: vi.fn(),
    register: vi.fn(),
    completeOnboarding: vi.fn(),
    linkGoogle: vi.fn(),
    unlinkGoogle: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
    ...overrides,
  };
}

const BASE_USER: AuthUserDto = {
  id: 'user-1',
  name: 'Kavya Rao',
  email: 'kavya@example.com',
  emailVerified: true,
  onboardingCompleted: true,
  authProviders: ['password'],
  hasPassword: true,
  avatarUrl: null,
  preferences: { theme: 'system', defaultCurrency: 'INR', locale: 'en-IN' },
  createdAt: '2026-12-22T00:00:00.000Z',
};

describe('Frontend Route Gates, Public Auth Surface & No-Bypass Guarantees', () => {
  it('disables Local-First bypass by default unless explicitly opted in', () => {
    expect(LOCAL_MODE_ENABLED).toBe(false);
  });

  it('shows a session-restore loading state without flashing protected dashboard content', () => {
    mockUseAuth.mockReturnValue(makeAuthState({ authLoading: true }));

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/assets']}>
        <Routes>
          <Route path="/" element={<ProtectedRouteGate />}>
            <Route path="assets" element={<div>Assets Body</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(html).toContain('Restoring your LIFTO session');
    expect(html).not.toContain('Protected LIFTO Shell');
  });

  it('blocks anonymous access even if mode is tampered to local when localModeEnabled is false, and preserves redirect URL', () => {
    mockUseAuth.mockReturnValue(
      makeAuthState({ isAuthenticated: false, user: null, mode: 'local', localModeEnabled: false })
    );

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/assets?status=owned']}>
        <Routes>
          <Route path="/auth" element={<div>PUBLIC_AUTH_SCREEN</div>} />
          <Route path="/" element={<ProtectedRouteGate />}>
            <Route path="assets" element={<div>Assets Body</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(html).toContain('data-redirect="/auth?redirect=%2Fassets%3Fstatus%3Downed"');
    expect(html).not.toContain('Protected LIFTO Shell');
  });

  it('enforces email verification before granting access to workspace routes', () => {
    mockUseAuth.mockReturnValue(
      makeAuthState({
        isAuthenticated: true,
        user: { ...BASE_USER, emailVerified: false, onboardingCompleted: false },
      })
    );

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<ProtectedRouteGate />} />
        </Routes>
      </MemoryRouter>
    );

    expect(html).toContain('Email Verification Required');
    expect(html).not.toContain('Protected LIFTO Shell');
  });

  it('routes verified first-time users to /onboarding and unlocks the shell after onboarding completes', () => {
    mockUseAuth.mockReturnValue(
      makeAuthState({
        isAuthenticated: true,
        user: { ...BASE_USER, emailVerified: true, onboardingCompleted: false },
      })
    );

    const firstTimeHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/onboarding" element={<div>ONBOARDING_FLOW</div>} />
          <Route path="/" element={<ProtectedRouteGate />} />
        </Routes>
      </MemoryRouter>
    );
    expect(firstTimeHtml).toContain('data-redirect="/onboarding"');
    expect(firstTimeHtml).not.toContain('Protected LIFTO Shell');

    // Once onboarding completes, /onboarding redirects cleanly into protected app
    mockUseAuth.mockReturnValue(
      makeAuthState({
        isAuthenticated: true,
        user: { ...BASE_USER, emailVerified: true, onboardingCompleted: true },
      })
    );
    const onboardedHtml = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/onboarding']}>
        <Routes>
          <Route path="/onboarding" element={<OnboardingRouteGate />} />
          <Route path="/" element={<div>AUTHENTICATED_HOME</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(onboardedHtml).toContain('data-redirect="/"');
  });

  it('renders public AuthPage without Local-First bypass or academic/sample strings', () => {
    mockUseAuth.mockReturnValue(makeAuthState({ localModeEnabled: false }));

    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/auth']}>
        <AuthPage />
      </MemoryRouter>
    );

    expect(html).toContain('>LIFTO<');
    expect(html).toContain('Every Product Has a Story.');
    expect(html).toContain('Sign In');
    expect(html).not.toContain('Continue in Local-First Mode');
    expect(html).not.toContain('Stage A');
    expect(html).not.toContain('Stage B');
    expect(html).not.toContain('Sample Household');
    expect(html).not.toContain('JTest');
  });

  it('coalesces concurrent StrictMode session-boot refresh calls into a single HTTP request', async () => {
    setAccessToken(null, false);
    const postSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'rotated-jwt-1',
        user: BASE_USER,
      },
    } as never);

    const [r1, r2] = await Promise.all([
      refreshSessionSingleFlight(false),
      refreshSessionSingleFlight(false),
    ]);

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(r1?.accessToken).toBe('rotated-jwt-1');
    expect(r2?.accessToken).toBe('rotated-jwt-1');
    postSpy.mockRestore();
    setAccessToken(null, false);
  });
});
