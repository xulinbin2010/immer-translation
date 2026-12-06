import type { EnginePreset } from '../types/config';
import type {
  BatchTranslationItem,
  BatchTranslationResultItem,
  SelectionExplanation,
} from '../types/translation';
import {
  EngineHttpError,
  executeBatchWithFallback,
  normalizeBaseUrl,
  parseBatchJsonResponse,
  parseErrorResponse,
  parseExplainJsonResponse,
  withRetry,
  type BatchTranslateRequest,
  type ExplainSelectionRequest,
  type ITranslationEngine,
  type SingleTranslateRequest,
} from './base';
import {
  buildBatchMessages,
  buildExplainMessages,
  buildInputMessages,
  formatLanguageName,
} from './promptBuilder';

export class OpenAICompatibleEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private getEndpoint(): string {
    const base = normalizeBaseUrl(this.preset.baseUrl, 'https://api.openai.com/v1');
    return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  }

  private async chatCompletion(
    system: string,
    user: string,
    jsonMode: boolean
  ): Promise<string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(this.preset.customHeaders ?? {}),
    };
    if (this.preset.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${this.preset.apiKey.trim()}`;
    }

    const doRequest = async (useResponseFormat: boolean) => {
      const body: Record<string, unknown> = {
        model: this.preset.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: this.preset.temperature,
        max_tokens: this.preset.maxTokens,
      };
      if (useResponseFormat) {
        body.response_format = { type: 'json_object' };
      }

      const res = await fetch(this.getEndpoint(), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new Error('OpenAI-compatible response missing choices[0].message.content');
      }
      return content.trim();
    };

    try {
      return await withRetry(() => doRequest(jsonMode));
    } catch (err) {
      // Some OpenAI-compatible servers reject response_format with HTTP 400
      if (jsonMode && err instanceof EngineHttpError && err.status === 400) {
        return withRetry(() => doRequest(false));
      }
      throw err;
    }
  }

  async translateBatch(req: BatchTranslateRequest): Promise<BatchTranslationResultItem[]> {
    return executeBatchWithFallback(
      req,
      async (items: BatchTranslationItem[]) => {
        const { system, user } = buildBatchMessages(
          items,
          req.pageContext,
          req.targetLang,
          req.template,
          req.matchedGlossary
        );
        const raw = await this.chatCompletion(system, user, true);
        return parseBatchJsonResponse(raw, items);
      },
      async (item: BatchTranslationItem) => {
        const langName = formatLanguageName(req.targetLang);
        const raw = await this.chatCompletion(
          `Translate into ${langName}. Preserve placeholders like {{0}} and [[0]]...[[/0]]. Return ONLY the translation.`,
          item.text,
          false
        );
        return raw.trim();
      }
    );
  }

  async explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation> {
    const { system, user } = buildExplainMessages(req.text, req.contextSentence, req.targetLang);
    const raw = await this.chatCompletion(system, user, true);
    return parseExplainJsonResponse(raw);
  }

  async translateInput(req: SingleTranslateRequest): Promise<string> {
    const { system, user } = buildInputMessages(req.text, req.targetLang);
    return this.chatCompletion(system, user, false);
  }

  async testConnection(): Promise<{ latencyMs: number; sampleOutput: string }> {
    const start = Date.now();
    const out = await this.translateInput({
      text: 'Hello, world!',
      targetLang: 'zh-CN',
    });
    return { latencyMs: Date.now() - start, sampleOutput: out };
  }
}
