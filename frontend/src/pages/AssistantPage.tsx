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
  const { isAuthenticated, mode, backendHealth } = useAuth();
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
          openaiConfigured: boolean;
          configuredModel: string;
          assistantEnabled: boolean;
        };
      }>(`/workspaces/${activeWorkspaceId}/ai/usage`);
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
          ? 'Enabled cloud AI assistant consent for this workspace.'
          : 'Disabled cloud AI assistant.'
      );
    } catch (err) {
      pushToast('error', getApiErrorMessage(err));
    }
  };

  const handleAsk = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || !activeWorkspaceId) return;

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
        title="LIFTO AI Assistant"
        subtitle="Grounded household Q&amp;A powered by OpenAI GPT over your authorised cloud records, excluding other members' private assets."
      />

      {mode !== 'cloud' || !isAuthenticated ? (
        <Card className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-base font-semibold">
            <Lock className="h-5 w-5 text-brand-700 dark:text-blue-400" />
            Cloud Sign-In Required
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            The GPT assistant operates strictly server-side over authorised MongoDB workspace records so API keys remain protected and private assets stay isolated.
          </p>
          <Link to="/auth" className="inline-block">
            <Button>Sign In / Connect Cloud Account</Button>
          </Link>
        </Card>
      ) : (
        <>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-brand-700 dark:text-blue-400" />
                <div>
                  <div className="text-sm font-semibold">
                    Provider: OpenAI ({usageQuery.data?.configuredModel ?? backendHealth.openaiModel ?? 'gpt-4o-mini'})
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Credits this month: {usageQuery.data?.usedCredits ?? 0} /{' '}
                    {usageQuery.data?.capCredits ?? 100} · Server Key:{' '}
                    {usageQuery.data?.openaiConfigured ? 'Configured' : 'Missing OPENAI_API_KEY'}
                  </div>
                </div>
              </div>

              <Button
                size="sm"
                variant={usageQuery.data?.assistantEnabled ? 'secondary' : 'primary'}
                onClick={() => void handleToggleConsent()}
              >
                {usageQuery.data?.assistantEnabled
                  ? 'Disable AI Consent'
                  : 'Enable Workspace AI Consent'}
              </Button>
            </div>

            {!usageQuery.data?.openaiConfigured && (
              <div className="flex items-start gap-2 rounded-control border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>OPENAI_API_KEY is not configured</strong> on the backend server. Real queries will transparently report <code>AI_NOT_CONFIGURED</code> and release credit reservations rather than simulating responses.
                </span>
              </div>
            )}
          </Card>

          <Card className="space-y-4 p-4">
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_PROMPTS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => void handleAsk(sample)}
                  disabled={sending || !usageQuery.data?.assistantEnabled}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  <Sparkles className="h-3 w-3" />
                  {sample}
                </button>
              ))}
            </div>

            <div className="min-h-[240px] max-h-[460px] space-y-3 overflow-y-auto rounded-control border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#0B0F17]">
              {turns.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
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
                  usageQuery.data?.assistantEnabled
                    ? 'Ask about warranties, service history, invoices, or repair totals…'
                    : 'Enable Workspace AI Consent above to start asking questions…'
                }
                disabled={sending || !usageQuery.data?.assistantEnabled}
                className={inputCls}
              />
              <Button
                type="submit"
                disabled={sending || !prompt.trim() || !usageQuery.data?.assistantEnabled}
              >
                <Send className="h-4 w-4" />
                {sending ? 'Thinking…' : 'Ask'}
              </Button>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
