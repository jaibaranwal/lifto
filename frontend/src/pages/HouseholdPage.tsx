import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bell, Check, Clock, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import type { WorkspaceMemberDto } from '@lifto/shared';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useToast } from '../app/ToastContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { Button, Card, Field, PageHeader, inputCls } from '../components/ui/Primitives';

interface ReminderItem {
  key: string;
  kind: string;
  dueDate: string;
  assetId: string | null;
  maintenancePlanId: string | null;
  coverageId: string | null;
  title: string;
  status: string;
}

export function HouseholdPage() {
  const [searchParams] = useSearchParams();
  const urlInviteToken = searchParams.get('inviteToken') ?? '';
  const { isAuthenticated, mode } = useAuth();
  const { activeWorkspace, activeWorkspaceId, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'editor' | 'viewer'>('editor');
  const [acceptToken, setAcceptToken] = useState(urlInviteToken);

  useEffect(() => {
    if (urlInviteToken) setAcceptToken(urlInviteToken);
  }, [urlInviteToken]);

  const membersQuery = useQuery({
    queryKey: ['members', activeWorkspaceId, mode],
    enabled: mode === 'cloud' && isAuthenticated && Boolean(activeWorkspaceId),
    queryFn: async () => {
      const res = await apiClient.get<{ data: WorkspaceMemberDto[] }>(
        `/workspaces/${activeWorkspaceId}/members`
      );
      return res.data.data;
    },
  });

  const remindersQuery = useQuery({
    queryKey: ['reminders', activeWorkspaceId, mode],
    enabled: mode === 'cloud' && isAuthenticated && Boolean(activeWorkspaceId),
    queryFn: async () => {
      const res = await apiClient.get<{ data: ReminderItem[] }>(
        `/workspaces/${activeWorkspaceId}/reminders`
      );
      return res.data.data;
    },
  });

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiClient.post<{ emailDispatch: { delivered: boolean } }>(
        `/workspaces/${activeWorkspaceId}/members`,
        { email: inviteEmail, role: inviteRole }
      );
      setInviteEmail('');
      await membersQuery.refetch();
      pushToast(
        'success',
        res.data.emailDispatch.delivered
          ? 'Invitation created and emailed.'
          : 'Invitation recorded (server email provider unconfigured).'
      );
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/workspaces/invites/accept', { token: acceptToken.trim() });
      setAcceptToken('');
      await refreshWorkspaceData();
      pushToast('success', 'Joined household workspace.');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const handleRoleChange = async (memberId: string, role: 'admin' | 'editor' | 'viewer') => {
    try {
      await apiClient.patch(`/workspaces/${activeWorkspaceId}/members/${memberId}`, { role });
      await membersQuery.refetch();
      pushToast('success', 'Updated member role.');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const handleRemove = async (memberId: string) => {
    try {
      await apiClient.delete(`/workspaces/${activeWorkspaceId}/members/${memberId}`);
      await membersQuery.refetch();
      pushToast('success', 'Removed member / revoked invitation.');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const [pushStatus, setPushStatus] = useState<'idle' | 'subscribed' | 'unavailable' | 'denied'>('idle');

  const handleEnablePush = async () => {
    try {
      const keyRes = await apiClient.get<{ configured: boolean; publicKey: string | null }>(
        '/push/public-key'
      );
      if (!keyRes.data.configured || !keyRes.data.publicKey) {
        setPushStatus('unavailable');
        pushToast('info', 'Browser push is unconfigured on this server (VAPID keys missing).');
        return;
      }
      if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) {
        setPushStatus('unavailable');
        pushToast('error', 'Browser does not support Service Worker Web Push.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setPushStatus('denied');
        pushToast('info', 'Browser notification permission was not granted.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      const sub =
        existingSub ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyRes.data.publicKey,
        }));
      const json = sub.toJSON();
      await apiClient.post('/users/me/push-subscriptions', {
        endpoint: json.endpoint,
        keys: json.keys,
      });
      setPushStatus('subscribed');
      pushToast('success', 'Browser push notifications enabled for this device.');
    } catch (err) {
      pushToast('error', getApiErrorMessage(err, 'Could not enable Web Push'));
    }
  };

  const handleReminderAction = async (item: ReminderItem, action: 'snooze' | 'dismiss' | 'done') => {
    try {
      await apiClient.post(`/workspaces/${activeWorkspaceId}/reminders/action`, {
        kind: item.kind,
        dueDate: item.dueDate,
        title: item.title,
        assetId: item.assetId,
        maintenancePlanId: item.maintenancePlanId,
        coverageId: item.coverageId,
        action,
      });
      await remindersQuery.refetch();
      pushToast('success', `Marked reminder ${action}.`);
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  if (mode !== 'cloud' || !isAuthenticated) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader
          title="Household Collaboration &amp; Reminders"
          subtitle="Invite household members with role-based permissions and receive cloud reminders."
        />
        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <Users className="h-5 w-5 text-brand-700 dark:text-blue-400" />
            Cloud Sign-In Required
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Multi-member invitations, role enforcement (`Owner / Admin / Editor / Viewer`), private-asset isolation, and email reminders run on the Stage B cloud backend.
          </p>
          <Link to="/auth" className="inline-block">
            <Button>Sign In / Create Cloud Account</Button>
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Household &amp; Notifications"
        subtitle={`Workspace: ${activeWorkspace?.name ?? ''} · Server-enforced role isolation`}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Invite Member */}
        <Card className="p-5">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
            <UserPlus className="h-4 w-4 text-brand-700 dark:text-blue-400" />
            Invite Household Member
          </h2>
          <form onSubmit={handleInvite} className="space-y-3">
            <Field label="Member Email">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="member@example.com"
                className={inputCls}
                required
              />
            </Field>
            <Field label="Role">
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'admin' | 'editor' | 'viewer')}
                className={inputCls}
              >
                <option value="editor">Editor (Add/edit assets &amp; maintenance)</option>
                <option value="viewer">Viewer (Read-only)</option>
                <option value="admin">Admin (Manage members &amp; properties)</option>
              </select>
            </Field>
            <Button type="submit">Send Invitation</Button>
          </form>

          <form
            onSubmit={handleAcceptInvite}
            className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
          >
            <Field label="Accept Received Invitation Token">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={acceptToken}
                  onChange={(e) => setAcceptToken(e.target.value)}
                  placeholder="Paste invite token"
                  className={inputCls}
                />
                <Button type="submit" variant="secondary" disabled={!acceptToken.trim()}>
                  Join
                </Button>
              </div>
            </Field>
          </form>
        </Card>

        {/* Reminders */}
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Bell className="h-4 w-4 text-brand-700 dark:text-blue-400" />
              Active Workspace Reminders
            </h2>
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => void handleEnablePush()}
            >
              {pushStatus === 'subscribed'
                ? 'Push Enabled'
                : pushStatus === 'unavailable'
                  ? 'Push Unconfigured'
                  : 'Enable Browser Push'}
            </Button>
          </div>
          {(remindersQuery.data ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">
              No expiring warranties, closing return windows, or due maintenance plans right now.
            </p>
          ) : (
            <ul className="space-y-2">
              {(remindersQuery.data ?? []).map((item) => (
                <li
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                >
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {item.title}
                    </div>
                    <div className="text-slate-500">
                      Due {item.dueDate} · Status: {item.status}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleReminderAction(item, 'snooze')}
                      title="Snooze 3 days"
                    >
                      <Clock className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void handleReminderAction(item, 'done')}
                      title="Mark done"
                    >
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Members Table */}
      <Card className="p-5">
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
          <Shield className="h-4 w-4 text-brand-700 dark:text-blue-400" />
          Members &amp; Pending Invitations
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
              <tr>
                <th className="pb-2">Member / Email</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Role</th>
                <th className="pb-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(membersQuery.data ?? []).map((m) => (
                <tr key={m.clientId}>
                  <td className="py-2.5">
                    <div className="font-medium">{m.name || m.invitedEmail}</div>
                    {m.name && <div className="text-xs text-slate-500">{m.invitedEmail}</div>}
                  </td>
                  <td className="py-2.5 capitalize">{m.status}</td>
                  <td className="py-2.5">
                    {m.role === 'owner' ? (
                      <span className="font-medium">Owner</span>
                    ) : (
                      <select
                        value={m.role}
                        onChange={(e) =>
                          void handleRoleChange(
                            m.clientId,
                            e.target.value as 'admin' | 'editor' | 'viewer'
                          )
                        }
                        className="rounded-control border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#0B0F17]"
                      >
                        <option value="admin">Admin</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    )}
                  </td>
                  <td className="py-2.5 text-right">
                    {m.role !== 'owner' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleRemove(m.clientId)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
