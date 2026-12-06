import type { EnginePreset, GlossaryEntry, PromptTemplate } from '../types/config';
import type {
  BatchTranslationItem,
  BatchTranslationResultItem,
  PageContext,
  SelectionExplanation,
} from '../types/translation';

export interface BatchTranslateRequest {
  items: BatchTranslationItem[];
  pageContext: PageContext;
  targetLang: string;
  sourceLang: string;
  template: PromptTemplate;
  matchedGlossary: GlossaryEntry[];
}

export interface ExplainSelectionRequest {
  text: string;
  contextSentence: string;
  targetLang: string;
}

export interface SingleTranslateRequest {
  text: string;
  targetLang: string;
  sourceLang?: string;
}

export interface ITranslationEngine {
  readonly preset: EnginePreset;
  translateBatch(req: BatchTranslateRequest): Promise<BatchTranslationResultItem[]>;
  explainSelection(req: ExplainSelectionRequest): Promise<SelectionExplanation>;
  translateInput(req: SingleTranslateRequest): Promise<string>;
  testConnection(): Promise<{ latencyMs: number; sampleOutput: string }>;
}

export class EngineHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = 'EngineHttpError';
  }
}

export function normalizeBaseUrl(url: string, fallback: string): string {
  const trimmed = (url || fallback).trim();
  return trimmed.replace(/\/+$/, '');
}

export function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Empty response from model');
  }

  // Strip ```json ... ``` fences if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // Try extracting the outermost JSON object
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const sliced = candidate.slice(firstBrace, lastBrace + 1);
      return JSON.parse(sliced);
    }
    throw new Error(`Invalid JSON output: ${trimmed.slice(0, 120)}`);
  }
}

export function parseBatchJsonResponse(
  rawText: string,
  expectedItems: BatchTranslationItem[]
): Map<number, string> {
  const parsed = extractJsonObject(rawText) as {
    translations?: Array<{ id?: unknown; text?: unknown }>;
  };

  if (!parsed || !Array.isArray(parsed.translations)) {
    throw new Error('Response JSON missing "translations" array');
  }

  const expectedIds = new Set(expectedItems.map((i) => i.id));
  const resultMap = new Map<number, string>();

  for (const entry of parsed.translations) {
    const id = typeof entry.id === 'string' ? Number(entry.id) : entry.id;
    if (typeof id === 'number' && Number.isFinite(id) && expectedIds.has(id) && typeof entry.text === 'string') {
      resultMap.set(id, entry.text);
    }
  }

  return resultMap;
}

export function parseExplainJsonResponse(rawText: string): SelectionExplanation {
  const parsed = extractJsonObject(rawText) as Partial<SelectionExplanation>;
  if (!parsed || typeof parsed.translation !== 'string') {
    throw new Error('Explanation JSON missing translation');
  }
  return {
    translation: parsed.translation,
    phonetic: typeof parsed.phonetic === 'string' && parsed.phonetic ? parsed.phonetic : undefined,
    partOfSpeech:
      typeof parsed.partOfSpeech === 'string' && parsed.partOfSpeech ? parsed.partOfSpeech : undefined,
    briefExplanation:
      typeof parsed.briefExplanation === 'string' ? parsed.briefExplanation : parsed.translation,
    contextUsage: typeof parsed.contextUsage === 'string' && parsed.contextUsage ? parsed.contextUsage : undefined,
    examples: Array.isArray(parsed.examples)
      ? parsed.examples.filter((e): e is string => typeof e === 'string' && e.trim().length > 0)
      : undefined,
  };
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 450
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const isRetryable =
        err instanceof EngineHttpError
          ? err.retryable
          : err instanceof TypeError || (err instanceof Error && /network|timeout|fetch/i.test(err.message));

      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 150);
      await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt) + jitter));
    }
  }
  throw lastError;
}

export async function parseErrorResponse(res: Response): Promise<EngineHttpError> {
  let detail = '';
  try {
    const body = await res.text();
    detail = body.slice(0, 240);
  } catch {
    detail = res.statusText;
  }
  const retryable = res.status === 429 || res.status >= 500;
  return new EngineHttpError(`HTTP ${res.status}: ${detail || res.statusText}`, res.status, retryable);
}

/**
 * Execute batch translation with automatic single-item fallback for any IDs dropped by an LLM.
 */
export async function executeBatchWithFallback(
  req: BatchTranslateRequest,
  callModelBatch: (items: BatchTranslationItem[]) => Promise<Map<number, string>>,
  callSingleFallback: (item: BatchTranslationItem) => Promise<string>
): Promise<BatchTranslationResultItem[]> {
  if (req.items.length === 0) return [];

  let mapped = new Map<number, string>();
  try {
    mapped = await callModelBatch(req.items);
  } catch (err) {
    // If single item failed on parse or HTTP error, propagate HTTP errors immediately
    if (err instanceof EngineHttpError && !err.retryable && err.status !== 400) {
      throw err;
    }
    if (req.items.length === 1) {
      const single = await callSingleFallback(req.items[0]);
      return [{ id: req.items[0].id, text: single }];
    }
  }

  const results: BatchTranslationResultItem[] = [];
  for (const item of req.items) {
    const found = mapped.get(item.id);
    if (typeof found === 'string' && found.length > 0) {
      results.push({ id: item.id, text: found });
    } else {
      const fallbackText = await callSingleFallback(item);
      results.push({ id: item.id, text: fallbackText });
    }
  }
  return results;
}
