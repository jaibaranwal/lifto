import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Home, Sparkles } from 'lucide-react';
import { getBrowserTimezone } from '@lifto/shared';
import { useAuth } from '../app/AuthContext';
import { useToast } from '../app/ToastContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { Button, Card, Field, inputCls } from '../components/ui/Primitives';

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'];
const LOCALES = ['en-IN', 'en-US', 'en-GB', 'en-SG'];
const TIMEZONES = Array.from(
  new Set([
    'Asia/Kolkata',
    getBrowserTimezone(),
    'UTC',
    'America/New_York',
    'Europe/London',
    'Asia/Singapore',
  ])
);

export function OnboardingPage() {
  const { user, completeOnboarding, logout } = useAuth();
  const { refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const defaultName = `${user?.name?.split(' ')[0] || 'My'}'s Household`;
  const [workspaceName, setWorkspaceName] = useState(defaultName);
  const [workspaceType, setWorkspaceType] = useState<'household' | 'personal'>('household');
  const [currency, setCurrency] = useState(user?.preferences?.defaultCurrency || 'INR');
  const [locale, setLocale] = useState(user?.preferences?.locale || 'en-IN');
  const [timezone, setTimezone] = useState(getBrowserTimezone() || 'Asia/Kolkata');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await completeOnboarding({
        workspaceName: workspaceName.trim(),
        workspaceType,
        currency,
        locale,
        timezone,
      });
      await refreshWorkspaceData();
      pushToast('success', 'Your LIFTO workspace is ready.');
      navigate('/', { replace: true });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to finish setup');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] px-4 py-10 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <div className="w-full max-w-lg space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-control bg-brand-700 text-white">
            <Home className="h-4 w-4" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight">LIFTO</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Every Product Has a Story
            </div>
          </div>
        </div>

        <Card className="p-6">
          <div className="mb-5">
            <div className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-4 w-4 text-brand-700 dark:text-blue-400" />
              Set Up Your Workspace
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Welcome, {user?.name}. Customize your starting household workspace — your ownership ledger starts clean with no prefilled sample items.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Field label="Workspace or Household Name">
              <input
                type="text"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                maxLength={80}
                className={inputCls}
                required
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Workspace Type">
                <select
                  value={workspaceType}
                  onChange={(e) => setWorkspaceType(e.target.value as 'household' | 'personal')}
                  className={inputCls}
                >
                  <option value="household">Household</option>
                  <option value="personal">Personal</option>
                </select>
              </Field>
              <Field label="Default Currency">
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className={inputCls}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Locale">
                <select
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                  className={inputCls}
                >
                  {LOCALES.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Timezone">
                <select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className={inputCls}
                >
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => void logout()}
                className="text-xs text-slate-500 underline hover:text-slate-800 dark:text-slate-400"
              >
                Sign out
              </button>
              <Button type="submit" disabled={saving || !workspaceName.trim()}>
                {saving ? 'Saving workspace…' : 'Enter My Workspace'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
