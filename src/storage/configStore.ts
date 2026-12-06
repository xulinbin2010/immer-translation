import { z } from 'zod';
import {
  AppConfigSchema,
  BUILTIN_PROMPT_TEMPLATES,
  DEFAULT_CONFIG,
  DEFAULT_PRESETS,
  type AppConfig,
  type EnginePreset,
} from '../types/config';

const STORAGE_KEY = 'immer_translate_config_v1';

const ConfigExportEnvelopeSchema = z.object({
  _meta: z
    .object({
      app: z.string(),
      exportedAt: z.string(),
      redacted: z.boolean(),
    })
    .optional(),
  config: AppConfigSchema,
});

function hasChromeStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime?.id) &&
    Boolean(chrome.storage?.local)
  );
}

let memoryFallbackConfig: AppConfig = structuredClone(DEFAULT_CONFIG);

export function mergeWithDefaults(raw: unknown): AppConfig {
  if (!raw || typeof raw !== 'object') {
    return structuredClone(DEFAULT_CONFIG);
  }
  const obj = raw as Partial<AppConfig>;
  const merged: AppConfig = {
    version: typeof obj.version === 'number' ? obj.version : DEFAULT_CONFIG.version,
    targetLang: obj.targetLang || DEFAULT_CONFIG.targetLang,
    sourceLang: obj.sourceLang || DEFAULT_CONFIG.sourceLang,
    activePresetId: obj.activePresetId || DEFAULT_CONFIG.activePresetId,
    activePromptId: obj.activePromptId || DEFAULT_CONFIG.activePromptId,
    presets: Array.isArray(obj.presets) && obj.presets.length > 0 ? obj.presets : structuredClone(DEFAULT_PRESETS),
    prompts:
      Array.isArray(obj.prompts) && obj.prompts.length > 0
        ? obj.prompts
        : structuredClone(BUILTIN_PROMPT_TEMPLATES),
    glossary: Array.isArray(obj.glossary) ? obj.glossary : [],
    display: {
      ...DEFAULT_CONFIG.display,
      ...(obj.display ?? {}),
    },
    interactions: {
      floatingBall: {
        ...DEFAULT_CONFIG.interactions.floatingBall,
        ...(obj.interactions?.floatingBall ?? {}),
      },
      selectionPopup: {
        ...DEFAULT_CONFIG.interactions.selectionPopup,
        ...(obj.interactions?.selectionPopup ?? {}),
      },
      hoverTranslate: {
        ...DEFAULT_CONFIG.interactions.hoverTranslate,
        ...(obj.interactions?.hoverTranslate ?? {}),
      },
      inputTranslate: {
        ...DEFAULT_CONFIG.interactions.inputTranslate,
        ...(obj.interactions?.inputTranslate ?? {}),
      },
      youtubeSubtitles: {
        ...DEFAULT_CONFIG.interactions.youtubeSubtitles,
        ...(obj.interactions?.youtubeSubtitles ?? {}),
      },
    },
    domainRules: {
      autoTranslateDomains: Array.isArray(obj.domainRules?.autoTranslateDomains)
        ? obj.domainRules.autoTranslateDomains
        : [...DEFAULT_CONFIG.domainRules.autoTranslateDomains],
      neverTranslateDomains: Array.isArray(obj.domainRules?.neverTranslateDomains)
        ? obj.domainRules.neverTranslateDomains
        : [...DEFAULT_CONFIG.domainRules.neverTranslateDomains],
      customSiteRules: Array.isArray(obj.domainRules?.customSiteRules)
        ? obj.domainRules.customSiteRules
        : [],
    },
  };

  if (!merged.presets.some((p) => p.id === merged.activePresetId)) {
    merged.activePresetId = merged.presets[0].id;
  }
  if (!merged.prompts.some((p) => p.id === merged.activePromptId)) {
    merged.activePromptId = merged.prompts[0].id;
  }

  return merged;
}

export async function getConfig(): Promise<AppConfig> {
  if (!hasChromeStorage()) {
    return structuredClone(memoryFallbackConfig);
  }
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    return mergeWithDefaults(result[STORAGE_KEY]);
  } catch {
    return structuredClone(memoryFallbackConfig);
  }
}

export async function saveConfig(next: AppConfig): Promise<AppConfig> {
  const validated = AppConfigSchema.parse(mergeWithDefaults(next));
  if (!hasChromeStorage()) {
    memoryFallbackConfig = structuredClone(validated);
    return structuredClone(validated);
  }
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: validated });
  } catch {
    memoryFallbackConfig = structuredClone(validated);
  }
  return validated;
}

export async function updateConfig(updater: (current: AppConfig) => AppConfig): Promise<AppConfig> {
  const current = await getConfig();
  const next = updater(structuredClone(current));
  return saveConfig(next);
}

export function subscribeConfig(listener: (config: AppConfig) => void): () => void {
  if (!hasChromeStorage() || !chrome.storage?.onChanged) {
    return () => {};
  }
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'local' || !(STORAGE_KEY in changes)) return;
    const next = mergeWithDefaults(changes[STORAGE_KEY].newValue);
    listener(next);
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}

export function getActivePreset(config: AppConfig, presetId?: string): EnginePreset {
  if (presetId) {
    const found = config.presets.find((p) => p.id === presetId);
    if (found) return found;
  }
  return config.presets.find((p) => p.id === config.activePresetId) ?? config.presets[0];
}

export function getActivePrompt(config: AppConfig) {
  return config.prompts.find((p) => p.id === config.activePromptId) ?? config.prompts[0];
}

export function exportConfigJson(
  config: AppConfig,
  options: { includeApiKeys: boolean }
): string {
  const cloned = structuredClone(config);
  if (!options.includeApiKeys) {
    cloned.presets = cloned.presets.map((preset) => ({
      ...preset,
      apiKey: '',
    }));
  }
  const envelope = {
    _meta: {
      app: 'ImmerTranslate',
      exportedAt: new Date().toISOString(),
      redacted: !options.includeApiKeys,
    },
    config: cloned,
  };
  return JSON.stringify(envelope, null, 2);
}

export function importConfigJson(rawJson: string, existingConfig: AppConfig): AppConfig {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new Error('配置文件不是合法的 JSON 格式');
  }

  let incomingConfig: AppConfig;
  let wasRedacted = false;

  const envelopeResult = ConfigExportEnvelopeSchema.safeParse(parsedJson);
  if (envelopeResult.success) {
    incomingConfig = envelopeResult.data.config;
    wasRedacted = Boolean(envelopeResult.data._meta?.redacted);
  } else {
    const directResult = AppConfigSchema.safeParse(parsedJson);
    if (!directResult.success) {
      throw new Error('配置文件结构校验失败，请检查版本或字段格式');
    }
    incomingConfig = directResult.data;
  }

  if (wasRedacted) {
    const existingKeys = new Map(existingConfig.presets.map((p) => [p.id, p.apiKey]));
    incomingConfig = {
      ...incomingConfig,
      presets: incomingConfig.presets.map((p) => ({
        ...p,
        apiKey: p.apiKey || existingKeys.get(p.id) || '',
      })),
    };
  }

  return mergeWithDefaults(incomingConfig);
}
