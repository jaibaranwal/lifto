import OpenAI from 'openai';
import { z } from 'zod';
import { env, getIntegrationCapabilities } from '../../config/env.js';
import { ServiceUnavailableError } from '../../utils/errors.js';

export interface LlmCompletionInput {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
}

export interface LlmCompletionOutput {
  answer: string;
  citationClientIds: string[];
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsdMicros: number;
}

export interface LlmProvider {
  readonly providerId: string;
  readonly model: string;
  isConfigured(): boolean;
  completeGroundedJson(input: LlmCompletionInput): Promise<LlmCompletionOutput>;
}

const structuredReplySchema = z.object({
  answer: z.string().min(1),
  citationClientIds: z.array(z.string()).default([]),
});

export class OpenAiLlmProvider implements LlmProvider {
  readonly providerId = 'openai';
  readonly model: string;
  private apiKey: string;
  private timeoutMs: number;

  constructor(options?: { apiKey?: string; model?: string; timeoutMs?: number }) {
    this.apiKey = options?.apiKey ?? env.OPENAI_API_KEY;
    this.model = options?.model ?? env.OPENAI_MODEL;
    this.timeoutMs = options?.timeoutMs ?? env.OPENAI_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async completeGroundedJson(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        'OpenAI GPT API key (OPENAI_API_KEY) is not configured on this server.',
        'AI_NOT_CONFIGURED'
      );
    }

    const client = new OpenAI({
      apiKey: this.apiKey,
      timeout: this.timeoutMs,
      maxRetries: 1,
    });

    const response = await client.chat.completions.create({
      model: this.model,
      temperature: input.temperature ?? 0.2,
      ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: input.systemPrompt },
        { role: 'user', content: input.userPrompt },
      ],
    });

    const rawContent = response.choices[0]?.message?.content;
    if (!rawContent) {
      throw new ServiceUnavailableError('Empty response received from OpenAI API', 'AI_EMPTY_RESPONSE');
    }

    const parsedJson = structuredReplySchema.parse(JSON.parse(rawContent));
    const inputTokens = response.usage?.prompt_tokens ?? 0;
    const outputTokens = response.usage?.completion_tokens ?? 0;
    // Reference estimate (~$0.15/1M input, ~$0.60/1M output for gpt-4o-mini class) in USD micros
    const estimatedCostUsdMicros = Math.round(inputTokens * 0.15 + outputTokens * 0.6);

    return {
      answer: parsedJson.answer,
      citationClientIds: parsedJson.citationClientIds,
      provider: this.providerId,
      model: response.model || this.model,
      inputTokens,
      outputTokens,
      estimatedCostUsdMicros,
    };
  }
}

export class OllamaLlmProvider implements LlmProvider {
  readonly providerId = 'ollama';
  readonly model: string;
  private baseUrl: string;
  private timeoutMs: number;

  constructor(options?: { baseUrl?: string; model?: string; timeoutMs?: number }) {
    this.baseUrl = (options?.baseUrl ?? env.OLLAMA_BASE_URL).replace(/\/+$/, '');
    this.model = options?.model ?? env.OLLAMA_MODEL;
    this.timeoutMs = options?.timeoutMs ?? env.OPENAI_TIMEOUT_MS;
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl);
  }

  async completeGroundedJson(input: LlmCompletionInput): Promise<LlmCompletionOutput> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableError(
        'Local Ollama base URL is not configured on this server.',
        'AI_NOT_CONFIGURED'
      );
    }

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: 'json',
        options: { temperature: input.temperature ?? 0.2 },
        messages: [
          { role: 'system', content: input.systemPrompt },
          { role: 'user', content: input.userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new ServiceUnavailableError(`Local Ollama returned HTTP ${res.status}`, 'AI_PROVIDER_ERROR');
    }
    const payload = (await res.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const rawContent = payload.message?.content;
    if (!rawContent) {
      throw new ServiceUnavailableError('Empty response received from local Ollama', 'AI_EMPTY_RESPONSE');
    }

    const parsedJson = structuredReplySchema.parse(JSON.parse(rawContent));
    return {
      answer: parsedJson.answer,
      citationClientIds: parsedJson.citationClientIds,
      provider: this.providerId,
      model: this.model,
      inputTokens: payload.prompt_eval_count ?? 0,
      outputTokens: payload.eval_count ?? 0,
      estimatedCostUsdMicros: 0,
    };
  }
}

export function createLlmProvider(): LlmProvider {
  const caps = getIntegrationCapabilities(env);
  if (caps.ollamaConfigured) {
    return new OllamaLlmProvider();
  }
  return new OpenAiLlmProvider();
}
