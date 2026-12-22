import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext';
import { ThemeProvider } from './ThemeContext';
import { ToastProvider } from './ToastContext';
import { WorkspaceProvider } from './WorkspaceContext';
import { AppLayout } from '../layouts/AppLayout';
import { DashboardPage } from '../pages/DashboardPage';
import { AssetsPage } from '../pages/AssetsPage';
import { AddAssetPage } from '../pages/AddAssetPage';
import { AssetDetailPage } from '../pages/AssetDetailPage';
import { PlannedPurchasesPage } from '../pages/PlannedPurchasesPage';
import { PropertiesPage } from '../pages/PropertiesPage';
import { PropertyDetailPage } from '../pages/PropertyDetailPage';
import { PurchasesPage } from '../pages/PurchasesPage';
import { PurchaseDetailPage } from '../pages/PurchaseDetailPage';
import { DocumentsPage } from '../pages/DocumentsPage';
import { DocumentDetailPage } from '../pages/DocumentDetailPage';
import { MaintenancePage } from '../pages/MaintenancePage';
import { SearchPage } from '../pages/SearchPage';
import { ReportsPage } from '../pages/ReportsPage';
import { SettingsPage } from '../pages/SettingsPage';
import { AuthPage } from '../pages/AuthPage';
import { AssistantPage } from '../pages/AssistantPage';
import { HouseholdPage } from '../pages/HouseholdPage';
import { OnboardingPage } from '../pages/OnboardingPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

export function ProtectedRouteGate() {
  const { isAuthenticated, user, authLoading, mode, localModeEnabled } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] text-slate-700 dark:bg-[#0B0F17] dark:text-slate-300">
        <div className="text-center">
          <div className="mx-auto mb-3 h-7 w-7 animate-spin rounded-full border-2 border-brand-700 border-t-transparent" />
          <p className="text-sm font-medium">Restoring your LIFTO session…</p>
        </div>
      </div>
    );
  }

  if (localModeEnabled && mode === 'local') {
    return <AppLayout />;
  }

  if (!isAuthenticated || !user) {
    const requested = `${location.pathname}${location.search}`;
    return (
      <Navigate
        to={`/auth?redirect=${encodeURIComponent(requested)}`}
        state={{ from: location }}
        replace
      />
    );
  }

  if (!user.emailVerified) {
    return <AuthPage verificationGateOnly />;
  }

  if (!user.onboardingCompleted && location.pathname !== '/onboarding') {
    return <Navigate to="/onboarding" replace />;
  }

  return <AppLayout />;
}

export function OnboardingRouteGate() {
  const { isAuthenticated, user, authLoading } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] text-slate-700 dark:bg-[#0B0F17] dark:text-slate-300">
        <p className="text-sm font-medium">Loading LIFTO…</p>
      </div>
    );
  }
  if (!isAuthenticated || !user) {
    return <Navigate to="/auth" state={{ from: location }} replace />;
  }
  if (!user.emailVerified) {
    return <AuthPage verificationGateOnly />;
  }
  if (user.onboardingCompleted) {
    return <Navigate to="/" replace />;
  }
  return <OnboardingPage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <WorkspaceProvider>
              <BrowserRouter>
                <Routes>
                  {/* Public Authentication Routes (outside AppLayout) */}
                  <Route path="/auth" element={<AuthPage />} />
                  <Route path="/auth/google/callback" element={<AuthPage />} />
                  <Route path="/onboarding" element={<OnboardingRouteGate />} />

                  {/* Protected Application Routes */}
                  <Route element={<ProtectedRouteGate />}>
                    <Route index element={<DashboardPage />} />
                    <Route path="assets" element={<AssetsPage />} />
                    <Route path="assets/new" element={<AddAssetPage />} />
                    <Route path="assets/:id" element={<AssetDetailPage />} />
                    <Route path="planned" element={<PlannedPurchasesPage />} />
                    <Route path="properties" element={<PropertiesPage />} />
                    <Route path="properties/:id" element={<PropertyDetailPage />} />
                    <Route path="purchases" element={<PurchasesPage />} />
                    <Route path="purchases/:id" element={<PurchaseDetailPage />} />
                    <Route path="documents" element={<DocumentsPage />} />
                    <Route path="documents/:id" element={<DocumentDetailPage />} />
                    <Route path="maintenance" element={<MaintenancePage />} />
                    <Route path="search" element={<SearchPage />} />
                    <Route path="reports" element={<ReportsPage />} />
                    <Route path="assistant" element={<AssistantPage />} />
                    <Route path="household" element={<HouseholdPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Route>
                </Routes>
              </BrowserRouter>
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
