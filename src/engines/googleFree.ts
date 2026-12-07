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

function mapGoogleLang(lang: string): string {
  if (lang === 'zh-CN') return 'zh-CN';
  if (lang === 'zh-TW') return 'zh-TW';
  return lang;
}

/**
 * Protect {{0}} and [[0]]...[[/0]] markers against machine translation mangling.
 */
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

export class GoogleFreeEngine implements ITranslationEngine {
  constructor(public readonly preset: EnginePreset) {}

  private async translateText(text: string, targetLang: string, sourceLang = 'auto'): Promise<string> {
    const base = normalizeBaseUrl(this.preset.baseUrl, 'https://translate.googleapis.com');
    const { masked, tokens } = protectPlaceholders(text);
    const url = new URL(`${base}/translate_a/single`);
    url.searchParams.set('client', 'gtx');
    url.searchParams.set('sl', sourceLang || 'auto');
    url.searchParams.set('tl', mapGoogleLang(targetLang));
    url.searchParams.set('dt', 't');
    url.searchParams.set('q', masked);

    const data = await withRetry(async () => {
      const res = await fetch(url.toString(), { method: 'GET' });
      if (!res.ok) {
        throw await parseErrorResponse(res);
      }
      return res.json();
    });

    if (!Array.isArray(data) || !Array.isArray(data[0])) {
      throw new Error('Unexpected Google Translate response');
    }

    const joined = (data[0] as Array<[string, ...unknown[]]>)
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('');

    return restorePlaceholders(joined, tokens).trim();
  }

  async translateBatch(req: BatchTranslateRequest): Promise<BatchTranslationResultItem[]> {
    const results: BatchTranslationResultItem[] = [];
    for (const item of req.items) {
      const translated = await this.translateText(item.text, req.targetLang, req.sourceLang);
      results.push({ id: item.id, text: translated });
    }
    return results;
  }

  async explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation> {
    const translation = await this.translateText(req.text, req.targetLang, 'auto');
    return {
      translation,
      briefExplanation: '当前使用的是 Google 免费引擎，仅提供快速直译；切换到 AI 模型预设可获取语境词义与深度例句解析。',
      isBasicFallback: true,
    };
  }

  async translateInput(req: SingleTranslateRequest): Promise<string> {
    const sourceLang = req.sourceLang ?? 'auto';
    if (!req.text.includes('\n')) {
      return this.translateText(req.text, req.targetLang, sourceLang);
    }
    const lines = req.text.split(/\r?\n/);
    const out: string[] = [];
    for (const line of lines) {
      if (!line.trim()) {
        out.push('');
      } else {
        out.push(await this.translateText(line, req.targetLang, sourceLang));
      }
    }
    return out.join('\n');
  }

  async testConnection(): Promise<{ latencyMs: number; sampleOutput: string }> {
    const start = Date.now();
    const sampleOutput = await this.translateText('Hello, world!', 'zh-CN', 'en');
    return { latencyMs: Date.now() - start, sampleOutput };
  }
}
