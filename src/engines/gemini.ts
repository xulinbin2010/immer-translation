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

export class GeminiEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private getEndpoint(): string {
    const base = normalizeBaseUrl(this.preset.baseUrl, 'https://generativelanguage.googleapis.com');
    const model = this.preset.model.replace(/^models\//, '');
    return `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  }

  private async generate(system: string, user: string, jsonMode: boolean): Promise<string> {
    if (!this.preset.apiKey.trim()) {
      throw new Error('Gemini API Key 不能为空');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-goog-api-key': this.preset.apiKey.trim(),
      ...(this.preset.customHeaders ?? {}),
    };

    const generationConfig: Record<string, unknown> = {
      temperature: this.preset.temperature,
      maxOutputTokens: this.preset.maxTokens,
    };
    if (jsonMode) {
      generationConfig.responseMimeType = 'application/json';
    }

    return withRetry(async () => {
      const res = await fetch(this.getEndpoint(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: system }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: user }],
            },
          ],
          generationConfig,
        }),
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (!text.trim()) {
        throw new Error('Gemini response missing candidate text');
      }
      return text.trim();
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
        const raw = await this.generate(system, user, true);
        return parseBatchJsonResponse(raw, items);
      },
      async (item: BatchTranslationItem) => {
        const langName = formatLanguageName(req.targetLang);
        return this.generate(
          `Translate into ${langName}. Preserve placeholders like {{0}} and [[0]]...[[/0]]. Return ONLY the translation.`,
          item.text,
          false
        );
      }
    );
  }

  async explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation> {
    const { system, user } = buildExplainMessages(req.text, req.contextSentence, req.targetLang);
    const raw = await this.generate(system, user, true);
    return parseExplainJsonResponse(raw);
  }

  async translateInput(req: SingleTranslateRequest): Promise<string> {
    const { system, user } = buildInputMessages(req.text, req.targetLang);
    return this.generate(system, user, false);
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
