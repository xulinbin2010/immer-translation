import type { EnginePreset } from '../types/config';
import type {
  BatchTranslationItem,
  BatchTranslationResultItem,
  SelectionExplanation,
} from '../types/translation';
import {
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

export class ClaudeEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private getEndpoint(): string {
    const base = normalizeBaseUrl(this.preset.baseUrl, 'https://api.anthropic.com');
    return base.endsWith('/v1/messages') ? base : `${base}/v1/messages`;
  }

  private async sendMessage(system: string, user: string): Promise<string> {
    if (!this.preset.apiKey.trim()) {
      throw new Error('Claude API Key 不能为空');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.preset.apiKey.trim(),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
      ...(this.preset.customHeaders ?? {}),
    };

    return withRetry(async () => {
      const res = await fetch(this.getEndpoint(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.preset.model,
          max_tokens: this.preset.maxTokens,
          temperature: this.preset.temperature,
          system,
          messages: [{ role: 'user', content: user }],
        }),
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      const data = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const textPart = data.content?.find((c) => c.type === 'text' && typeof c.text === 'string');
      if (!textPart?.text) {
        throw new Error('Claude response missing text content');
      }
      return textPart.text.trim();
    });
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
        const raw = await this.sendMessage(system, user);
        return parseBatchJsonResponse(raw, items);
      },
      async (item: BatchTranslationItem) => {
        const langName = formatLanguageName(req.targetLang);
        return this.sendMessage(
          `Translate into ${langName}. Preserve placeholders like {{0}} and [[0]]...[[/0]]. Return ONLY the translation.`,
          item.text
        );
      }
    );
  }

  async explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation> {
    const { system, user } = buildExplainMessages(req.text, req.contextSentence, req.targetLang);
    const raw = await this.sendMessage(system, user);
    return parseExplainJsonResponse(raw);
  }

  async translateInput(req: SingleTranslateRequest): Promise<string> {
    const { system, user } = buildInputMessages(req.text, req.targetLang);
    return this.sendMessage(system, user);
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
