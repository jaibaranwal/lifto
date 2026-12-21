import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './AuthContext';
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

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <WorkspaceProvider>
              <BrowserRouter>
                <Routes>
                  <Route element={<AppLayout />}>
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
                    <Route path="auth" element={<AuthPage />} />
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
