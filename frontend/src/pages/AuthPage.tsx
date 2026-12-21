import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Cloud, Laptop, Lock, Mail, Server, ShieldAlert } from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useToast } from '../app/ToastContext';
import { Button, Card, Field, PageHeader, inputCls } from '../components/ui/Primitives';

type AuthTab = 'login' | 'register' | 'forgot' | 'reset';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const verifyToken = searchParams.get('verifyToken');
  const resetTokenFromUrl = searchParams.get('resetToken');

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const {
    user,
    isAuthenticated,
    mode,
    setMode,
    backendHealth,
    refreshBackendHealth,
    login,
    register,
    logout,
    refreshUser,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>(resetTokenFromUrl ? 'reset' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(resetTokenFromUrl ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [verifyState, setVerifyState] = useState<'idle' | 'verifying' | 'verified' | 'error'>('idle');
  const [verifyError, setVerifyError] = useState('');

  useEffect(() => {
    void refreshBackendHealth();
  }, []);

  useEffect(() => {
    if (!verifyToken) return;
    setVerifyState('verifying');
    apiClient
      .post('/auth/verify-email', { token: verifyToken })
      .then(async () => {
        setVerifyState('verified');
        await refreshUser();
        pushToast('success', 'Email verified successfully.');
      })
      .catch((err) => {
        setVerifyState('error');
        setVerifyError(getApiErrorMessage(err, 'Verification link is invalid or expired'));
      });
  }, [verifyToken]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login(email, password);
      pushToast('success', 'Signed in to LIFTO Cloud Account.');
      navigate('/');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await register(name, email, password);
      pushToast(
        'success',
        res.emailDelivered
          ? 'Account created! Verification email sent.'
          : 'Account created (email delivery unconfigured on server).'
      );
      navigate('/');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.post('/auth/forgot-password', { email });
      pushToast('info', 'If an account matches that email, a reset link was dispatched.');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.post('/auth/reset-password', { token: resetToken, password });
      pushToast('success', 'Password reset. Sign in with your new password.');
      setTab('login');
      setPassword('');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerify = async () => {
    try {
      const res = await apiClient.post<{
        emailDispatch: { delivered: boolean; provider: string };
      }>('/auth/resend-verification');
      if (res.data.emailDispatch.delivered) {
        pushToast('success', 'Verification email sent.');
      } else {
        pushToast('info', `Email dispatch status: ${res.data.emailDispatch.provider}`);
      }
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Cloud Account &amp; Authentication"
        subtitle="Connect to LIFTO Stage B cloud backend (MongoDB + Private Object Storage + AI Assistant), or continue privately in Local-First mode."
      />

      {verifyState === 'verifying' && (
        <Card className="p-4 text-sm">Verifying email token…</Card>
      )}
      {verifyState === 'verified' && (
        <Card className="flex items-center gap-2 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          Email verified successfully.
        </Card>
      )}
      {verifyState === 'error' && (
        <Card className="flex items-center gap-2 border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          <ShieldAlert className="h-4 w-4" />
          {verifyError}
        </Card>
      )}

      {/* Backend Connectivity Diagnostic Card */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="h-4 w-4 text-brand-700 dark:text-blue-400" />
            <div>
              <div className="text-sm font-semibold">
                Backend API:{' '}
                {backendHealth.reachable
                  ? backendHealth.databaseConnected
                    ? 'Connected (MongoDB Ready)'
                    : 'Reachable (Database Disconnected)'
                  : 'Unreachable (Local-First Mode Active)'}
              </div>
              {backendHealth.reachable && (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Storage: {backendHealth.storageBackend} (Filebase:{' '}
                  {backendHealth.filebaseConfigured ? 'Configured' : 'Local Fallback'} · R2: Skipped
                  [₹0 policy]) · OpenAI:{' '}
                  {backendHealth.openaiConfigured ? backendHealth.openaiModel : 'Unconfigured'} ·
                  Email: {backendHealth.emailConfigured ? 'Configured' : 'Unconfigured'}
                </div>
              )}
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void refreshBackendHealth()}>
            Recheck Server
          </Button>
        </div>
      </Card>

      {isAuthenticated && user ? (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">{user.name}</h2>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    user.emailVerified
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  }`}
                >
                  {user.emailVerified ? 'Email Verified' : 'Email Unverified'}
                </span>
              </div>
              <p className="text-xs text-slate-500">{user.email}</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={mode === 'cloud' ? 'primary' : 'secondary'}
                onClick={() => setMode('cloud')}
              >
                <Cloud className="h-4 w-4" />
                Cloud Mode
              </Button>
              <Button
                size="sm"
                variant={mode === 'local' ? 'primary' : 'secondary'}
                onClick={() => setMode('local')}
              >
                <Laptop className="h-4 w-4" />
                Local-First Mode
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            {!user.emailVerified && (
              <Button size="sm" variant="secondary" onClick={handleResendVerify}>
                <Mail className="h-4 w-4" />
                Resend Verification Email
              </Button>
            )}
            <Button size="sm" variant="danger" onClick={() => void logout()}>
              <Lock className="h-4 w-4" />
              Sign Out
            </Button>
          </div>
        </Card>
      ) : (
        <Card className="p-5">
          <div className="mb-4 flex gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            {(
              [
                { id: 'login', label: 'Sign In' },
                { id: 'register', label: 'Create Account' },
                { id: 'forgot', label: 'Forgot Password' },
                { id: 'reset', label: 'Reset Token' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`rounded-control px-3 py-1.5 text-xs font-medium ${
                  tab === item.id
                    ? 'bg-brand-700 text-white dark:bg-blue-600'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <Field label="Email Address">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="Password">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={submitting || !backendHealth.databaseConnected}>
                  {submitting ? 'Signing in…' : 'Sign In'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => navigate('/')}>
                  Continue in Local-First Mode
                </Button>
              </div>
            </form>
          )}

          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <Field label="Full Name">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="Email Address">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="Password" hint="Minimum 10 characters">
                <input
                  type="password"
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Button type="submit" disabled={submitting || !backendHealth.databaseConnected}>
                {submitting ? 'Creating account…' : 'Create Cloud Account'}
              </Button>
            </form>
          )}

          {tab === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <Field label="Account Email">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Button type="submit" disabled={submitting}>
                Send Password Reset Link
              </Button>
            </form>
          )}

          {tab === 'reset' && (
            <form onSubmit={handleReset} className="space-y-4">
              <Field label="Reset Token">
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Field label="New Password" hint="Minimum 10 characters">
                <input
                  type="password"
                  minLength={10}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                  required
                />
              </Field>
              <Button type="submit" disabled={submitting}>
                Update Password
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
