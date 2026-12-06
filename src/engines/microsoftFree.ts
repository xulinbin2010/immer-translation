import type { EnginePreset } from '../types/config';
import type { BatchTranslationResultItem, SelectionExplanation } from '../types/translation';
import {
  normalizeBaseUrl,
  parseErrorResponse,
  withRetry,
  type BatchTranslateRequest,
  type ExplainSelectionRequest,
  type ITranslationEngine,
  type SingleTranslateRequest,
} from './base';

function mapMicrosoftLang(lang: string): string {
  if (lang === 'zh-CN') return 'zh-Hans';
  if (lang === 'zh-TW') return 'zh-Hant';
  return lang;
}

function protectPlaceholders(text: string): { masked: string; tokens: string[] } {
  const tokens: string[] = [];
  const masked = text.replace(/(\{\{\d+\}\}|\[\[\/?\d+\]\])/g, (match) => {
    const idx = tokens.length;
    tokens.push(match);
    return `__ITTOK_${idx}__`;
  });
  return { masked, tokens };
}

function restorePlaceholders(text: string, tokens: string[]): string {
  return text.replace(/__ITTOK_(\d+)__/g, (_m, idxStr) => {
    const idx = Number(idxStr);
    return tokens[idx] ?? '';
  });
}

let cachedAuthToken: { token: string; expiresAt: number } | null = null;

export function clearMicrosoftAuthCacheForTest(): void {
  cachedAuthToken = null;
}

export class MicrosoftFreeEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private async getAuthToken(): Promise<string> {
    if (cachedAuthToken && Date.now() < cachedAuthToken.expiresAt) {
      return cachedAuthToken.token;
    }
    const token = await withRetry(async () => {
      const res = await fetch('https://edge.microsoft.com/translate/auth');
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return (await res.text()).trim();
    });
    // Microsoft Edge JWT typically lasts ~10 mins; refresh at 7 mins
    cachedAuthToken = {
      token,
      expiresAt: Date.now() + 7 * 60 * 1000,
    };
    return token;
  }

  private async translateMany(texts: string[], targetLang: string): Promise<string[]> {
    if (texts.length === 0) return [];
    const token = await this.getAuthToken();
    const base = normalizeBaseUrl(
      this.preset.baseUrl,
      'https://api-edge.cognitive.microsofttranslator.com'
    );
    const protectedItems = texts.map(protectPlaceholders);

    const url = `${base}/translate?from=&to=${encodeURIComponent(
      mapMicrosoftLang(targetLang)
    )}&api-version=3.0&includeSentenceLength=true`;

    const data = await withRetry(async () => {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(protectedItems.map((item) => ({ Text: item.masked }))),
      });
      if (res.status === 401) {
        cachedAuthToken = null;
      }
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return res.json() as Promise<
        Array<{ translations?: Array<{ text?: string }> }>
      >;
    });

    return protectedItems.map((item, idx) => {
      const raw = data[idx]?.translations?.[0]?.text ?? '';
      return restorePlaceholders(raw, item.tokens).trim();
    });
  }

  async translateBatch(req: BatchTranslateRequest): Promise<BatchTranslationResultItem[]> {
    const translatedTexts = await this.translateMany(
      req.items.map((i) => i.text),
      req.targetLang
    );
    return req.items.map((item, idx) => ({
      id: item.id,
      text: translatedTexts[idx] ?? '',
    }));
  }

  async explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation> {
    const [translation] = await this.translateMany([req.text], req.targetLang);
    return {
      translation: translation ?? req.text,
      briefExplanation:
        '当前使用的是微软免费引擎，仅提供快速直译；切换到 AI 模型预设可获取语境词义与深度例句解析。',
      isBasicFallback: true,
    };
  }

  async translateInput(req: SingleTranslateRequest): Promise<string> {
    const [translation] = await this.translateMany([req.text], req.targetLang);
    return translation ?? '';
  }

  async testConnection(): Promise<{ latencyMs: number; sampleOutput: string }> {
    const start = Date.now();
    const sampleOutput = await this.translateInput({
      text: 'Hello, world!',
      targetLang: 'zh-CN',
    });
    return { latencyMs: Date.now() - start, sampleOutput };
  }
}
