import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bot,
  Building2,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  Search,
  Settings,
  ShoppingBag,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../app/AuthContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { Button } from '../components/ui/Primitives';

const PRIMARY_NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/assets', label: 'Assets', icon: Package },
  { to: '/planned', label: 'Planned', icon: ShoppingBag },
  { to: '/properties', label: 'Properties', icon: Building2 },
  { to: '/purchases', label: 'Purchases', icon: Receipt },
  { to: '/documents', label: 'Documents', icon: FileText },
  { to: '/maintenance', label: 'Maintenance', icon: Wrench },
  { to: '/assistant', label: 'AI Assistant', icon: Bot },
  { to: '/household', label: 'Household', icon: Users },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    properties,
    selectedPropertyId,
    setSelectedPropertyId,
  } = useWorkspace();
  const { isAuthenticated, user, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/auth', { replace: true });
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(`/search?q=${encodeURIComponent(quickSearch.trim())}`);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924] md:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-8 w-8 items-center justify-center rounded-control bg-brand-700 text-white">
            <Home className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">LIFTO</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Every Product Has a Story
            </div>
          </div>
        </div>

        <div className="p-3">
          <Link to="/assets/new" className="block">
            <Button className="w-full">
              <Plus className="h-4 w-4" />
              Add Asset
            </Button>
          </Link>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[40px] items-center gap-2.5 rounded-control px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-50 text-brand-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div className="flex items-center justify-between gap-2 rounded-control border border-slate-200 px-2.5 py-2 dark:border-slate-700">
            <Link to="/settings" className="min-w-0 flex-1 hover:underline">
              <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                {user?.name ?? 'LIFTO Account'}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                {user?.email ?? 'Workspace Member'}
              </div>
            </Link>
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-control p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-screen min-w-0 flex-col md:pl-60">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm dark:border-slate-800 dark:bg-[#131924]/95 md:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Link to="/" className="flex shrink-0 items-center gap-2 font-bold md:hidden">
              <div className="flex h-7 w-7 items-center justify-center rounded-control bg-brand-700 text-white">
                <Home className="h-4 w-4" />
              </div>
              <span>LIFTO</span>
            </Link>

            <select
              aria-label="Active workspace"
              value={activeWorkspaceId}
              onChange={(e) => setActiveWorkspaceId(e.target.value)}
              className="h-9 min-w-0 max-w-[155px] truncate whitespace-nowrap rounded-control border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100 sm:max-w-[200px]"
            >
              {workspaces.map((w) => (
                <option key={w.clientId} value={w.clientId}>
                  {w.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by property"
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="hidden h-9 min-w-[140px] max-w-[200px] truncate whitespace-nowrap rounded-control border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100 sm:block"
            >
              <option value="all">All properties</option>
              {properties.map((p) => (
                <option key={p.clientId} value={p.clientId}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleSearchSubmit} className="hidden flex-1 max-w-md sm:flex">
            <div className="relative w-full">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search assets, invoices, serials, rooms…"
                className="h-9 w-full rounded-control border border-slate-300 bg-slate-50 pl-9 pr-3 text-sm focus:border-brand-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100"
              />
            </div>
          </form>

          <div className="flex items-center gap-2">
            <Link
              to="/settings"
              className="hidden items-center gap-1.5 rounded-control border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:inline-flex"
            >
              <span>{user?.name?.split(' ')[0] ?? 'Account'}</span>
            </Link>
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="hidden items-center gap-1 rounded-control border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 sm:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <Link to="/search" className="rounded-control p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:hidden" aria-label="Search">
              <Search className="h-5 w-5" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Open navigation menu"
              className="rounded-control p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#131924] md:hidden">
            <div className="grid grid-cols-2 gap-2">
              {PRIMARY_NAV.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-[44px] items-center gap-2 rounded-control px-3 text-sm font-medium ${
                        isActive
                          ? 'bg-brand-50 text-brand-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        )}

        {/* Page Content */}
        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 pb-24 md:px-6 md:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-slate-800 dark:bg-[#131924] md:hidden"
      >
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive ? 'text-brand-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
            }`
          }
        >
          <LayoutDashboard className="h-5 w-5" />
          <span>Home</span>
        </NavLink>
        <NavLink
          to="/assets"
          className={({ isActive }) =>
            `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive ? 'text-brand-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
            }`
          }
        >
          <Package className="h-5 w-5" />
          <span>Assets</span>
        </NavLink>
        <Link
          to="/assets/new"
          aria-label="Add Asset"
          className="flex h-11 w-11 -translate-y-2 items-center justify-center rounded-full bg-brand-700 text-white shadow-md dark:bg-blue-600"
        >
          <Plus className="h-5 w-5" />
        </Link>
        <NavLink
          to="/maintenance"
          className={({ isActive }) =>
            `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive ? 'text-brand-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
            }`
          }
        >
          <Wrench className="h-5 w-5" />
          <span>Care</span>
        </NavLink>
        <NavLink
          to="/documents"
          className={({ isActive }) =>
            `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              isActive ? 'text-brand-700 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'
            }`
          }
        >
          <FileText className="h-5 w-5" />
          <span>Docs</span>
        </NavLink>
      </nav>
    </div>
  );
}
