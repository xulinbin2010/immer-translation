export interface BatchTranslationItem {
  id: number;
  text: string;
}

export interface PageContext {
  title: string;
  url: string;
  description?: string;
}

export interface BatchTranslationResultItem {
  id: number;
  text: string;
  cached?: boolean;
}

export interface SelectionExplanation {
  translation: string;
  phonetic?: string;
  partOfSpeech?: string;
  briefExplanation: string;
  contextUsage?: string;
  examples?: string[];
  isBasicFallback?: boolean;
}

export interface SubtitleCue {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface PageStatus {
  state: 'idle' | 'translating' | 'translated';
  displayMode: 'bilingual' | 'translated-only';
  translatedCount: number;
  cachedCount: number;
  failedCount: number;
  hostname: string;
}

export interface YouTubeSubtitleStatus {
  isYouTubeWatch: boolean;
  active: boolean;
  hasTracks: boolean;
  cueCount: number;
  loading: boolean;
  error?: string;
}

export interface ReaderModeStatus {
  open: boolean;
  title?: string;
  state: 'idle' | 'translating' | 'translated';
  translatedCount: number;
  cachedCount: number;
  failedCount: number;
}
