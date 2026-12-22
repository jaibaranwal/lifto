import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bot, ExternalLink, Lock, Send, Sparkles } from 'lucide-react';
import type { AssistantQueryResult } from '@lifto/shared';
import { apiClient, getApiErrorMessage } from '../api/client';
import { useAuth } from '../app/AuthContext';
import { useToast } from '../app/ToastContext';
import { useWorkspace } from '../app/WorkspaceContext';
import { dataStore } from '../data/store';
import { Button, Card, PageHeader, inputCls } from '../components/ui/Primitives';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant' | 'error';
  text: string;
  result?: AssistantQueryResult;
}

const SUGGESTED_PROMPTS = [
  'Which assets need maintenance soon or are overdue?',
  'Which warranties are expiring in the next 30 days?',
  'What do I own and how much have I spent on maintenance?',
  'Do any assets lack uploaded invoice proof?',
];

export function AssistantPage() {
  const { isAuthenticated, mode } = useAuth();
  const { activeWorkspace, activeWorkspaceId, refreshWorkspaceData } = useWorkspace();
  const { pushToast } = useToast();

  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [sending, setSending] = useState(false);

  const usageQuery = useQuery({
    queryKey: ['ai-usage', activeWorkspaceId, mode],
    enabled: mode === 'cloud' && isAuthenticated && Boolean(activeWorkspaceId),
    queryFn: async () => {
      const res = await apiClient.get<{
        data: {
          monthKey: string;
          usedCredits: number;
          capCredits: number;
          aiConfigured: boolean;
          aiProvider: string | null;
          openaiConfigured: boolean;
          ollamaConfigured?: boolean;
          configuredModel: string | null;
          assistantEnabled: boolean;
        };
      }>(`/workspaces/${activeWorkspaceId}/ai/usage`);
      return res.data.data;
    },
  });

  const summaryQuery = useQuery({
    queryKey: ['assistant-summary', activeWorkspaceId, mode],
    enabled: mode === 'cloud' && isAuthenticated && Boolean(activeWorkspaceId),
    queryFn: async () => {
      const res = await apiClient.get<{
        data: {
          today: string;
          ownedAssetsCount: number;
          expiringWarranties: Array<{ clientId: string; name: string }>;
          overduePlans: Array<{ clientId: string; title: string; dueDate: string }>;
          missingProofAssets: Array<{ clientId: string; name: string }>;
          serviceSpendFormatted: string;
        };
      }>(`/workspaces/${activeWorkspaceId}/assistant/summary`);
      return res.data.data;
    },
  });

  const handleToggleConsent = async () => {
    if (!activeWorkspace) return;
    try {
      const currentAi = activeWorkspace.settings.ai ?? {
        cloudOcrEnabled: false,
        assistantEnabled: false,
        monthlyCreditCap: 100,
      };
      await dataStore.updateWorkspace(activeWorkspace.clientId, {
        settings: {
          health: activeWorkspace.settings.health,
          ai: {
            ...currentAi,
            assistantEnabled: !currentAi.assistantEnabled,
          },
        },
      });
      await refreshWorkspaceData();
      await usageQuery.refetch();
      pushToast(
        'success',
        !currentAi.assistantEnabled
          ? 'Enabled workspace AI consent.'
          : 'Disabled workspace AI assistant.'
      );
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const aiAvailable = Boolean(usageQuery.data?.aiConfigured);
  const canQuery = aiAvailable && Boolean(usageQuery.data?.assistantEnabled);

  const handleAsk = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || !activeWorkspaceId || !canQuery) return;

    const userTurn: ChatTurn = { id: crypto.randomUUID(), role: 'user', text: trimmed };
    setTurns((prev) => [...prev, userTurn]);
    setPrompt('');
    setSending(true);

    try {
      const res = await apiClient.post<{ data: AssistantQueryResult }>(
        `/workspaces/${activeWorkspaceId}/assistant/query`,
        {
          prompt: trimmed,
          consentConfirmed: true,
        },
        {
          headers: { 'X-Idempotency-Key': userTurn.id },
        }
      );
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          text: res.data.data.answer,
          result: res.data.data,
        },
      ]);
      await usageQuery.refetch();
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'error',
          text: getApiErrorMessage(err, 'AI query failed'),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const citationHref = (type: string, clientId: string) => {
    if (type === 'asset') return `/assets/${clientId}`;
    if (type === 'document') return `/documents/${clientId}`;
    if (type === 'purchase') return `/purchases/${clientId}`;
    if (type === 'property') return `/properties/${clientId}`;
    return '/maintenance';
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="LIFTO Assistant"
        subtitle="Grounded household insights computed from your authorised workspace records while keeping private items isolated."
      />

      {mode !== 'cloud' || !isAuthenticated ? (
        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <Lock className="h-5 w-5 text-brand-700 dark:text-blue-400" />
            Sign In Required
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to view your workspace insights and permission-scoped assistant.
          </p>
          <Link to="/auth" className="inline-block">
            <Button>Sign In</Button>
          </Link>
        </Card>
      ) : (
        <>
          {/* Deterministic Rule-Based Insights (always works at ₹0) */}
          {summaryQuery.data && (
            <Card className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Instant Household Summary</h2>
                <span className="text-xs text-slate-500">As of {summaryQuery.data.today}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="rounded-control border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Owned Assets</div>
                  <div className="mt-1 text-lg font-bold">{summaryQuery.data.ownedAssetsCount}</div>
                </div>
                <div className="rounded-control border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Expiring Soon</div>
                  <div className="mt-1 text-lg font-bold">
                    {summaryQuery.data.expiringWarranties.length}
                  </div>
                </div>
                <div className="rounded-control border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Overdue Care</div>
                  <div className="mt-1 text-lg font-bold">
                    {summaryQuery.data.overduePlans.length}
                  </div>
                </div>
                <div className="rounded-control border border-slate-200 p-3 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Service Spend</div>
                  <div className="mt-1 text-lg font-bold">
                    {summaryQuery.data.serviceSpendFormatted}
                  </div>
                </div>
              </div>
              {summaryQuery.data.missingProofAssets.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  Missing expected proof:{' '}
                  {summaryQuery.data.missingProofAssets.slice(0, 5).map((a, idx) => (
                    <span key={a.clientId}>
                      {idx > 0 ? ', ' : ''}
                      <Link to={`/assets/${a.clientId}`} className="text-brand-700 hover:underline dark:text-blue-400">
                        {a.name}
                      </Link>
                    </span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-brand-700 dark:text-blue-400" />
                <div>
                  <div className="text-sm font-semibold">
                    {aiAvailable
                      ? `Conversational AI (${usageQuery.data?.aiProvider ?? 'configured'} · ${usageQuery.data?.configuredModel ?? ''})`
                      : 'Conversational AI Unavailable'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {aiAvailable
                      ? `Credits this month: ${usageQuery.data?.usedCredits ?? 0} / ${usageQuery.data?.capCredits ?? 100}`
                      : 'Disabled under zero-cost infrastructure policy (no free cloud LLM configured).'}
                  </div>
                </div>
              </div>

              {aiAvailable && (
                <Button
                  size="sm"
                  variant={usageQuery.data?.assistantEnabled ? 'secondary' : 'primary'}
                  onClick={() => void handleToggleConsent()}
                >
                  {usageQuery.data?.assistantEnabled
                    ? 'Disable AI Consent'
                    : 'Enable Workspace AI Consent'}
                </Button>
              )}
            </div>

            {!aiAvailable && (
              <div className="flex items-start gap-2 rounded-control border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Conversational AI Q&amp;A is disabled on this server because no zero-cost LLM provider is configured. Your instant household summary above remains active using deterministic workspace calculations.
                </span>
              </div>
            )}
          </Card>

          {aiAvailable && (
            <Card className="space-y-4 p-4">
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => void handleAsk(sample)}
                    disabled={sending || !canQuery}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    <Sparkles className="h-3 w-3" />
                    {sample}
                  </button>
                ))}
              </div>

              <div className="min-h-[200px] max-h-[420px] space-y-3 overflow-y-auto rounded-control border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0B0F17]">
                {turns.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    Ask a question about your owned assets, warranties, repair spend, or invoices.
                  </div>
                ) : (
                  turns.map((t) => (
                    <div
                      key={t.id}
                      className={`rounded-card p-3 text-sm ${
                        t.role === 'user'
                          ? 'ml-auto max-w-[85%] bg-brand-700 text-white dark:bg-blue-600'
                          : t.role === 'error'
                            ? 'border border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200'
                            : 'max-w-[90%] border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{t.text}</p>
                      {t.result && t.result.citations.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                          {t.result.citations.map((c) => (
                            <Link
                              key={`${c.type}-${c.clientId}`}
                              to={citationHref(c.type, c.clientId)}
                              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-brand-700 hover:underline dark:bg-slate-800 dark:text-blue-300"
                            >
                              <span>
                                {c.type}: {c.title}
                              </span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk(prompt);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={
                    canQuery
                      ? 'Ask about warranties, service history, invoices, or repair totals…'
                      : 'Enable Workspace AI Consent above to start asking questions…'
                  }
                  disabled={sending || !canQuery}
                  className={inputCls}
                />
                <Button type="submit" disabled={sending || !prompt.trim() || !canQuery}>
                  <Send className="h-4 w-4" />
                  {sending ? 'Thinking…' : 'Ask'}
                </Button>
              </form>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
