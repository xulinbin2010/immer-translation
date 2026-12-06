import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../types/config';
import { exportConfigJson, importConfigJson } from '../configStore';

describe('configStore export/import', () => {
  it('redacts API keys on export by default and preserves local keys when re-importing redacted backup', () => {
    const localConfig = structuredClone(DEFAULT_CONFIG);
    localConfig.presets.push({
      id: 'preset-deepseek',
      name: 'DeepSeek',
      type: 'openai-compatible',
      apiKey: 'sk-secret-local-key',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      temperature: 0.2,
      maxTokens: 4096,
      maxConcurrency: 3,
      maxBatchChars: 1600,
      maxBatchItems: 8,
    });

    const redactedJson = exportConfigJson(localConfig, { includeApiKeys: false });
    expect(redactedJson).not.toContain('sk-secret-local-key');

    const fullJson = exportConfigJson(localConfig, { includeApiKeys: true });
    expect(fullJson).toContain('sk-secret-local-key');

    // Re-importing redacted JSON into a config that already has local API keys preserves them
    const imported = importConfigJson(redactedJson, localConfig);
    const ds = imported.presets.find((p) => p.id === 'preset-deepseek');
    expect(ds?.apiKey).toBe('sk-secret-local-key');
  });

  it('backfills new display colorPreset and fontFamily defaults for legacy backups', () => {
    const legacy = structuredClone(DEFAULT_CONFIG) as unknown as Record<string, unknown>;
    const displayCopy = { ...(DEFAULT_CONFIG.display as Record<string, unknown>) };
    delete displayCopy.colorPreset;
    delete displayCopy.customTextColor;
    delete displayCopy.fontFamily;
    legacy.display = displayCopy;

    const imported = importConfigJson(JSON.stringify(legacy), DEFAULT_CONFIG);
    expect(imported.display.colorPreset).toBe('ocean-blue');
    expect(imported.display.customTextColor).toBe('#1d5fa7');
    expect(imported.display.fontFamily).toBe('sans');
  });

  it('throws clear error on invalid JSON or schema mismatch', () => {
    expect(() => importConfigJson('not-json', DEFAULT_CONFIG)).toThrow(/JSON/);
    expect(() => importConfigJson('{"foo":"bar"}', DEFAULT_CONFIG)).toThrow(/校验失败/);
  });
});
