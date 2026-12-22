import React, { useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Home,
  Laptop,
  Lock,
  Mail,
  ShieldAlert,
} from 'lucide-react';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useToast } from '../app/ToastContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { Button, Card, Field, inputCls } from '../components/ui/Primitives';

type AuthTab = 'login' | 'register' | 'forgot' | 'reset';

interface AuthPageProps {
  verificationGateOnly?: boolean;
}

export function AuthPage({ verificationGateOnly = false }: AuthPageProps) {
  const [searchParams] = useSearchParams();
  const verifyTokenFromUrl = searchParams.get('verifyToken');
  const resetTokenFromUrl = searchParams.get('resetToken');
  const redirectParam = searchParams.get('redirect');
  const location = useLocation();
  const stateFrom = (location.state as { from?: { pathname?: string; search?: string } } | null)?.from;

  const destination =
    redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')
      ? redirectParam
      : stateFrom?.pathname
        ? `${stateFrom.pathname}${stateFrom.search ?? ''}`
        : '/';

  const navigate = useNavigate();
  const { pushToast } = useToast();
  const {
    user,
    isAuthenticated,
    authLoading,
    localModeEnabled,
    setMode,
    backendHealth,
    login,
    loginWithGoogle,
    register,
    logout,
    refreshUser,
  } = useAuth();

  const [tab, setTab] = useState<AuthTab>(resetTokenFromUrl ? 'reset' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [manualVerifyToken, setManualVerifyToken] = useState('');
  const [devVerifyToken, setDevVerifyToken] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(resetTokenFromUrl ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [verifyState, setVerifyState] = useState<'idle' | 'verifying' | 'verified' | 'error'>('idle');
  const [verifyError, setVerifyError] = useState('');

  useEffect(() => {
    if (!verifyTokenFromUrl) return;
    setVerifyState('verifying');
    apiClient
      .post('/auth/verify-email', { token: verifyTokenFromUrl })
      .then(async () => {
        setVerifyState('verified');
        await refreshUser();
        pushToast('success', 'Email verified successfully.');
      })
      .catch((err) => {
        setVerifyState('error');
        setVerifyError(getApiErrorMessage(err, 'Verification link is invalid or expired'));
      });
  }, [verifyTokenFromUrl, pushToast, refreshUser]);

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setSubmitting(true);
      try {
        const res = await loginWithGoogle(credential);
        pushToast('success', 'Signed in with Google.');
        navigate(res.isNewUser ? '/onboarding' : destination, { replace: true });
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Google Sign-In failed');
      } finally {
        setSubmitting(false);
      }
    },
    [loginWithGoogle, navigate, destination, pushToast]
  );

  // If already authenticated, email-verified, and not explicitly viewing /auth verification notice
  if (!authLoading && isAuthenticated && user?.emailVerified && !verificationGateOnly) {
    return (
      <Navigate
        to={user.onboardingCompleted ? destination : '/onboarding'}
        replace
      />
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await login(email, password);
      pushToast('success', 'Welcome back to LIFTO.');
      navigate(destination, { replace: true });
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await register(name, email, password);
      if (import.meta.env.DEV && res.devVerificationToken) {
        setDevVerifyToken(res.devVerificationToken);
      }
      pushToast(
        'success',
        res.emailDelivered
          ? 'Account created. Check your inbox to verify your email.'
          : 'Account created. Verify your email address to unlock your workspace.'
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyTokenSubmit = async (tokenValue: string) => {
    if (!tokenValue.trim()) return;
    setSubmitting(true);
    try {
      await apiClient.post('/auth/verify-email', { token: tokenValue.trim() });
      await refreshUser();
      setDevVerifyToken(null);
      setManualVerifyToken('');
      pushToast('success', 'Email verified successfully.');
      navigate('/onboarding', { replace: true });
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'Invalid or expired verification token'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerify = async () => {
    try {
      const res = await apiClient.post<{
        emailDispatch: { delivered: boolean; provider: string };
        devVerificationToken?: string;
      }>('/auth/resend-verification');
      if (import.meta.env.DEV && res.data.devVerificationToken) {
        setDevVerifyToken(res.data.devVerificationToken);
      }
      if (res.data.emailDispatch.delivered) {
        pushToast('success', 'Verification email sent.');
      } else {
        pushToast(
          'info',
          'Email delivery is not yet configured on this server. Verify using a token or Sign in with Google.'
        );
      }
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiClient.post('/auth/forgot-password', { email });
      pushToast('info', 'If an account matches that email, a password reset link was dispatched.');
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
      pushToast('success', 'Password updated. Sign in with your new password.');
      setTab('login');
      setPassword('');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F8FA] px-4 py-10 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-card bg-brand-700 text-white">
            <Home className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">LIFTO</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Every Product Has a Story. Track possessions, invoices, warranties, and maintenance in one private household ledger.
          </p>
        </div>

        {verifyState === 'verifying' && (
          <Card className="p-4 text-sm">Verifying email token…</Card>
        )}
        {verifyState === 'verified' && (
          <Card className="flex items-center gap-2 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Email verified successfully.
          </Card>
        )}
        {verifyState === 'error' && (
          <Card className="flex items-center gap-2 border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {verifyError}
          </Card>
        )}

        {!backendHealth.reachable && (
          <Card className="border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            Unable to reach the LIFTO authentication server right now. Please try again shortly.
          </Card>
        )}

        {isAuthenticated && user && !user.emailVerified ? (
          <Card className="space-y-4 p-6">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                <Mail className="h-3.5 w-3.5" />
                Email Verification Required
              </span>
              <h2 className="mt-2 text-lg font-semibold">Verify {user.email}</h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                To keep household accounts secure, email/password accounts must verify their email address before opening workspaces.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleVerifyTokenSubmit(manualVerifyToken);
              }}
              className="space-y-3"
            >
              <Field label="Verification Token">
                <input
                  type="text"
                  value={manualVerifyToken}
                  onChange={(e) => setManualVerifyToken(e.target.value)}
                  placeholder="Paste the verification token from your email"
                  className={inputCls}
                  required
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={submitting}>
                  Verify Email
                </Button>
                <Button type="button" variant="secondary" onClick={() => void handleResendVerify()}>
                  Resend Email
                </Button>
              </div>
            </form>

            {import.meta.env.DEV && devVerifyToken && (
              <div className="rounded-control border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                <div className="font-medium">Development Testing Verification</div>
                <p className="mt-1">
                  Server mail transport is unconfigured in local development. Use this one-time dev token to verify:
                </p>
                <div className="mt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleVerifyTokenSubmit(devVerifyToken)}
                  >
                    Verify Email Now (Dev Only)
                  </Button>
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
              <Button size="sm" variant="danger" onClick={() => void logout()}>
                <Lock className="h-3.5 w-3.5" />
                Sign Out
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="space-y-5 p-6">
            {(tab === 'login' || tab === 'register') && (
              <>
                <GoogleSignInButton
                  enabled={backendHealth.googleSignInEnabled}
                  clientId={backendHealth.googleClientId}
                  labelText={tab === 'register' ? 'signup_with' : 'continue_with'}
                  onCredential={handleGoogleCredential}
                />

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                  <span className="mx-3 shrink text-[11px] uppercase tracking-wider text-slate-400">
                    or continue with email
                  </span>
                  <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                </div>
              </>
            )}

            <div className="flex gap-1.5 border-b border-slate-200 pb-3 dark:border-slate-800">
              {(
                [
                  { id: 'login', label: 'Sign In' },
                  { id: 'register', label: 'Create Account' },
                  { id: 'forgot', label: 'Forgot' },
                  { id: 'reset', label: 'Reset' },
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
                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || !backendHealth.databaseConnected}
                >
                  {submitting ? 'Signing in…' : 'Sign In'}
                </Button>
              </form>
            )}

            {tab === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                {backendHealth.reachable && backendHealth.emailSignupEnabled === false && (
                  <div className="rounded-control border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    Email verification delivery is temporarily unavailable. Please use{' '}
                    <strong>Continue with Google</strong> above to create your LIFTO account.
                  </div>
                )}
                <Field label="Full Name">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={inputCls}
                    required
                    disabled={backendHealth.reachable && backendHealth.emailSignupEnabled === false}
                  />
                </Field>
                <Field label="Email Address">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputCls}
                    required
                    disabled={backendHealth.reachable && backendHealth.emailSignupEnabled === false}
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
                    disabled={backendHealth.reachable && backendHealth.emailSignupEnabled === false}
                  />
                </Field>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={
                    submitting ||
                    !backendHealth.databaseConnected ||
                    backendHealth.emailSignupEnabled === false
                  }
                >
                  {submitting ? 'Creating account…' : 'Create LIFTO Account'}
                </Button>
              </form>
            )}

            {tab === 'forgot' && (
              <form onSubmit={handleForgot} className="space-y-4">
                {backendHealth.reachable && backendHealth.emailConfigured === false && (
                  <div className="rounded-control border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                    Password reset emails are temporarily unavailable while email delivery is unconfigured on this server.
                  </div>
                )}
                <Field label="Account Email">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputCls}
                    required
                  />
                </Field>
                <Button type="submit" className="w-full" disabled={submitting}>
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
                <Button type="submit" className="w-full" disabled={submitting}>
                  Update Password
                </Button>
              </form>
            )}

            {localModeEnabled && (
              <div className="border-t border-slate-200 pt-3 text-center dark:border-slate-800">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setMode('local');
                    navigate('/');
                  }}
                >
                  <Laptop className="h-3.5 w-3.5" />
                  Developer Local Mode (VITE_ENABLE_LOCAL_MODE)
                </Button>
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
