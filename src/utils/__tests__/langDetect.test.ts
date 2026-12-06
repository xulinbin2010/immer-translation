import { describe, expect, it } from 'vitest';
import { shouldSkipTranslation } from '../langDetect';

describe('langDetect / shouldSkipTranslation', () => {
  it('skips empty strings, placeholders-only, URLs, and version numbers', () => {
    expect(shouldSkipTranslation('   ', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('{{0}} {{1}}', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('https://github.com/wxt-dev/wxt', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('v1.2.3-beta.1', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('123456', 'zh-CN')).toBe(true);
  });

  it('skips text already predominantly in Simplified Chinese when target is zh-CN', () => {
    expect(shouldSkipTranslation('这是一段完整的中文技术文档说明，不需要再翻译。', 'zh-CN')).toBe(true);
    expect(shouldSkipTranslation('使用 React 和 TypeScript 构建 Chrome 插件。', 'zh-CN')).toBe(true);
  });

  it('does NOT skip English or Japanese text when target is zh-CN', () => {
    expect(
      shouldSkipTranslation('Build fast Chrome extensions with WXT and React.', 'zh-CN')
    ).toBe(false);
    expect(
      shouldSkipTranslation('日本語のテキストは中国語に翻訳する必要があります。', 'zh-CN')
    ).toBe(false);
  });

  it('skips pure English when target is en, but translates Chinese into en', () => {
    expect(shouldSkipTranslation('This is already English text.', 'en')).toBe(true);
    expect(shouldSkipTranslation('请把这段中文翻译成英文。', 'en')).toBe(false);
  });
});
