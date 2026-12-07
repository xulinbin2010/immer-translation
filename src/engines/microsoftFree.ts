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

export function clearMicrosoftAuthCacheForTest(): void {
  // No-op: Edge direct translatetext endpoint requires no JWT auth step
}

export class MicrosoftFreeEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private resolveBaseUrl(): string {
    const raw = (this.preset.baseUrl || '').trim();
    // Automatically migrate users whose saved preset still points at retired cognitive/auth host
    if (!raw || raw.includes('cognitive.microsofttranslator.com')) {
      return 'https://edge.microsoft.com';
    }
    return normalizeBaseUrl(raw, 'https://edge.microsoft.com');
  }

  private async translateMany(texts: string[], targetLang: string): Promise<string[]> {
    if (texts.length === 0) return [];
    const base = this.resolveBaseUrl();
    const protectedItems = texts.map(protectPlaceholders);

    const url = `${base}/translate/translatetext?from=&to=${encodeURIComponent(
      mapMicrosoftLang(targetLang)
    )}&isEnterpriseClient=false`;

    const data = await withRetry(async () => {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(protectedItems.map((item) => item.masked)),
      });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      const rawBody = await res.text();
      return JSON.parse(rawBody) as Array<{ translations?: Array<{ text?: string }> }>;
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
    if (!req.text.includes('\n')) {
      const [translation] = await this.translateMany([req.text], req.targetLang);
      return translation ?? '';
    }
    const lines = req.text.split(/\r?\n/);
    const nonEmptyIndices: number[] = [];
    const nonEmptyLines: string[] = [];
    lines.forEach((line, idx) => {
      if (line.trim()) {
        nonEmptyIndices.push(idx);
        nonEmptyLines.push(line);
      }
    });
    if (nonEmptyLines.length === 0) return '';
    const translated = await this.translateMany(nonEmptyLines, req.targetLang);
    const out = [...lines];
    nonEmptyIndices.forEach((lineIdx, i) => {
      out[lineIdx] = translated[i] ?? out[lineIdx];
    });
    return out.join('\n');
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
