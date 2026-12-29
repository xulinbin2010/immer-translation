import type { DisplayMode, EnginePreset, TranslationScope } from './config';
import type {
  BatchTranslationItem,
  BatchTranslationResultItem,
  PageContext,
  PageStatus,
  ReaderModeStatus,
  SelectionExplanation,
  YouTubeSubtitleStatus,
} from './translation';

export type BackgroundRequest =
  | {
      type: 'TRANSLATE_BATCH';
      payload: {
        items: BatchTranslationItem[];
        pageContext: PageContext;
        targetLang: string;
        sourceLang: string;
        presetId?: string;
      };
    }
  | {
      type: 'EXPLAIN_SELECTION';
      payload: {
        text: string;
        contextSentence: string;
        targetLang: string;
        presetId?: string;
      };
    }
  | {
      type: 'TRANSLATE_INPUT';
      payload: {
        text: string;
        targetLang: string;
        presetId?: string;
      };
    }
  | {
      type: 'TEST_ENGINE';
      payload: {
        preset: EnginePreset;
      };
    }
  | {
      type: 'CACHE_STATS';
    }
  | {
      type: 'CACHE_CLEAR';
    }
  | {
      type: 'OPEN_OPTIONS';
    }
  | {
      type: 'UPDATE_TAB_ICON';
      payload: {
        active: boolean;
        translating?: boolean;
      };
    }
  | {
      type: 'ENSURE_TAB_INJECTED';
      payload: {
        tabId: number;
        url?: string;
      };
    };

export type TabCommand =
  | { type: 'PAGE_TOGGLE_TRANSLATE' }
  | { type: 'PAGE_SET_DISPLAY_MODE'; payload: { mode: DisplayMode } }
  | { type: 'PAGE_SET_SCOPE'; payload: { scope: TranslationScope } }
  | { type: 'PAGE_GET_STATUS' }
  | { type: 'PAGE_RETRANSLATE' }
  | { type: 'YT_TOGGLE_SUBTITLES' }
  | { type: 'YT_GET_STATUS' }
  | { type: 'READER_TOGGLE' }
  | { type: 'READER_GET_STATUS' }
  | { type: 'CONTEXT_TRANSLATE_SELECTION'; payload: { text: string } };

export type MessageResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type TranslateBatchResponse = {
  results: BatchTranslationResultItem[];
  cacheHits: number;
};

export type ExplainSelectionResponse = SelectionExplanation;

export type TranslateInputResponse = {
  text: string;
};

export type TestEngineResponse = {
  latencyMs: number;
  sampleOutput: string;
};

export type CacheStatsResponse = {
  count: number;
  estimatedBytes: number;
};

export type { PageStatus, ReaderModeStatus, YouTubeSubtitleStatus };
